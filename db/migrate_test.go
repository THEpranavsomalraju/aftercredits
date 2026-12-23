package main

import (
	"bytes"
	"database/sql"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func TestMigratingTwice(t *testing.T) {
	url := emptyDatabase(t)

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
	url := emptyDatabase(t)
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	provider, err := newProvider(db)
	if err != nil {
		t.Fatal(err)
	}
	conn := connect(t, url)

	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatal(err)
	}
	before := list[string](t, conn, publicTables)

	if _, err := provider.DownTo(t.Context(), 0); err != nil {
		t.Fatal(err)
	}
	if left := list[string](t, conn, publicTables); !slices.Equal(left, []string{"goose_db_version"}) {
		t.Errorf("going down should leave only goose's own table, got %v", left)
	}

	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatal(err)
	}
	if after := list[string](t, conn, publicTables); !slices.Equal(after, before) {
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

func TestDatabaseURL(t *testing.T) {
	folder := t.TempDir()
	withURL := filepath.Join(folder, "with")
	withoutURL := filepath.Join(folder, "without")
	noFile := filepath.Join(folder, "no-file")
	os.WriteFile(withURL, []byte("OTHER=1\nDATABASE_URL=postgres://from-file\n"), 0o600)
	os.WriteFile(withoutURL, []byte("OTHER=1\nDATABASE_URL=\n"), 0o600)

	notSet := "not set"
	cases := []struct{ name, environment, file, want string }{
		{"the environment wins", "postgres://from-env", withURL, "postgres://from-env"},
		{"the file is used when the environment has none", notSet, withURL, "postgres://from-file"},
		{"empty in the environment does not fall back to the file", "", withURL, ""},
		{"empty in the file", notSet, withoutURL, ""},
		{"no file", notSet, noFile, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			// Setenv also puts the old value back after the test.
			t.Setenv("DATABASE_URL", c.environment)
			if c.environment == notSet {
				os.Unsetenv("DATABASE_URL")
			}

			got, err := databaseURL(c.file)
			if got != c.want {
				t.Errorf("got %q, want %q", got, c.want)
			}
			if c.want == "" && (err == nil || !strings.Contains(err.Error(), "DATABASE_URL is missing")) {
				t.Errorf("the error should say DATABASE_URL is missing, got: %v", err)
			}
		})
	}
}

func TestReadEnvValue(t *testing.T) {
	cases := map[string]string{
		"DATABASE_URL=postgres://a?b=c":        "postgres://a?b=c",
		"DATABASE_URL = \"postgres://a\"\r\n":  "postgres://a",
		"DATABASE_URL='postgres://a' # mine":   "postgres://a",
		"DATABASE_URL=one\nDATABASE_URL=two\n": "two",
		"DATABASE_URL= # not yet":              "",
		"# DATABASE_URL=postgres://a":          "",
		"MY_DATABASE_URL=postgres://a":         "",
	}
	for text, want := range cases {
		if got := readEnvValue(text, "DATABASE_URL"); got != want {
			t.Errorf("%q: got %q, want %q", text, got, want)
		}
	}
}
