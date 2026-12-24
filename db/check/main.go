// This program says whether a database is ready for the code in this folder: every migration has run, the tables
// and columns the app names are there, the app's role can do what the code does, and the public key reaches nothing.
// Start it with "npm run db:check" from the repo root. The Deploy workflow runs it before the live site changes.
//
// It only reads. Everything it asks is asked inside a read-only transaction, so Postgres itself refuses a write.
// It never prints the address it was given, because the address holds the password.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"time"

	"github.com/THEpranavsomalraju/halation/db/address"
	"github.com/jackc/pgx/v5"
)

// The program runs inside db/, so the repo root is one folder up.
const (
	defaultEnvFile = "../.env.local"
	migrationsDir  = "migrations"
	schemaFile     = "../lib/db/schema.ts"
)

// Longer than this and something is wrong with the connection, not with the database's tables.
const timeLimit = time.Minute

func main() {
	envFile := flag.String("env-file", defaultEnvFile, "the file to read DATABASE_URL from when the environment does not set it, from inside db/")
	flag.Parse()

	ready, err := run(context.Background(), *envFile, os.Stdout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not check the database:", err)
		os.Exit(1)
	}
	if !ready {
		os.Exit(1)
	}
}

func run(ctx context.Context, envFile string, out io.Writer) (ready bool, err error) {
	url, err := address.Find(envFile)
	if err != nil {
		return false, err
	}
	schema, err := os.ReadFile(schemaFile)
	if err != nil {
		return false, err
	}
	return check(ctx, url, os.DirFS(migrationsDir), string(schema), out)
}

// check asks the database at url everything, writes what it found to out, and says whether the database is ready.
// migrations holds the migration files, and schema is the text of lib/db/schema.ts.
func check(ctx context.Context, url string, migrations fs.FS, schema string, out io.Writer) (ready bool, err error) {
	config, err := address.Parse(url)
	if err != nil {
		return false, err
	}
	files, err := migrationsIn(migrations)
	if err != nil {
		return false, err
	}
	tables := tablesIn(schema)
	if len(tables) == 0 {
		return false, errors.New("no tables were found in lib/db/schema.ts, so there is nothing to compare the database with")
	}
	fmt.Fprintln(out, "Database:", address.Describe(config))

	ctx, cancel := context.WithTimeout(ctx, timeLimit)
	defer cancel()
	// A pooler hands each transaction to any of its connections, and a statement prepared under a name on one of
	// them is not there on the next. This way of asking never names one.
	config.DefaultQueryExecMode = pgx.QueryExecModeExec
	conn, err := pgx.ConnectConfig(ctx, config)
	if err != nil {
		return false, fmt.Errorf("no connection. Check the host and the password in DATABASE_URL: %w", err)
	}
	defer conn.Close(context.Background())

	var found report
	err = readOnly(ctx, conn, func(tx pgx.Tx) error {
		for _, look := range []func(context.Context, pgx.Tx, *report) error{
			func(ctx context.Context, tx pgx.Tx, found *report) error {
				return lookAtMigrations(ctx, tx, files, found)
			},
			func(ctx context.Context, tx pgx.Tx, found *report) error { return lookAtTables(ctx, tx, tables, found) },
			func(ctx context.Context, tx pgx.Tx, found *report) error { return lookAtRole(ctx, tx, tables, found) },
			lookAtRowSecurity,
		} {
			if err := look(ctx, tx, &found); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return false, err
	}
	found.write(out)
	return len(found.problems) == 0, nil
}

// readOnly runs work in a transaction that Postgres will not let change anything, and ends it without keeping anything.
func readOnly(ctx context.Context, conn *pgx.Conn, work func(pgx.Tx) error) error {
	tx, err := conn.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	return work(tx)
}

// report is what the checks found: what is as it should be, what is worth knowing, and what is wrong.
type report struct {
	fine     []string
	notes    []string
	problems []string
}

func (r *report) ok(format string, args ...any) {
	r.fine = append(r.fine, fmt.Sprintf(format, args...))
}
func (r *report) note(format string, args ...any) {
	r.notes = append(r.notes, fmt.Sprintf(format, args...))
}
func (r *report) problem(format string, args ...any) {
	r.problems = append(r.problems, fmt.Sprintf(format, args...))
}

func (r *report) write(out io.Writer) {
	for _, line := range r.fine {
		fmt.Fprintln(out, "Fine:", line)
	}
	for _, line := range r.notes {
		fmt.Fprintln(out, "Note:", line)
	}
	if len(r.problems) == 0 {
		fmt.Fprintln(out, "Ready. This database has what the code needs.")
		return
	}
	fmt.Fprintf(out, "Not ready. %s:\n", count(len(r.problems), "thing is wrong", "things are wrong"))
	for _, line := range r.problems {
		fmt.Fprintln(out, "-", line)
	}
}

// count writes a number with the word for one of them or for several.
func count(n int, one, many string) string {
	if n == 1 {
		return "1 " + one
	}
	return fmt.Sprintf("%d %s", n, many)
}
