package main

import (
	"bytes"
	"database/sql"
	"slices"
	"strings"
	"testing"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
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

// The version of the last migration before the four old tables became logs.
const beforeLogs = 3

// databaseAt makes a new database with the migrations up to a version in it. It gives goose, to go further, and a connection.
func databaseAt(t *testing.T, version int64) (*goose.Provider, *pgx.Conn) {
	t.Helper()
	url := testdb.Empty(t)
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	provider, err := newProvider(db)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.UpTo(t.Context(), version); err != nil {
		t.Fatal(err)
	}
	return provider, testdb.Connect(t, url)
}

// What the seed program wrote to the old tables is carried over: one log for each rating with its review.
func TestOldRatingsAndReviewsBecomeLogs(t *testing.T) {
	provider, conn := databaseAt(t, beforeLogs)
	mara, theo, film, other := addPerson(t, conn), addPerson(t, conn), addFilm(t, conn), addFilm(t, conn)

	const rate = `insert into ratings (user_id, film_id, value, source, updated_at) values ($1, $2, $3, 'site', '2026-02-02T12:00:00Z')`
	const review = `insert into reviews (user_id, film_id, body, status, spoilers, published_at) values ($1, $2, $3, $4, $5, $6)`
	// As the seed wrote them: a rating and a published review.
	testdb.MustExec(t, conn, rate, mara, film, "4.5")
	testdb.MustExec(t, conn, review, mara, film, "  The ending earns it.\n", "published", true, "2026-03-03T12:00:00Z")
	// A rating with no review, and a private review with no rating.
	testdb.MustExec(t, conn, rate, mara, other, "2")
	testdb.MustExec(t, conn, review, theo, film, "Only for me", "private", false, nil)
	// A review an admin took down.
	testdb.MustExec(t, conn, rate, theo, other, "1")
	testdb.MustExec(t, conn, review, theo, other, "Rude words", "removed", false, "2026-04-04T12:00:00Z")

	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatal(err)
	}

	got := testdb.List[string](t, conn, `
		select concat_ws(' | ',
			case user_id when $1 then 'mara' else 'theo' end,
			case film_id when $2 then 'film' else 'other' end,
			coalesce(rating::text, 'no rating'), quote_literal(review),
			case when review_private then 'private' else 'public' end,
			case when spoilers then 'spoilers' else 'no spoilers' end,
			case when review_removed_at is null then 'up' else 'removed' end,
			to_char(created_at at time zone 'UTC', 'YYYY-MM-DD'))
		from logs order by 1`, mara, film)
	want := []string{
		"mara | film | 4.5 | 'The ending earns it.' | public | spoilers | up | 2026-03-03",
		"mara | other | 2 | '' | public | no spoilers | up | 2026-02-02",
		"theo | film | no rating | 'Only for me' | private | no spoilers | up | " + testdb.One[string](t, conn, `select to_char(now() at time zone 'UTC', 'YYYY-MM-DD')`),
		"theo | other | 1 | 'Rude words' | public | no spoilers | removed | 2026-04-04",
	}
	if !slices.Equal(got, want) {
		t.Errorf("got the logs\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}

	if left := testdb.List[string](t, conn, `select relname::text from pg_class
		where relnamespace = 'public'::regnamespace and relname in ('ratings', 'diary_entries', 'reviews', 'helpful_votes')`); len(left) > 0 {
		t.Errorf("the old tables should be gone, still there: %v", left)
	}
}

// Nothing but the seed wrote to the old tables. A row of any other kind stops the migration, so someone looks first.
func TestRowsNobodyShouldHaveWrittenStopTheMigration(t *testing.T) {
	rows := map[string]string{
		"a diary entry":      `insert into diary_entries (user_id, film_id) values ($1, $2)`,
		"an imported rating": `insert into ratings (user_id, film_id, value, source) values ($1, $2, 3, 'import')`,
		"a helpful vote": `
			with review as (insert into reviews (user_id, film_id, body) values ($1, $2, 'A note') returning id)
			insert into helpful_votes (review_id, user_id) select id, $1 from review`,
	}
	for name, insert := range rows {
		t.Run(name, func(t *testing.T) {
			provider, conn := databaseAt(t, beforeLogs)
			person, film := addPerson(t, conn), addFilm(t, conn)
			// A rating the seed could have written, on another film, which must survive the stop.
			testdb.MustExec(t, conn, `insert into ratings (user_id, film_id, value, source) values ($1, $2, 4, 'site')`, person, addFilm(t, conn))
			testdb.MustExec(t, conn, insert, person, film)
			before := testdb.List[string](t, conn, publicTables)

			_, err := provider.Up(t.Context())
			if err == nil || !strings.Contains(err.Error(), "Nothing was changed") {
				t.Fatalf("the migration should stop and say nothing was changed, got: %v", err)
			}
			if after := testdb.List[string](t, conn, publicTables); !slices.Equal(after, before) {
				t.Errorf("the tables should be as they were, got %v, want %v", after, before)
			}
			if n := testdb.One[int](t, conn, `select count(*) from ratings`); n == 0 {
				t.Error("the ratings should still be there")
			}
		})
	}
}
