package main

import (
	"errors"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// configNumber reads a number out of lib/config.ts, where every product number lives.
// The database has its own copy of these numbers. Testing it with the ones from the app
// means that changing one side and not the other fails here.
func configNumber(t *testing.T, name string) string {
	t.Helper()
	text, err := os.ReadFile("../lib/config.ts")
	if err != nil {
		t.Fatal(err)
	}
	found := regexp.MustCompile(`(?m)^export const ` + name + ` = ([0-9._]+);`).FindSubmatch(text)
	if found == nil {
		t.Fatalf("%s is not in lib/config.ts as a plain number", name)
	}
	return strings.ReplaceAll(string(found[1]), "_", "")
}

const numbersDiffer = "If you changed a number in lib/config.ts, add a migration that changes it in the database too."

func TestRatingsAreHalfSteps(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	limits := []any{configNumber(t, "RATING_MIN"), configNumber(t, "RATING_MAX"), configNumber(t, "RATING_STEP")}

	// Postgres does the sums, so no rating is changed by rounding on the way.
	allowed := testdb.List[string](t, conn,
		`select value::text from generate_series($1::text::numeric, $2::text::numeric, $3::text::numeric) value`, limits...)
	refused := testdb.List[string](t, conn, `
		with limits as (select $1::text::numeric as low, $2::text::numeric as high, $3::text::numeric as step)
		select unnest(array[
			low - step, low - 0.01, low + step / 2, low + 0.01,
			high + step, high + 0.01, high - step / 2, high - 0.01,
			0, -low, 3.04, 'NaN', 'Infinity', '-Infinity'
		])::text from limits`, limits...)

	columns := []struct{ insert, constraint string }{
		{
			`insert into ratings (user_id, film_id, value, source) values ($1, $2, $3::text::numeric, 'site')
			on conflict (user_id, film_id) do update set value = excluded.value`,
			"ratings_value_half_steps",
		},
		{
			`insert into diary_entries (user_id, film_id, rating) values ($1, $2, $3::text::numeric)`,
			"diary_entries_rating_half_steps",
		},
	}
	for _, column := range columns {
		for _, rating := range allowed {
			if by := refusedBy(t, conn, column.insert, person, film, rating); by != "" {
				t.Errorf("a rating of %s was refused by %s. %s", rating, by, numbersDiffer)
			}
		}
		for _, rating := range refused {
			if by := refusedBy(t, conn, column.insert, person, film, rating); by != column.constraint {
				t.Errorf("a rating of %s should be refused by %s, got %q. %s", rating, column.constraint, by, numbersDiffer)
			}
		}
	}

	// A viewing may have no rating at all.
	testdb.MustExec(t, conn, `insert into diary_entries (user_id, film_id) values ($1, $2)`, person, film)
}

// Every character JavaScript's trim() removes.
const javaScriptSpaces = "\t\n\v\f\r \u00a0\u1680" +
	"\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a" +
	"\u2028\u2029\u202f\u205f\u3000\ufeff"

func TestPublishedReviewsAreLongEnough(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	least, err := strconv.Atoi(configNumber(t, "REVIEW_MIN_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	const save = `insert into reviews (user_id, film_id, body, status) values ($1, $2, $3, $4)
		on conflict (user_id, film_id) do update set body = excluded.body, status = excluded.status`
	const constraint = "reviews_published_long_enough"

	long, short := strings.Repeat("a", least), strings.Repeat("a", least-1)

	allowed := map[string][2]string{
		"exactly long enough":         {long, "published"},
		"long enough, with accents":   {strings.Repeat("é", least), "published"},
		"long enough, with spaces":    {"  " + long + "\n", "published"},
		"short but private":           {short, "private"},
		"short but removed":           {short, "removed"},
		"spaces inside count as text": {"a" + strings.Repeat(" ", least-2) + "a", "published"},
	}
	for name, review := range allowed {
		if by := refusedBy(t, conn, save, person, film, review[0], review[1]); by != "" {
			t.Errorf("%s: refused by %s. %s", name, by, numbersDiffer)
		}
	}

	refused := map[string]string{
		"one character short":         short,
		"short, with accents":         strings.Repeat("é", least-1),
		"empty":                       "",
		"nothing but spaces":          strings.Repeat(" ", least),
		"every kind of space, mixed":  javaScriptSpaces + short + javaScriptSpaces,
		"nothing but kinds of spaces": strings.Repeat(javaScriptSpaces, least),
	}
	for _, space := range javaScriptSpaces {
		refused["padded with "+strconv.QuoteRuneToASCII(space)] = string(space) + short + string(space)
	}
	for name, body := range refused {
		if by := refusedBy(t, conn, save, person, film, body, "published"); by != constraint {
			t.Errorf("%s: should be refused by %s, got %q. %s", name, constraint, by, numbersDiffer)
		}
	}

	// Publishing a note that is already saved is checked as well.
	testdb.MustExec(t, conn, save, person, film, short, "private")
	if by := refusedBy(t, conn, `update reviews set status = 'published'`); by != constraint {
		t.Errorf("publishing a short note should be refused by %s, got %q", constraint, by)
	}
}

func TestNobodyFollowsThemselves(t *testing.T) {
	conn := migratedDatabase(t)
	mara, theo := addPerson(t, conn), addPerson(t, conn)
	const follow = `insert into follows (follower_id, followee_id) values ($1, $2)`

	if by := refusedBy(t, conn, follow, mara, mara); by != "follows_not_yourself" {
		t.Errorf("following yourself should be refused by follows_not_yourself, got %q", by)
	}
	testdb.MustExec(t, conn, follow, mara, theo)
	testdb.MustExec(t, conn, follow, theo, mara)
}

func TestOnlyOnePerPersonPerFilm(t *testing.T) {
	conn := migratedDatabase(t)
	mara, theo, film := addPerson(t, conn), addPerson(t, conn), addFilm(t, conn)

	const rate = `insert into ratings (user_id, film_id, value, source) values ($1, $2, 4, $3)`
	testdb.MustExec(t, conn, rate, mara, film, "site")
	testdb.MustExec(t, conn, rate, theo, film, "site")
	if by := refusedBy(t, conn, rate, mara, film, "import"); by != "ratings_pkey" {
		t.Errorf("a second rating should be refused by ratings_pkey, got %q", by)
	}

	const review = `insert into reviews (user_id, film_id, body) values ($1, $2, 'A note')`
	testdb.MustExec(t, conn, review, mara, film)
	testdb.MustExec(t, conn, review, theo, film)
	if by := refusedBy(t, conn, review, mara, film); by != "reviews_user_id_film_id_key" {
		t.Errorf("a second review should be refused by reviews_user_id_film_id_key, got %q", by)
	}
}

func TestUsernamesAreUnique(t *testing.T) {
	conn := migratedDatabase(t)
	// Two people who have not chosen a username yet do not clash.
	mara, theo := addPerson(t, conn), addPerson(t, conn)

	const choose = `update profiles set username = $2 where id = $1`
	testdb.MustExec(t, conn, choose, mara, "mara_k")
	if by := refusedBy(t, conn, choose, theo, "mara_k"); by != "profiles_username_key" {
		t.Errorf("a taken username should be refused by profiles_username_key, got %q", by)
	}
	// Capitals are refused before they can clash, so the same name cannot come in twice that way either.
	if by := refusedBy(t, conn, choose, theo, "Mara_K"); by != "profiles_username_allowed" {
		t.Errorf("a username with capitals should be refused by profiles_username_allowed, got %q", by)
	}
}

// The rules are in lib/profile/username.ts, which checks what people type. This is the database's own copy.
func TestUsernamesFollowTheRules(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	least, err := strconv.Atoi(configNumber(t, "USERNAME_MIN_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	most, err := strconv.Atoi(configNumber(t, "USERNAME_MAX_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	const choose = `update profiles set username = $2 where id = $1`
	const constraint = "profiles_username_allowed"

	allowed := []string{strings.Repeat("a", least), strings.Repeat("a", most), strings.Repeat("_", least), "mara_k_2046", "007"}
	for _, username := range allowed {
		if by := refusedBy(t, conn, choose, person, username); by != "" {
			t.Errorf("%q was refused by %s. %s", username, by, numbersDiffer)
		}
	}

	refused := []string{
		"", strings.Repeat("a", least-1), strings.Repeat("a", most+1), strings.Repeat("a", 300),
		"Mara", "mara k", "mara-k", " mara", "mara\n", "ma\nra", "márá", "<b>mara", "mara\u200b",
	}
	for _, username := range refused {
		if by := refusedBy(t, conn, choose, person, username); by != constraint {
			t.Errorf("%q should be refused by %s, got %q. %s", username, constraint, by, numbersDiffer)
		}
	}

	// Nobody has a username until they choose one.
	testdb.MustExec(t, conn, choose, person, nil)
}

func TestCountsShowUntilHidden(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	if !testdb.One[bool](t, conn, `select show_counts from profiles where id = $1`, person) {
		t.Error("the counts should show until the person hides them")
	}
}

// fillEveryTable puts at least one row in every table. It gives back two people:
// one with a row in every table that can hold one, and one who only knows the first.
func fillEveryTable(t *testing.T, conn *pgx.Conn) (person, other string) {
	t.Helper()
	person, other = addPerson(t, conn), addPerson(t, conn)
	film := addFilm(t, conn)
	testdb.MustExec(t, conn, `insert into people_credits (film_id, role, position, name) values ($1, 'director', 0, 'Made Up')`, film)
	testdb.MustExec(t, conn, `insert into film_genres (film_id, position, genre) values ($1, 0, 'Drama')`, film)

	testdb.MustExec(t, conn, `insert into invites (code, created_by) values ('MADE-BY-PERSON', $1)`, person)
	testdb.MustExec(t, conn, `insert into invites (code, created_by, used_by, used_at) values ('USED-BY-PERSON', $1, $2, now())`, other, person)
	testdb.MustExec(t, conn, `insert into imports (user_id) values ($1)`, person)
	testdb.MustExec(t, conn, `insert into reports (reporter_id, target_type, target_id, reason) values ($1, 'person', $2, 'Rude')`, person, other)

	for _, one := range []string{person, other} {
		testdb.MustExec(t, conn, `insert into ratings (user_id, film_id, value, source) values ($1, $2, 4, 'site')`, one, film)
		testdb.MustExec(t, conn, `insert into diary_entries (user_id, film_id, watched_on) values ($1, $2, '2026-01-01')`, one, film)
		testdb.MustExec(t, conn, `insert into reviews (user_id, film_id, body) values ($1, $2, 'A note')`, one, film)
	}
	// Each marks the other's review as helpful, follows them, and blocks them.
	testdb.MustExec(t, conn, `insert into helpful_votes (review_id, user_id)
		select reviews.id, profiles.id from reviews join profiles on profiles.id <> reviews.user_id`)
	for _, table := range []string{"follows (follower_id, followee_id)", "blocks (blocker_id, blocked_id)"} {
		testdb.MustExec(t, conn, `insert into `+table+` values ($1, $2), ($2, $1)`, person, other)
	}
	return person, other
}

func TestDeletingAnAccount(t *testing.T) {
	conn := migratedDatabase(t)
	person, other := fillEveryTable(t, conn)

	testdb.MustExec(t, conn, `delete from auth.users where id = $1`, person)

	// What is left belongs to the other person, or to nobody.
	rowsLeft := map[string]int{
		"profiles": 1, "ratings": 1, "diary_entries": 1, "reviews": 1,
		"helpful_votes": 0, "follows": 0, "blocks": 0, "imports": 0,
		"reports": 1, "invites": 2, "films": 1,
	}
	for table, want := range rowsLeft {
		if got := testdb.One[int](t, conn, `select count(*) from `+table); got != want {
			t.Errorf("%s has %d rows left, want %d", table, got, want)
		}
	}
	for _, table := range []string{"ratings", "diary_entries", "reviews"} {
		if left := testdb.One[string](t, conn, `select user_id::text from `+table); left != other {
			t.Errorf("%s kept the row of the deleted person", table)
		}
	}
	if !testdb.One[bool](t, conn, `select reporter_id is null from reports`) {
		t.Error("the report should no longer say who made it")
	}
	if !testdb.One[bool](t, conn, `select created_by is null from invites where code = 'MADE-BY-PERSON'`) {
		t.Error("the invite should no longer say who made it")
	}
	if !testdb.One[bool](t, conn, `select used_by is null and used_at is not null from invites where code = 'USED-BY-PERSON'`) {
		t.Error("a used code should stay used and no longer say who used it")
	}
}

// Every table in the public schema, goose's own included. A table added later is in this list by itself.
const publicTables = `select relname::text from pg_class
	where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by relname`

func TestEveryTableIsLocked(t *testing.T) {
	conn := migratedDatabase(t)

	tables := testdb.List[string](t, conn, publicTables)
	for _, table := range []string{
		"profiles", "invites", "films", "people_credits", "film_genres", "ratings", "diary_entries",
		"reviews", "helpful_votes", "follows", "blocks", "reports", "imports", "goose_db_version",
	} {
		if !slices.Contains(tables, table) {
			t.Errorf("there is no table named %s", table)
		}
	}

	open := testdb.List[string](t, conn, `select relname::text from pg_class
		where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relrowsecurity`)
	if len(open) > 0 {
		t.Errorf("these tables need \"enable row level security\" in their migration: %v", open)
	}
	policies := testdb.List[string](t, conn, `select tablename || ': ' || policyname from pg_policies where schemaname = 'public'`)
	if len(policies) > 0 {
		t.Errorf("the public key must reach nothing, so there should be no policies: %v", policies)
	}
}

func TestThePublicKeyReachesNothing(t *testing.T) {
	conn := migratedDatabase(t)
	fillEveryTable(t, conn)
	// The worst case: the roles may do anything, and only row-level security is in the way.
	testdb.MustExec(t, conn, `grant usage on schema public to anon, authenticated`)
	testdb.MustExec(t, conn, `grant all privileges on all tables in schema public to anon, authenticated`)
	testdb.MustExec(t, conn, `grant all privileges on all sequences in schema public to anon, authenticated`)

	for _, table := range testdb.List[string](t, conn, publicTables) {
		name := pgx.Identifier{table}.Sanitize()
		if testdb.One[int](t, conn, `select count(*) from `+name) == 0 {
			t.Errorf("%s is empty, so this test proves nothing about it. Add a row in fillEveryTable", table)
		}
		for _, role := range []string{"anon", "authenticated"} {
			testdb.MustExec(t, conn, `set role `+role)

			if rows := testdb.One[int](t, conn, `select count(*) from `+name); rows != 0 {
				t.Errorf("%s can read %d rows of %s", role, rows, table)
			}
			// Row-level security is checked before the columns are, so an empty row is enough to try.
			_, err := conn.Exec(t.Context(), `insert into `+name+` default values`)
			var refused *pgconn.PgError
			if !errors.As(err, &refused) || !strings.Contains(refused.Message, "row-level security") {
				t.Errorf("%s adding to %s should be refused by row-level security, got: %v", role, table, err)
			}

			testdb.MustExec(t, conn, `reset role`)
		}
	}
}
