// This program runs one command with a real, temporary Postgres that has every migration in it.
// The command finds the database's address in TEST_DATABASE_URL. Postgres is gone again when the command ends.
//
//	cd db && go run ./withpostgres npx vitest run lib/db/driver.test.ts
//
// The command itself runs in the repo root. "npm run db:test" and "npm run test:account" use this.
package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"os/exec"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "Say which command to run.")
		os.Exit(1)
	}
	var workErr error
	code, err := testdb.RunWithPostgres(func() int {
		var code int
		code, workErr = run(context.Background(), os.Args[1:])
		return code
	})
	if err := errors.Join(err, workErr); err != nil {
		fmt.Fprintln(os.Stderr, "Could not run with a temporary Postgres:", err)
		os.Exit(1)
	}
	os.Exit(code)
}

// run makes the database and runs the command. A command that fails is not an error here: its exit code is passed on.
func run(ctx context.Context, command []string) (int, error) {
	url, err := testdb.NewDatabase(ctx)
	if err != nil {
		return 1, err
	}
	if err := migrate(ctx, url); err != nil {
		return 1, err
	}

	cmd := exec.CommandContext(ctx, command[0], command[1:]...)
	cmd.Dir = ".."
	cmd.Env = append(os.Environ(), "TEST_DATABASE_URL="+url)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	err = cmd.Run()
	var failed *exec.ExitError
	if errors.As(err, &failed) {
		return failed.ExitCode(), nil
	}
	if err != nil {
		return 1, err
	}
	return 0, nil
}

func migrate(ctx context.Context, url string) error {
	db, err := sql.Open("pgx", url)
	if err != nil {
		return err
	}
	defer db.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, db, os.DirFS("migrations"))
	if err != nil {
		return err
	}
	_, err = provider.Up(ctx)
	return err
}
