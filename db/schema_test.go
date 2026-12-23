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

	const insert = `insert into logs (user_id, film_id, rating) values ($1, $2, $3::text::numeric)`
	const constraint = "logs_rating_half_steps"
	for _, rating := range allowed {
		if by := refusedBy(t, conn, insert, person, film, rating); by != "" {
			t.Errorf("a rating of %s was refused by %s. %s", rating, by, numbersDiffer)
		}
	}
	for _, rating := range refused {
		if by := refusedBy(t, conn, insert, person, film, rating); by != constraint {
			t.Errorf("a rating of %s should be refused by %s, got %q. %s", rating, constraint, by, numbersDiffer)
		}
	}

	// A log may have no rating at all.
	testdb.MustExec(t, conn, `insert into logs (user_id, film_id) values ($1, $2)`, person, film)
}

// Every character JavaScript's trim() removes.
const javaScriptSpaces = "\t\n\v\f\r \u00a0\u1680" +
	"\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a" +
	"\u2028\u2029\u202f\u205f\u3000\ufeff"

// The app trims what a person writes before it is saved. The database refuses anything that is not trimmed,
// so "this log has words" is the same question everywhere: review <> ”.
func TestReviewsAreKeptTrimmed(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	const save = `insert into logs (user_id, film_id, review) values ($1, $2, $3)`
	const constraint = "logs_review_trimmed"

	// A review of any length is kept. There is no minimum.
	allowed := map[string]string{
		"nothing written":        "",
		"one letter":             "a",
		"three words":            "Loved the ending.",
		"spaces and lines in it": "The first half.\n\n\tThen the second.",
		"an accent and an emoji": "é 🎬",
	}
	for name, review := range allowed {
		if by := refusedBy(t, conn, save, person, film, review); by != "" {
			t.Errorf("%s: refused by %s", name, by)
		}
	}

	refused := map[string]string{
		"nothing but spaces":          "   ",
		"nothing but kinds of spaces": javaScriptSpaces,
		"a space before":              " a",
		"a line break after":          "a\n",
	}
	for _, space := range javaScriptSpaces {
		refused["nothing but "+strconv.QuoteRuneToASCII(space)] = string(space)
		refused[strconv.QuoteRuneToASCII(space)+" before"] = string(space) + "a"
		refused[strconv.QuoteRuneToASCII(space)+" after"] = "a" + string(space)
	}
	for name, review := range refused {
		if by := refusedBy(t, conn, save, person, film, review); by != constraint {
			t.Errorf("%s: should be refused by %s, got %q", name, constraint, by)
		}
	}

	// Changing a saved review is checked as well.
	if by := refusedBy(t, conn, `update logs set review = ' a' where review = 'a'`); by != constraint {
		t.Errorf("changing a review to an untrimmed one should be refused by %s, got %q", constraint, by)
	}
}

