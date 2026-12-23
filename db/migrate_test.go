package main

import (
	"bytes"
	"database/sql"
	"slices"
	"strings"
	"testing"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	_ "github.com/jackc/pgx/v5/stdlib"
)

func TestMigratingTwice(t *testing.T) {
	url := testdb.Empty(t)

	var first, second bytes.Buffer
	if err := migrate(t.Context(), url, &first); err != nil {
		t.Fatal(err)
	}
	if err := migrate(t.Context(), url, &second); err != nil {
		t.Fatal(err)
	}

	if !strings.Contains(first.String(), "Applied: 00001_first_tables.sql") {
		t.Errorf("the first run should name what it applied, got:\n%s", &first)
	}
	if !strings.Contains(second.String(), "Nothing to do") || strings.Contains(second.String(), "Applied") {
		t.Errorf("the second run should do nothing and say so, got:\n%s", &second)
	}
}

func TestUpDownUp(t *testing.T) {
	url := testdb.Empty(t)
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	provider, err := newProvider(db)
	if err != nil {
		t.Fatal(err)
	}
	conn := testdb.Connect(t, url)

	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatal(err)
	}
	before := testdb.List[string](t, conn, publicTables)

	if _, err := provider.DownTo(t.Context(), 0); err != nil {
		t.Fatal(err)
	}
	if left := testdb.List[string](t, conn, publicTables); !slices.Equal(left, []string{"goose_db_version"}) {
		t.Errorf("going down should leave only goose's own table, got %v", left)
	}

	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatal(err)
	}
	if after := testdb.List[string](t, conn, publicTables); !slices.Equal(after, before) {
		t.Errorf("going up again should give the same tables, got %v, want %v", after, before)
	}
}

func TestFailuresNeverShowThePassword(t *testing.T) {
	const password = "hunter2secret"
	addresses := map[string]string{
		"nothing listens there": "postgres://someone:" + password + "@127.0.0.1:1/postgres",
		"a # in the password":   "postgres://someone:#" + password + "@127.0.0.1:1/postgres",
		"a % in the password":   "postgres://someone:%" + password + "@127.0.0.1:1/postgres",
		"a / in the password":   "postgres://someone:1/" + password + "@127.0.0.1:1/postgres",
		"an @ in the password":  "postgres://someone:1@" + password + "@127.0.0.1:1/postgres",
		"not an address":        password,
	}
	for name, url := range addresses {
		var out bytes.Buffer
		err := migrate(t.Context(), url, &out)
		if err == nil {
			t.Errorf("%s: this should fail", name)
			continue
		}
		if strings.Contains(out.String()+err.Error(), password) {
			t.Errorf("%s: the password was shown", name)
		}
	}
}
