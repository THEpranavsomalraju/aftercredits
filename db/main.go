// This program brings the database up to date: it runs every file in migrations/ that has not run yet.
// Start it with "npm run db:migrate" from the repo root.
//
// It only goes up. There is no command to undo a migration, because undoing deletes data.
package main

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"

	"github.com/THEpranavsomalraju/halation/db/address"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// The program runs inside db/, so the repo root is one folder up.
const envFile = "../.env.local"

func main() {
	if err := run(context.Background(), envFile, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "Could not migrate the database:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, envFile string, out io.Writer) error {
	url, err := address.Find(envFile)
	if err != nil {
		return err
	}
	return migrate(ctx, url, out)
}

// migrate runs every migration the database does not have yet, and writes what it did to out.
func migrate(ctx context.Context, url string, out io.Writer) error {
	config, err := address.Parse(url)
	if err != nil {
		return err
	}
	fmt.Fprintln(out, "Database:", address.Describe(config))

	db := stdlib.OpenDB(*config)
	defer db.Close()

	provider, err := newProvider(db)
	if err != nil {
		return err
	}

	applied, err := provider.Up(ctx)
	// When one migration fails, the ones before it are already in the database, so say so.
	var partial *goose.PartialError
	if errors.As(err, &partial) {
		applied = partial.Applied
	}
	for _, result := range applied {
		fmt.Fprintln(out, "Applied:", result.Source.Path)
	}
	if err != nil {
		return err
	}
	if len(applied) == 0 {
		fmt.Fprintln(out, "Nothing to do. The database is already up to date.")
	}
	return nil
}

// newProvider sets up goose, the library that runs the migrations, with the files built into this program.
func newProvider(db *sql.DB) (*goose.Provider, error) {
	files, err := fs.Sub(migrationFiles, "migrations")
	if err != nil {
		return nil, err
	}
	return goose.NewProvider(goose.DialectPostgres, db, files)
}