func TestReviewsHaveAMaximum(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	most, err := strconv.Atoi(configNumber(t, "LOG_STORED_TEXT_MAX_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	const save = `insert into logs (user_id, film_id, review) values ($1, $2, $3)`
	const constraint = "logs_review_not_too_long"

	if by := refusedBy(t, conn, save, person, film, strings.Repeat("a", most)); by != "" {
		t.Errorf("a review of %d characters was refused by %s. %s", most, by, numbersDiffer)
	}
	// An emoji is one character here, whatever JavaScript makes of it.
	if by := refusedBy(t, conn, save, person, film, strings.Repeat("🎬", most)); by != "" {
		t.Errorf("a review of %d emoji was refused by %s. %s", most, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, save, person, film, strings.Repeat("a", most+1)); by != constraint {
		t.Errorf("a review of %d characters should be refused by %s, got %q. %s", most+1, constraint, by, numbersDiffer)
	}
}

func TestSpoilersNeedWords(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	const save = `insert into logs (user_id, film_id, review, spoilers) values ($1, $2, $3, $4)`
	const constraint = "logs_spoilers_need_words"

	testdb.MustExec(t, conn, save, person, film, "He was dead all along.", true)
	testdb.MustExec(t, conn, save, person, film, "", false)
	if by := refusedBy(t, conn, save, person, film, "", true); by != constraint {
		t.Errorf("a spoiler mark on a log with no words should be refused by %s, got %q", constraint, by)
	}
	// Taking the words away from a marked review is refused too, until the mark goes with them.
	if by := refusedBy(t, conn, `update logs set review = '' where spoilers`); by != constraint {
		t.Errorf("emptying a review marked as a spoiler should be refused by %s, got %q", constraint, by)
	}
	testdb.MustExec(t, conn, `update logs set review = '', spoilers = false where spoilers`)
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

// A film watched twice is two logs, each with its own rating and review.
func TestAFilmCanBeLoggedTwice(t *testing.T) {
	conn := migratedDatabase(t)
	mara, theo, film := addPerson(t, conn), addPerson(t, conn), addFilm(t, conn)

	const log = `insert into logs (user_id, film_id, watched_on, rating, review) values ($1, $2, $3, $4, $5)`
	testdb.MustExec(t, conn, log, mara, film, "2024-03-01", "3", "Slow, I thought.")
	testdb.MustExec(t, conn, log, mara, film, "2026-11-20", "4.5", "I was wrong the first time.")
	// The same day twice is allowed too: a double showing happens.
	testdb.MustExec(t, conn, log, mara, film, "2026-11-20", "4.5", "And again that evening.")
	testdb.MustExec(t, conn, log, theo, film, "2026-11-20", "2", "Not for me.")

	if n := testdb.One[int](t, conn, `select count(*) from logs where user_id = $1 and review <> ''`, mara); n != 3 {
		t.Errorf("one person should have 3 reviews of one film, got %d", n)
	}

	// The id is the one thing that cannot repeat. The browser chooses it, so the same log sent twice is saved once.
	const withID = `insert into logs (id, user_id, film_id) values ($1, $2, $3)`
	const id = "8d0f7c1e-4a55-4a0b-9d5e-2f1f3b6a7c10"
	testdb.MustExec(t, conn, withID, id, mara, film)
	if by := refusedBy(t, conn, withID, id, theo, film); by != "logs_pkey" {
		t.Errorf("a second log with the same id should be refused by logs_pkey, got %q", by)
	}
}

// A log needs a person and a film that exist, and an import that exists when it names one.
func TestLogsPointAtRealRows(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	const nobody = "00000000-0000-4000-8000-000000000001"

	if by := refusedBy(t, conn, `insert into logs (user_id, film_id) values ($1, $2)`, nobody, film); by != "logs_user_id_fkey" {
		t.Errorf("a log by nobody should be refused by logs_user_id_fkey, got %q", by)
	}
	if by := refusedBy(t, conn, `insert into logs (user_id, film_id) values ($1, $2)`, person, nobody); by != "logs_film_id_fkey" {
		t.Errorf("a log of no film should be refused by logs_film_id_fkey, got %q", by)
	}
	if by := refusedBy(t, conn, `insert into logs (user_id, film_id, import_id) values ($1, $2, $3)`, person, film, nobody); by != "logs_import_id_fkey" {
		t.Errorf("a log from no import should be refused by logs_import_id_fkey, got %q", by)
	}

	// A film that has logs cannot be deleted from under them, and neither can an import.
	testdb.MustExec(t, conn, `insert into imports (id, user_id) values ($1, $2)`, nobody, person)
	testdb.MustExec(t, conn, `insert into logs (user_id, film_id, import_id) values ($1, $2, $3)`, person, film, nobody)
	if by := refusedBy(t, conn, `delete from films where id = $1`, film); by != "logs_film_id_fkey" {
		t.Errorf("deleting a logged film should be refused by logs_film_id_fkey, got %q", by)
	}
	if by := refusedBy(t, conn, `delete from imports where id = $1`, nobody); by != "logs_import_id_fkey" {
		t.Errorf("deleting an import that has logs should be refused by logs_import_id_fkey, got %q", by)
	}
}

// The server's own clock says when a log arrived, whatever the log says about when it was made.
func TestALogKeepsWhenItArrived(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)

	testdb.MustExec(t, conn, `insert into logs (user_id, film_id, created_at) values ($1, $2, '2019-05-04T10:00:00Z')`, person, film)
	if !testdb.One[bool](t, conn, `select created_at = '2019-05-04T10:00:00Z' and received_at > now() - interval '1 minute' from logs`) {
		t.Error("a log from 2019 should keep that moment in created_at, and have now in received_at")
	}
}

// The app counts with one statement that adds a row or adds to the one that is there. That needs one row for
// each limit and each person, which the primary key keeps.
func TestARateLimitHasOneCountForEachPerson(t *testing.T) {
	conn := migratedDatabase(t)
	const count = `insert into rate_limits (name, key, count, expires_at) values ($1, $2, 1, now() + interval '1 minute')`
	testdb.MustExec(t, conn, count, "logs-write", "tess")
	testdb.MustExec(t, conn, count, "logs-write", "mara")
	testdb.MustExec(t, conn, count, "search", "tess")
	if by := refusedBy(t, conn, count, "logs-write", "tess"); by != "rate_limits_pkey" {
		t.Errorf("a second count of one limit for one person should be refused by rate_limits_pkey, got %q", by)
	}

	const again = count + ` on conflict (name, key) do update set count = rate_limits.count + excluded.count returning count`
	if got := testdb.One[int](t, conn, again, "logs-write", "tess"); got != 2 {
		t.Errorf("counting again should add to the row that is there, got a count of %d, want 2", got)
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
}

// The database's own copy of the rules in lib/profile/username.ts.
func TestUsernamesFollowTheRules(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	least, leastErr := strconv.Atoi(configNumber(t, "USERNAME_MIN_CHARS"))
	most, mostErr := strconv.Atoi(configNumber(t, "USERNAME_MAX_CHARS"))
	if err := errors.Join(leastErr, mostErr); err != nil {
		t.Fatal(err)
	}

	const refused = "profiles_username_allowed"
	outcomes := map[string]string{
		strings.Repeat("a", least):   "",
		strings.Repeat("_", most):    "",
		"mara_k_7":                   "",
		"":                           refused,
		strings.Repeat("a", least-1): refused,
		strings.Repeat("a", most+1):  refused,
		"Mara":                       refused,
		"mara k":                     refused,
		"mara-k":                     refused,
		"mara\n":                     refused,
		"márá":                       refused,
	}
	for username, want := range outcomes {
		if by := refusedBy(t, conn, `update profiles set username = $2 where id = $1`, person, username); by != want {
			t.Errorf("%q should be refused by %q, got %q. %s", username, want, by, numbersDiffer)
		}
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
	testdb.MustExec(t, conn, `insert into reports (reporter_id, target_type, target_id, reason) values ($1, 'person', $2, 'Rude')`, person, other)
	// A count for a rate limit. It names nobody: the app stores a hash.
	testdb.MustExec(t, conn, `insert into rate_limits (name, key, count, expires_at) values ('logs-write', 'a-made-up-hash', 1, now() + interval '1 minute')`)

	// Each has a log from the log window and one from an import of their own.
	for _, one := range []string{person, other} {
		testdb.MustExec(t, conn, `insert into logs (user_id, film_id, watched_on, rating, review) values ($1, $2, '2026-01-01', 4, 'A note')`, one, film)
		testdb.MustExec(t, conn, `
			with added as (insert into imports (user_id) values ($1) returning id)
			insert into logs (user_id, film_id, import_id) select $1, $2, id from added`, one, film)
	}
	// Each follows the other, and blocks them.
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
		"profiles": 1, "logs": 2, "imports": 1,
		"follows": 0, "blocks": 0,
		"reports": 1, "invites": 2, "films": 1,
		"rate_limits": 1,
	}
	for table, want := range rowsLeft {
		if got := testdb.One[int](t, conn, `select count(*) from `+table); got != want {
			t.Errorf("%s has %d rows left, want %d", table, got, want)
		}
	}
	// The deleted person's logs point at their imports, and both go in the one statement.
	for _, table := range []string{"logs", "imports"} {
		if left := testdb.List[string](t, conn, `select distinct user_id::text from `+table); !slices.Equal(left, []string{other}) {
			t.Errorf("%s should hold only the other person's rows, got rows of %v", table, left)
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
		"profiles", "invites", "films", "people_credits", "film_genres", "logs",
		"follows", "blocks", "reports", "imports", "rate_limits", "goose_db_version",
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
