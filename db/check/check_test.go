package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

func TestMain(m *testing.M) {
	testdb.Main(m)
}

// The real files, read from where the tests run: db/check.
var realMigrations = os.DirFS("../migrations")

func realSchema(t *testing.T) string {
	t.Helper()
	text, err := os.ReadFile("../../lib/db/schema.ts")
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

// databaseBehind makes a new database with every real migration in it but the newest `behind` of them.
func databaseBehind(t *testing.T, behind int) (string, *pgx.Conn) {
	t.Helper()
	files, err := migrationsIn(realMigrations)
	if err != nil {
		t.Fatal(err)
	}
	url := testdb.Empty(t)
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, db, realMigrations)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(t.Context(), files[len(files)-1-behind].version); err != nil {
		t.Fatal(err)
	}
	return url, testdb.Connect(t, url)
}

// mustCheck runs the check against the real files, and gives whether the database is ready and what was printed.
func mustCheck(t *testing.T, url string) (bool, string) {
	t.Helper()
	var out strings.Builder
	ready, err := check(t.Context(), url, realMigrations, realSchema(t), &out)
	if err != nil {
		t.Fatal(err)
	}
	return ready, out.String()
}

// problemsIn gives the lines of the list under "Not ready".
func problemsIn(printed string) []string {
	var problems []string
	for line := range strings.Lines(printed) {
		if rest, isProblem := strings.CutPrefix(line, "- "); isProblem {
			problems = append(problems, strings.TrimSpace(rest))
		}
	}
	return problems
}

func TestAMigratedDatabaseIsReady(t *testing.T) {
	url, _ := databaseBehind(t, 0)

	ready, printed := mustCheck(t, url)
	if !ready || !strings.Contains(printed, "Ready.") || len(problemsIn(printed)) > 0 {
		t.Errorf("a database with every migration in it should be ready, got:\n%s", printed)
	}
	for _, part := range []string{"Fine: all", "migrations in db/migrations have run", "in lib/db/schema.ts are there", "the role postgres can", "the public key reaches nothing"} {
		if !strings.Contains(printed, part) {
			t.Errorf("the answer should say %q, got:\n%s", part, printed)
		}
	}
}

// The check reads lib/db/schema.ts as text. This is what keeps that honest: on a migrated database, what it read
// must be every table and every column, no more and no fewer.
func TestTheSchemaFileIsReadWhole(t *testing.T) {
	_, conn := databaseBehind(t, 0)

	var read []string
	for _, table := range tablesIn(realSchema(t)) {
		for _, column := range table.columns {
			read = append(read, table.name+"."+column)
		}
	}
	slices.Sort(read)
	there := testdb.List[string](t, conn, `
		select relname || '.' || attname from pg_class join pg_attribute on attrelid = pg_class.oid
		where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and attnum > 0 and not attisdropped
			and relname <> 'goose_db_version'
		order by 1`)

	if !slices.Equal(read, there) {
		t.Errorf("db/check/schema.go did not read lib/db/schema.ts as the database has it. Teach tablesIn the new shape.\nread:     %v\ndatabase: %v", read, there)
	}
}

func TestAMigrationBehind(t *testing.T) {
	files, err := migrationsIn(realMigrations)
	if err != nil {
		t.Fatal(err)
	}
	newest := files[len(files)-1].file
	url, _ := databaseBehind(t, 1)

	ready, printed := mustCheck(t, url)
	if ready {
		t.Errorf("a database without the newest migration should not be ready, got:\n%s", printed)
	}
	want := "Migration " + newest + " has not run."
	if problems := problemsIn(printed); !slices.ContainsFunc(problems, func(line string) bool { return strings.HasPrefix(line, want) }) {
		t.Errorf("the answer should say %q, got:\n%s", want, printed)
	}
	if strings.Contains(printed, "Ready.") {
		t.Errorf("the answer should not say it is ready, got:\n%s", printed)
	}
	// Only the newest one is named.
	if got := strings.Count(printed, "has not run"); got != 1 {
		t.Errorf("one migration is missing, and %d were named:\n%s", got, printed)
	}
}

func TestADatabaseWithNoMigrations(t *testing.T) {
	url := testdb.Empty(t)

	ready, printed := mustCheck(t, url)
	if ready || !strings.Contains(printed, "No migration has run here") || !strings.Contains(printed, "There is no table named profiles.") {
		t.Errorf("an empty database should not be ready, and the answer should say why, got:\n%s", printed)
	}
}

func TestAColumnMissing(t *testing.T) {
	url, conn := databaseBehind(t, 0)
	testdb.MustExec(t, conn, `alter table profiles drop column pronouns`)

	ready, printed := mustCheck(t, url)
	want := []string{"The table profiles has no column named pronouns."}
	if ready || !slices.Equal(problemsIn(printed), want) {
		t.Errorf("want not ready with %v, got:\n%s", want, printed)
	}
}

