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
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

// The program runs inside db/, so the repo root is one folder up.
const envFile = "../.env.local"

const connectTimeout = 15 * time.Second

func main() {
	if err := run(context.Background(), envFile, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "Could not migrate the database:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, envFile string, out io.Writer) error {
	url, err := databaseURL(envFile)
	if err != nil {
		return err
	}
	return migrate(ctx, url, out)
}

// databaseURL finds DATABASE_URL in the environment, or in the env file when the environment does not set it.
// Setting it to nothing counts as setting it, so the env file is not used by surprise.
func databaseURL(envFile string) (string, error) {
	url, isSet := os.LookupEnv("DATABASE_URL")
	if !isSet {
		text, err := os.ReadFile(envFile)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		url = readEnvValue(string(text), "DATABASE_URL")
	}
	if strings.TrimSpace(url) == "" {
		return "", errors.New("DATABASE_URL is missing. Add it to .env.local in the repo root. .env.example says where to find it")
	}
	return url, nil
}

// readEnvValue finds one value in the text of an env file: NAME=value, with or without quotes.
// The last line with the name wins, as it does in Next.js. It gives "" when there is none.
func readEnvValue(text, name string) string {
	value := ""
	for line := range strings.Lines(text) {
		key, rest, _ := strings.Cut(line, "=")
		if strings.TrimSpace(key) != name {
			continue
		}
		value = ""
		// A database address has no spaces in it, so anything after one is a comment.
		if words := strings.Fields(rest); len(words) > 0 && !strings.HasPrefix(words[0], "#") {
			value = strings.Trim(words[0], `"'`)
		}
	}
	return value
}

// migrate runs every migration the database does not have yet, and writes what it did to out.
func migrate(ctx context.Context, url string, out io.Writer) error {
	config, err := pgx.ParseConfig(url)
	// A "/" in the password splits the address in the wrong place, and the end of the password lands in the database name.
	if err != nil || strings.Contains(config.Database, "@") {
		// The error itself is left out, because it can repeat parts of the address, and the address holds the password.
		return errors.New("DATABASE_URL is not a Postgres address. Special characters in the password must be percent-encoded, such as %23 for #")
	}
	config.ConnectTimeout = connectTimeout

	// The user is shown because Supabase's pooler has one host for many projects, and only the user names the project.
	fmt.Fprintf(out, "Database: %s on %s, as %s\n", config.Database, config.Host, config.User)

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
