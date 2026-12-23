package main

import (
	"errors"
	"io"
	"testing"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestMain(m *testing.M) {
	testdb.Main(m)
}

// migratedDatabase makes a new database with every migration in it, and connects to it.
func migratedDatabase(t *testing.T) *pgx.Conn {
	t.Helper()
	url := testdb.Empty(t)
	if err := migrate(t.Context(), url, io.Discard); err != nil {
		t.Fatal(err)
	}
	return testdb.Connect(t, url)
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
	id := testdb.One[string](t, conn, `insert into auth.users (id) values (gen_random_uuid()) returning id::text`)
	testdb.MustExec(t, conn, `insert into profiles (id) values ($1)`, id)
	return id
}

func addFilm(t *testing.T, conn *pgx.Conn) string {
	t.Helper()
	return testdb.One[string](t, conn, `insert into films (title) values ('A made-up film') returning id::text`)
}