func TestATableMissing(t *testing.T) {
	url, conn := databaseBehind(t, 0)
	testdb.MustExec(t, conn, `drop table rate_limits`)

	ready, printed := mustCheck(t, url)
	// The table is named once, and not once more for each of its columns.
	want := []string{"There is no table named rate_limits."}
	if ready || !slices.Equal(problemsIn(printed), want) {
		t.Errorf("want not ready with %v, got:\n%s", want, printed)
	}
}

// A database that ran a migration this code does not have is ready when everything else is: the answer says so.
func TestADatabaseAheadOfTheCode(t *testing.T) {
	url, _ := databaseBehind(t, 0)
	files, err := migrationsIn(realMigrations)
	if err != nil {
		t.Fatal(err)
	}
	older := fstest.MapFS{}
	for _, file := range files[:len(files)-1] {
		older[file.file] = &fstest.MapFile{}
	}

	var out strings.Builder
	ready, err := check(t.Context(), url, fs.FS(older), realSchema(t), &out)
	if err != nil {
		t.Fatal(err)
	}
	want := fmt.Sprintf("Note: the database has run migration %d, which this code does not have.", files[len(files)-1].version)
	if !ready || !strings.Contains(out.String(), want) {
		t.Errorf("want ready with %q, got:\n%s", want, &out)
	}
}

func TestRowSecurityOffOrLetThrough(t *testing.T) {
	url, conn := databaseBehind(t, 0)
	testdb.MustExec(t, conn, `alter table films disable row level security`)
	testdb.MustExec(t, conn, `create policy everyone_reads on logs for select using (true)`)

	ready, printed := mustCheck(t, url)
	want := []string{
		"Row security is off on the table films, so anyone with the public key could read it.",
		"There is a row security policy (logs: everyone_reads). The public key must reach nothing, so there should be none.",
	}
	if ready || !slices.Equal(problemsIn(printed), want) {
		t.Errorf("want not ready with %v, got:\n%s", want, printed)
	}
}

// A password that is nowhere else in the tests, so finding it in an answer means it was printed.
const rolePassword = "hunter2secret"

// asRole makes a role that can sign in, and gives the address of the same database signed in as that role.
// Roles belong to the whole temporary Postgres and not to one database, so each test names its own.
func asRole(t *testing.T, conn *pgx.Conn, url, role string) string {
	t.Helper()
	testdb.MustExec(t, conn, `create role `+role+` login password '`+rolePassword+`'`)
	return strings.Replace(url, "postgres:postgres@", role+":"+rolePassword+"@", 1)
}

func TestARoleWithoutTheRights(t *testing.T) {
	url, conn := databaseBehind(t, 0)
	asReader := asRole(t, conn, url, "only_reads")
	// It may read every table, and nothing more. It does not own them, so row security holds it back too.
	testdb.MustExec(t, conn, `grant select on all tables in schema public to only_reads`)

	ready, printed := mustCheck(t, asReader)
	if ready {
		t.Fatalf("a role that may only read should not be ready, got:\n%s", printed)
	}
	for _, want := range []string{
		"The role only_reads may not delete, insert, update on the table logs.",
		"Row security applies to the role only_reads on the table logs,",
		"The role only_reads may not delete from auth.users, so nobody could delete their account.",
	} {
		if !strings.Contains(printed, want) {
			t.Errorf("the answer should say %q, got:\n%s", want, printed)
		}
	}
	if strings.Contains(printed, rolePassword) {
		t.Errorf("the password was shown:\n%s", printed)
	}
}

// What Supabase gives the role the app signs in as, without making it a superuser.
func TestARoleWithTheRightsIsReady(t *testing.T) {
	url, conn := databaseBehind(t, 0)
	asApp := asRole(t, conn, url, "app_like_supabase")
	testdb.MustExec(t, conn, `alter role app_like_supabase bypassrls`)
	testdb.MustExec(t, conn, `grant all on all tables in schema public to app_like_supabase`)
	testdb.MustExec(t, conn, `grant usage on schema auth to app_like_supabase`)
	testdb.MustExec(t, conn, `grant select, delete on auth.users to app_like_supabase`)

	ready, printed := mustCheck(t, asApp)
	if !ready || !strings.Contains(printed, "the role app_like_supabase can read and write every table") {
		t.Errorf("a role with the rights should be ready, got:\n%s", printed)
	}
}

