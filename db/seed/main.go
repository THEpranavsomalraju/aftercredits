// This program puts the demo's made-up films, people and reviews in a database, so there is something to look at.
// Start it with "npm run seed" from the repo root.
//
// It only adds. A row that is already there stays as it is, so running it twice is safe.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"

	"github.com/THEpranavsomalraju/halation/db/address"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// The program runs inside db/, so the repo root is one folder up.
const envFile = "../.env.local"

// Postgres's code for "there is no such table".
const undefinedTable = "42P01"

func main() {
	if err := run(context.Background(), envFile, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "Could not seed the database:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, envFile string, out io.Writer) error {
	url, err := address.Find(envFile)
	if err != nil {
		return err
	}
	return seed(ctx, url, out)
}

// seed adds the made-up data to the database at url, and writes what it did to out.
func seed(ctx context.Context, url string, out io.Writer) error {
	config, err := address.Parse(url)
	if err != nil {
		return err
	}
	if err := checkAllowed(config); err != nil {
		return err
	}
	data, err := readDemo()
	if err != nil {
		return err
	}
	fmt.Fprintln(out, "Database:", address.Describe(config))

	conn, err := pgx.ConnectConfig(ctx, config)
	if err != nil {
		return fmt.Errorf("no connection. Check the host and the password in DATABASE_URL: %w", err)
	}
	defer conn.Close(ctx)

	// Everything goes in together. When one row fails, BeginFunc takes them all back.
	var done result
	err = pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		var err error
		done, err = addDemo(ctx, tx, data)
		return err
	})
	var refused *pgconn.PgError
	if errors.As(err, &refused) && refused.Code == undefinedTable {
		return errors.New("its tables are not there yet. Run \"npm run db:migrate\" first")
	}
	if err != nil {
		return err
	}
	report(out, done)
	return nil
}

func report(out io.Writer, done result) {
	for _, name := range done.leftOut {
		fmt.Fprintf(out, "Left out: %s and their reviews. Someone else already has that username here.\n", name)
	}
	if done.films+done.people+done.ratings+done.reviews == 0 {
		fmt.Fprintln(out, "Nothing to add. The demo's data is already there.")
		return
	}
	fmt.Fprintf(out, "Added: %d films, %d people, %d ratings, %d reviews.\n", done.films, done.people, done.ratings, done.reviews)
}
