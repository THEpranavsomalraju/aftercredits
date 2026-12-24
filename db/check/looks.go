package main

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"
)

const migrateFirst = `Run "npm run db:migrate" on this database first`

// lookAtMigrations compares the migrations the database says it ran with the files in db/migrations.
func lookAtMigrations(ctx context.Context, tx pgx.Tx, files []migration, found *report) error {
	// goose, the library that runs the migrations, keeps what it ran in this table.
	hasTable, err := one[bool](ctx, tx, `select to_regclass('public.goose_db_version') is not null`)
	if err != nil {
		return err
	}
	if !hasTable {
		found.problem("No migration has run here: there is no goose_db_version table. %s.", migrateFirst)
		return nil
	}
	// The newest row for a version says whether it is applied. Version 0 is goose's own first row, not a file.
	applied, err := list[int64](ctx, tx, `
		select version_id from goose_db_version newest
		where is_applied and version_id > 0
			and id = (select max(id) from goose_db_version where version_id = newest.version_id)
		order by version_id`)
	if err != nil {
		return err
	}

	missing := 0
	known := make([]int64, 0, len(files))
	for _, file := range files {
		known = append(known, file.version)
		if !slices.Contains(applied, file.version) {
			missing++
			found.problem("Migration %s has not run. %s.", file.file, migrateFirst)
		}
	}
	if missing == 0 {
		found.ok("all %s in db/migrations have run.", count(len(files), "migration", "migrations"))
	}
	// A database that is ahead is not a failure by itself: the checks below say whether this code can still use it.
	for _, version := range applied {
		if !slices.Contains(known, version) {
			found.note("the database has run migration %d, which this code does not have. It is newer than this code.", version)
		}
	}
	return nil
}

// lookAtTables checks that every table and column in lib/db/schema.ts is in the database.
func lookAtTables(ctx context.Context, tx pgx.Tx, tables []table, found *report) error {
	there, err := list[string](ctx, tx, `
		select relname || '.' || attname from pg_class join pg_attribute on attrelid = pg_class.oid
		where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and attnum > 0 and not attisdropped`)
	if err != nil {
		return err
	}
	thereTables, err := publicTables(ctx, tx)
	if err != nil {
		return err
	}

	missing, columns := 0, 0
	for _, table := range tables {
		columns += len(table.columns)
		if !slices.Contains(thereTables, table.name) {
			missing++
			found.problem("There is no table named %s.", table.name)
			continue
		}
		for _, column := range table.columns {
			if !slices.Contains(there, table.name+"."+column) {
				missing++
				found.problem("The table %s has no column named %s.", table.name, column)
			}
		}
	}
	if missing == 0 {
		found.ok("all %s and %s in lib/db/schema.ts are there.", count(len(tables), "table", "tables"), count(columns, "column", "columns"))
	}
	return nil
}

