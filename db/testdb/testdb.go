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
	"time"

	embeddedpostgres "github.com/fergusstrange/embedded-postgres"
	"github.com/jackc/pgx/v5"
)

// The same major version as Supabase. Written out, so that a newer version of the library that starts Postgres
// cannot move it, and so that GitHub can keep the download under this number (the "database" job in
// .github/workflows/ci.yml keeps ~/.embedded-postgres-go, and makes its key from this file).
const postgresVersion = embeddedpostgres.PostgresVersion("17.5.0")

// The first run on a machine downloads Postgres, about 30 MB from Maven Central, and keeps it in
// ~/.embedded-postgres-go. That download now and then fails ("no version found matching 17.5.0" is what the
// library says for any answer but 200), so it is tried this many times, with a longer wait before each.
const (
	downloadTries = 4
	downloadWait  = 2 * time.Second
)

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
	home, err := os.UserHomeDir()
	if err != nil {
		return 0, err
	}
	postgres, err := start(config(folder, serverPort), filepath.Join(home, ".embedded-postgres-go"), downloadTries, downloadWait)
	if err != nil {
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

// config is the temporary Postgres: this version, on this port, with everything it writes inside the folder.
func config(folder string, port uint32) embeddedpostgres.Config {
	return embeddedpostgres.DefaultConfig().
		Version(postgresVersion).
		Port(port).
		RuntimePath(filepath.Join(folder, "postgres")).
		DataPath(filepath.Join(folder, "data")).
		Encoding("UTF8").
		Locale("C").
		// This database is deleted when the tests end, so nothing in it has to survive a crash. Left on, every
		// commit waits for the disk, and a test that commits hundreds of times takes five times as long on Linux.
		// (macOS does not really wait unless asked to, which is why a laptop never showed it.)
		StartParameters(map[string]string{"fsync": "off", "synchronous_commit": "off", "full_page_writes": "off"}).
		Logger(io.Discard)
}

// start starts Postgres. `kept` is the folder its download is kept in.
//
// Only a failed download is tried again: when Postgres is in `kept` and still did not start, another try would
// fail the same way, so the error is given at once. Each wait is longer than the one before.
func start(config embeddedpostgres.Config, kept string, tries int, wait time.Duration) (*embeddedpostgres.EmbeddedPostgres, error) {
	config = config.CachePath(kept)
	for try := 1; ; try++ {
		postgres := embeddedpostgres.NewDatabase(config)
		err := postgres.Start()
		if err == nil {
			return postgres, nil
		}
		if downloaded(kept) || try >= tries {
			return nil, err
		}
		fmt.Fprintf(os.Stderr, "Postgres %s did not download (%v). Trying again, %d of %d.\n", postgresVersion, err, try+1, tries)
		time.Sleep(wait * time.Duration(try))
	}
}

// downloaded says whether this version of Postgres is in the folder its download is kept in, for any kind of machine.
func downloaded(kept string) bool {
	found, _ := filepath.Glob(filepath.Join(kept, fmt.Sprintf("embedded-postgres-binaries-*-%s.txz", postgresVersion)))
	return len(found) > 0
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
	name := fmt.Sprintf("test_%d", databaseCount.Add(1))
	MustExec(t, Connect(t, testURL("postgres")), "create database "+name)

	url := testURL(name)
	MustExec(t, Connect(t, url), supabaseAuth)
	return url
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
