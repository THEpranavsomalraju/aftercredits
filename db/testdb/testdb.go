// Package testdb gives the tests a real Postgres that lives only as long as they do.
// It has its own free port and its own temporary folder, and never touches Supabase.
package testdb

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
)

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

// Main is the whole TestMain of a package whose tests need a database.
func Main(m *testing.M) {
	code, err := RunWithPostgres(m.Run)
	if err != nil {
		fmt.Fprintln(os.Stderr, "Could not run the database tests:", err)
		code = 1
	}
	os.Exit(code)
}

// RunWithPostgres starts Postgres, does the work, and stops it again whether the work went well or not.
// It gives back the exit code of the work.
func RunWithPostgres(work func() int) (code int, err error) {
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
	return work(), nil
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

// Empty makes a new database that looks like a new Supabase project, and gives its address.
func Empty(t *testing.T) string {
	t.Helper()
	url, err := NewDatabase(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return url
}

// NewDatabase is Empty for a program that is not a test. It only works inside RunWithPostgres.
func NewDatabase(ctx context.Context) (string, error) {
	name := fmt.Sprintf("test_%d", databaseCount.Add(1))
	if err := execOnce(ctx, testURL("postgres"), "create database "+name); err != nil {
		return "", err
	}
	url := testURL(name)
	return url, execOnce(ctx, url, supabaseAuth)
}

func execOnce(ctx context.Context, url, sql string) error {
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	_, err = conn.Exec(ctx, sql)
	return err
}

// Connect opens a connection that closes itself when the test ends.
func Connect(t *testing.T, url string) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(t.Context(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close(context.Background()) })
	return conn
}

// MustExec runs a statement that has to work.
func MustExec(t *testing.T, conn *pgx.Conn, sql string, args ...any) {
	t.Helper()
	if _, err := conn.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("%v\nin: %s", err, sql)
	}
}

// One runs a query that answers with a single value.
func One[T any](t *testing.T, conn *pgx.Conn, sql string, args ...any) T {
	t.Helper()
	var value T
	if err := conn.QueryRow(t.Context(), sql, args...).Scan(&value); err != nil {
		t.Fatalf("%v\nin: %s", err, sql)
	}
	return value
}

// List runs a query that answers with one column.
func List[T any](t *testing.T, conn *pgx.Conn, sql string, args ...any) []T {
	t.Helper()
	rows, _ := conn.Query(t.Context(), sql, args...)
	values, err := pgx.CollectRows(rows, pgx.RowTo[T])
	if err != nil {
		t.Fatalf("%v\nin: %s", err, sql)
	}
	return values
}