func TestThePublicKeyWithAWayAround(t *testing.T) {
	url, conn := databaseBehind(t, 0)
	// anon belongs to the whole temporary Postgres, so it is put back when this test ends.
	testdb.MustExec(t, conn, `alter role anon bypassrls`)
	t.Cleanup(func() {
		// The test's own context has ended by now.
		if _, err := conn.Exec(context.Background(), `alter role anon nobypassrls`); err != nil {
			t.Error(err)
		}
	})

	ready, printed := mustCheck(t, url)
	want := []string{"The role anon skips row security, so the public key could read every table."}
	if ready || !slices.Equal(problemsIn(printed), want) {
		t.Errorf("want not ready with %v, got:\n%s", want, printed)
	}
}

// The check runs in a transaction that Postgres itself keeps from writing.
func TestNothingCanBeWritten(t *testing.T) {
	_, conn := databaseBehind(t, 0)
	// Postgres's code for "cannot execute ... in a read-only transaction".
	const readOnlyTransaction = "25006"

	for _, statement := range []string{
		`insert into rate_limits (name, key, count, expires_at) values ('a', 'b', 1, now())`,
		`delete from goose_db_version`,
		`create table made_by_the_check (id int)`,
		`alter table films disable row level security`,
	} {
		err := readOnly(t.Context(), conn, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), statement)
			return err
		})
		var refused *pgconn.PgError
		if !errors.As(err, &refused) || refused.Code != readOnlyTransaction {
			t.Errorf("%q should be refused as a write in a read-only transaction, got: %v", statement, err)
		}
	}
}

func TestACheckLeavesTheDatabaseAsItWas(t *testing.T) {
	url, conn := databaseBehind(t, 1)
	// Everything Postgres knows about the database's tables, columns and rows of goose's table.
	const everything = `select
		(select count(*) from pg_class where relnamespace = 'public'::regnamespace)::text || ' ' ||
		(select count(*) from pg_attribute join pg_class on pg_class.oid = attrelid where relnamespace = 'public'::regnamespace)::text || ' ' ||
		(select coalesce(string_agg(version_id::text, ',' order by id), '') from goose_db_version)`
	before := testdb.One[string](t, conn, everything)

	mustCheck(t, url)

	if after := testdb.One[string](t, conn, everything); after != before {
		t.Errorf("the check changed the database: before %q, after %q", before, after)
	}
}

func TestFailuresNeverShowThePassword(t *testing.T) {
	addresses := map[string]string{
		"nothing listens there": "postgres://someone:" + rolePassword + "@127.0.0.1:1/postgres",
		"a # in the password":   "postgres://someone:#" + rolePassword + "@127.0.0.1:1/postgres",
		"a / in the password":   "postgres://someone:1/" + rolePassword + "@127.0.0.1:1/postgres",
		"an @ in the password":  "postgres://someone:1@" + rolePassword + "@127.0.0.1:1/postgres",
		"not an address":        rolePassword,
	}
	// The wrong password for a role that is there.
	url := testdb.Empty(t)
	addresses["the wrong password"] = strings.Replace(url, "postgres:postgres@", "postgres:"+rolePassword+"@", 1)

	for name, address := range addresses {
		var out strings.Builder
		ready, err := check(t.Context(), address, realMigrations, realSchema(t), &out)
		if name == "the wrong password" && err == nil {
			// The temporary Postgres may trust every local connection. Then this is an ordinary check.
			continue
		}
		if err == nil || ready {
			t.Errorf("%s: this should fail", name)
			continue
		}
		if strings.Contains(out.String()+err.Error(), rolePassword) {
			t.Errorf("%s: the password was shown", name)
		}
	}
}

func TestMissingAddress(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	var out strings.Builder
	ready, err := run(t.Context(), "no-such-file", &out)
	if err == nil || ready || !strings.Contains(err.Error(), "DATABASE_URL is missing") {
		t.Errorf("want an error that says DATABASE_URL is missing, got ready=%v, %v", ready, err)
	}
}

// The Deploy workflow gives the address in a file, written the way "vercel pull" writes one.
func TestTheAddressComesFromAFile(t *testing.T) {
	url, _ := databaseBehind(t, 0)
	file := filepath.Join(t.TempDir(), ".env.production.local")
	if err := os.WriteFile(file, []byte("# Created by Vercel CLI\nOTHER=\"1\"\nDATABASE_URL=\""+url+"\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	// Not set at all, so the file is read. Both are put back when the test ends.
	t.Setenv("DATABASE_URL", "")
	os.Unsetenv("DATABASE_URL")
	// The program runs inside db/, and finds the migrations and lib/db/schema.ts from there.
	t.Chdir("..")

	var out strings.Builder
	ready, err := run(t.Context(), file, &out)
	if err != nil || !ready {
		t.Errorf("want ready, got ready=%v, %v:\n%s", ready, err, &out)
	}
}
