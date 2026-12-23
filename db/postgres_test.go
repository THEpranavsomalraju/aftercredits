package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	"sync/atomic"
	"testing"

	embeddedpostgres "github.com/fergusstrange/embedded-postgres"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// The tests run against a real Postgres that lives only as long as they do.
// It has its own free port and its own temporary folder, and never touches Supabase.

// The same major version as Supabase.
const postgresVersion = embeddedpostgres.V17

// What Supabase has before our first migration runs: the accounts table, and the two roles
// that anyone holding the public key acts as.
const supabaseRoles = `create role anon; create role authenticated;`
const supabaseAuth = `create schema auth; create table auth.users (id uuid primary key);`

var (
	serverPort    uint32
	databaseCount atomic.Int32
)

func TestMain(m *testing.M) {
	code, err := runWithPostgres(m)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not run the database tests:", err)
		code = 1
	}
	os.Exit(code)
}

// runWithPostgres starts Postgres, runs the tests, and stops it again whether they passed or not.
func runWithPostgres(m *testing.M) (code int, err error) {
	folder, err := os.MkdirTemp("", "halation-db-test-")
	if err != nil {
		return 0, err
	}
	defer os.RemoveAll(folder)

	serverPort, err = freePort()
	if err != nil {
		return 0, err
	}
	postgres := embeddedpostgres.NewDatabase(embeddedpostgres.DefaultConfig().
		Version(postgresVersion).
		Port(serverPort).
		RuntimePath(filepath.Join(folder, "postgres")).
		DataPath(filepath.Join(folder, "data")).
		Encoding("UTF8").
		Locale("C").
		Logger(io.Discard))
	if err := postgres.Start(); err != nil {
		return 0, err
	}
	defer func() { err = errors.Join(err, postgres.Stop()) }()

	// Postgres runs on its own, so pressing Ctrl+C in the middle of the tests would leave it behind.
	stopped := make(chan os.Signal, 1)
	signal.Notify(stopped, os.Interrupt)
	go func() {
		<-stopped
		postgres.Stop()
		os.RemoveAll(folder)
		os.Exit(1)
	}()

	ctx := context.Background()
	admin, err := pgx.Connect(ctx, testURL("postgres"))
	if err != nil {
		return 0, err
	}
	defer admin.Close(ctx)
	if _, err := admin.Exec(ctx, supabaseRoles); err != nil {
		return 0, err
	}
	return m.Run(), nil
}

func freePort() (uint32, error) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer listener.Close()
	return uint32(listener.Addr().(*net.TCPAddr).Port), nil
}

func testURL(database string) string {
	return fmt.Sprintf("postgres://postgres:postgres@127.0.0.1:%d/%s?sslmode=disable", serverPort, database)
}

// emptyDatabase makes a new database that looks like a new Supabase project, and gives its address.
func emptyDatabase(t *testing.T) string {
	t.Helper()
	name := fmt.Sprintf("test_%d", databaseCount.Add(1))
	mustExec(t, connect(t, testURL("postgres")), "create database "+name)

	url := testURL(name)
	mustExec(t, connect(t, url), supabaseAuth)
	return url
}

// migratedDatabase makes a new database with every migration in it, and connects to it.
func migratedDatabase(t *testing.T) *pgx.Conn {
	t.Helper()
	url := emptyDatabase(t)
	if err := migrate(t.Context(), url, io.Discard); err != nil {
		t.Fatal(err)
	}
	return connect(t, url)
}

func connect(t *testing.T, url string) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close(context.Background()) })
	return conn
}

func mustExec(t *testing.T, conn *pgx.Conn, sql string, args ...any) {
	t.Helper()
	if _, err := conn.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("%v\nin: %s", err, sql)
	}
}

// one runs a query that answers with a single value.
func one[T any](t *testing.T, conn *pgx.Conn, sql string, args ...any) T {
	t.Helper()
	var value T
	if err := conn.QueryRow(t.Context(), sql, args...).Scan(&value); err != nil {
		t.Fatalf("%v\nin: %s", err, sql)
	}
	return value
}

// list runs a query that answers with one column.
func list[T any](t *testing.T, conn *pgx.Conn, sql string, args ...any) []T {
	t.Helper()
	rows, _ := conn.Query(t.Context(), sql, args...)
	values, err := pgx.CollectRows(rows, pgx.RowTo[T])
	if err != nil {
		t.Fatalf("%v\nin: %s", err, sql)
	}
	return values
}

// refusedBy gives the name of the constraint that refused a statement, or "" when the statement went through.
func refusedBy(t *testing.T, conn *pgx.Conn, sql string, args ...any) string {
	t.Helper()
	_, err := conn.Exec(t.Context(), sql, args...)
	if err == nil {
		return ""
	}
	var refused *pgconn.PgError
	if !errors.As(err, &refused) || refused.ConstraintName == "" {
		t.Fatalf("%v\nin: %s", err, sql)
	}
	return refused.ConstraintName
}

func addPerson(t *testing.T, conn *pgx.Conn) string {
	t.Helper()
	id := one[string](t, conn, `insert into auth.users (id) values (gen_random_uuid()) returning id::text`)
	mustExec(t, conn, `insert into profiles (id) values ($1)`, id)
	return id
}

func addFilm(t *testing.T, conn *pgx.Conn) string {
	t.Helper()
	return one[string](t, conn, `insert into films (title) values ('A made-up film') returning id::text`)
}