// lookAtRole checks that the role this address signs in as can do what the code does. It is whoever
// current_user is, never a name written here, so it is right for every database and every pooler.
func lookAtRole(ctx context.Context, tx pgx.Tx, tables []table, found *report) error {
	role, err := one[string](ctx, tx, `select current_user::text`)
	if err != nil {
		return err
	}
	// Asked by each table's number and not its name, so a role with no right to look inside a schema gets an
	// answer here and not an error.
	type rightsOn struct {
		Table                          string
		Select, Insert, Update, Delete bool
		Held                           bool
	}
	rows, _ := tx.Query(ctx, `
		select relname::text, has_table_privilege(oid, 'select'), has_table_privilege(oid, 'insert'),
			has_table_privilege(oid, 'update'), has_table_privilege(oid, 'delete'), row_security_active(oid)
		from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`)
	there, err := pgx.CollectRows(rows, pgx.RowToStructByPos[rightsOn])
	if err != nil {
		return err
	}

	problems := len(found.problems)
	for _, table := range tables {
		at := slices.IndexFunc(there, func(on rightsOn) bool { return on.Table == table.name })
		if at < 0 {
			continue
		}
		on := there[at]
		var lacks []string
		for right, has := range map[string]bool{"select": on.Select, "insert": on.Insert, "update": on.Update, "delete": on.Delete} {
			if !has {
				lacks = append(lacks, right)
			}
		}
		slices.Sort(lacks)
		if len(lacks) > 0 {
			found.problem("The role %s may not %s on the table %s.", role, strings.Join(lacks, ", "), table.name)
		}
		// Every table has row security on with no policies, so a role it applies to reads nothing and writes nothing.
		// The server checks who is asking in its own code (CONTRIBUTING, "Writing a protected route").
		if on.Held {
			found.problem("Row security applies to the role %s on the table %s, so the app would read no rows from it. The app's role must own the table or have BYPASSRLS.", role, table.name)
		}
	}

	// Deleting an account deletes its row in Supabase's own table, and everything the person owns goes with it
	// (lib/auth/delete-account.ts).
	may, err := list[bool](ctx, tx, `
		select has_schema_privilege(pg_namespace.oid, 'usage')
			and has_table_privilege(pg_class.oid, 'select') and has_table_privilege(pg_class.oid, 'delete')
		from pg_class join pg_namespace on pg_namespace.oid = relnamespace where nspname = 'auth' and relname = 'users'`)
	if err != nil {
		return err
	}
	if len(may) == 0 {
		found.problem("There is no auth.users table. Supabase makes it, and deleting an account needs it.")
	} else if !may[0] {
		found.problem("The role %s may not delete from auth.users, so nobody could delete their account.", role)
	}

	if len(found.problems) == problems {
		found.ok("the role %s can read and write every table, is not held back by row security, and can delete an account.", role)
	}
	return nil
}

// The two roles that anyone holding the public Supabase key acts as.
const publicKeyRoles = `('anon', 'authenticated')`

// lookAtRowSecurity checks that the public key reaches nothing: row security is on for every table, no policy
// lets anyone through it, and the public key's roles have no way around it.
func lookAtRowSecurity(ctx context.Context, tx pgx.Tx, found *report) error {
	problems := len(found.problems)

	open, err := list[string](ctx, tx, `select relname::text from pg_class
		where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity order by relname`)
	if err != nil {
		return err
	}
	for _, table := range open {
		found.problem("Row security is off on the table %s, so anyone with the public key could read it.", table)
	}

	policies, err := list[string](ctx, tx, `select tablename || ': ' || policyname from pg_policies
		where schemaname = 'public' order by 1`)
	if err != nil {
		return err
	}
	for _, policy := range policies {
		found.problem("There is a row security policy (%s). The public key must reach nothing, so there should be none.", policy)
	}

	around, err := list[string](ctx, tx, `select rolname::text from pg_roles
		where rolname in `+publicKeyRoles+` and (rolsuper or rolbypassrls) order by rolname`)
	if err != nil {
		return err
	}
	for _, role := range around {
		found.problem("The role %s skips row security, so the public key could read every table.", role)
	}

	owned, err := list[string](ctx, tx, `select relname || ' (' || rolname || ')' from pg_class join pg_roles on pg_roles.oid = relowner
		where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and rolname in `+publicKeyRoles+` order by 1`)
	if err != nil {
		return err
	}
	for _, table := range owned {
		found.problem("A role of the public key owns the table %s, and an owner is not held back by row security.", table)
	}

	if len(found.problems) == problems {
		found.ok("row security is on for every table with no policies, so the public key reaches nothing.")
	}
	return nil
}

// publicTables lists the tables in the public schema.
func publicTables(ctx context.Context, tx pgx.Tx) ([]string, error) {
	return list[string](ctx, tx, `select relname::text from pg_class
		where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`)
}

// one runs a query that answers with a single value.
func one[T any](ctx context.Context, tx pgx.Tx, sql string, args ...any) (T, error) {
	var value T
	if err := tx.QueryRow(ctx, sql, args...).Scan(&value); err != nil {
		return value, fmt.Errorf("%w\nin: %s", err, sql)
	}
	return value, nil
}

// list runs a query that answers with one column.
func list[T any](ctx context.Context, tx pgx.Tx, sql string, args ...any) ([]T, error) {
	rows, _ := tx.Query(ctx, sql, args...)
	values, err := pgx.CollectRows(rows, pgx.RowTo[T])
	if err != nil {
		return nil, fmt.Errorf("%w\nin: %s", err, sql)
	}
	return values, nil
}
