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

// The database's own copy of the details line's limit (LOG_DETAILS_LINE_MAX_CHARS in lib/config.ts).
func TestDetailsLineHasAMaximumAndIsNeverEmpty(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	most, err := strconv.Atoi(configNumber(t, "LOG_DETAILS_LINE_MAX_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	const save = `insert into logs (user_id, film_id, details_line) values ($1, $2, $3)`
	const tooLong = "logs_details_line_not_too_long"

	// A log made before the column, or brought from a file, has no line.
	if by := refusedBy(t, conn, `insert into logs (user_id, film_id) values ($1, $2)`, person, film); by != "" {
		t.Errorf("a log with no details line was refused by %s", by)
	}
	var withoutLine int
	if err := conn.QueryRow(t.Context(), `select count(*) from logs where details_line is null`).Scan(&withoutLine); err != nil {
		t.Fatal(err)
	}
	if withoutLine != 1 {
		t.Errorf("a log saved without a details line should hold null, found %d such logs", withoutLine)
	}

	if by := refusedBy(t, conn, save, person, film, strings.Repeat("a", most)); by != "" {
		t.Errorf("a details line of %d characters was refused by %s. %s", most, by, numbersDiffer)
	}
	// An emoji is one character here, whatever JavaScript makes of it.
	if by := refusedBy(t, conn, save, person, film, strings.Repeat("🎬", most)); by != "" {
		t.Errorf("a details line of %d emoji was refused by %s. %s", most, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, save, person, film, strings.Repeat("a", most+1)); by != tooLong {
		t.Errorf("a details line of %d characters should be refused by %s, got %q. %s", most+1, tooLong, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, save, person, film, ""); by != "logs_details_line_not_empty" {
		t.Errorf("an empty details line should be refused by logs_details_line_not_empty, got %q", by)
	}
	// Changing a saved line is checked as well.
	if by := refusedBy(t, conn, `update logs set details_line = $1 where details_line is null`, strings.Repeat("a", most+1)); by != tooLong {
		t.Errorf("changing a details line to %d characters should be refused by %s, got %q", most+1, tooLong, by)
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

// Want to watch holds a film once for each person, and only real people and real films.
func TestAFilmIsSavedOnce(t *testing.T) {
	conn := migratedDatabase(t)
	mara, theo, film := addPerson(t, conn), addPerson(t, conn), addFilm(t, conn)
	const nobody = "00000000-0000-4000-8000-000000000001"
	const save = `insert into saved_films (user_id, film_id) values ($1, $2)`

	testdb.MustExec(t, conn, save, mara, film)
	testdb.MustExec(t, conn, save, theo, film)
	if by := refusedBy(t, conn, save, mara, film); by != "saved_films_pkey" {
		t.Errorf("saving a film a second time should be refused by saved_films_pkey, got %q", by)
	}
	if by := refusedBy(t, conn, save, nobody, film); by != "saved_films_user_id_fkey" {
		t.Errorf("a film saved by nobody should be refused by saved_films_user_id_fkey, got %q", by)
	}
	if by := refusedBy(t, conn, save, mara, nobody); by != "saved_films_film_id_fkey" {
		t.Errorf("saving no film should be refused by saved_films_film_id_fkey, got %q", by)
	}
	// A saved film cannot be deleted from under the people who saved it.
	if by := refusedBy(t, conn, `delete from films where id = $1`, film); by != "saved_films_film_id_fkey" {
		t.Errorf("deleting a saved film should be refused by saved_films_film_id_fkey, got %q", by)
	}

	// The moment is the server's own unless one is given, as for a film brought from a browser.
	testdb.MustExec(t, conn, `insert into saved_films (user_id, film_id, saved_at) values ($1, $2, '2019-05-04T10:00:00Z')`, mara, addFilm(t, conn))
	if n := testdb.One[int](t, conn, `select count(*) from saved_films where user_id = $1 and (saved_at = '2019-05-04T10:00:00Z' or saved_at > now() - interval '1 minute')`, mara); n != 2 {
		t.Errorf("one film should keep the moment it was given and the other should have now, got %d of 2", n)
	}
}

// The database's own copy of the list rules in lib/lists/model.ts and lib/config.ts.
func TestListsFollowTheRules(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	number := func(name string) int {
		n, err := strconv.Atoi(configNumber(t, name))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	longestName, longestDescription := number("LIST_NAME_MAX_CHARS"), number("LIST_DESCRIPTION_MAX_CHARS")
	const create = `insert into lists (user_id, name, description) values ($1, $2, $3)`

	names := map[string]string{
		"a":                                "",
		"Films for a long winter":          "",
		strings.Repeat("a", longestName):   "",
		strings.Repeat("🎬", longestName):   "",
		strings.Repeat("a", longestName+1): "lists_name_not_too_long",
		"":                                 "lists_name_has_words",
		"   ":                              "lists_name_has_words",
		javaScriptSpaces:                   "lists_name_has_words",
	}
	for name, want := range names {
		if by := refusedBy(t, conn, create, person, name, ""); by != want {
			t.Errorf("a list named %q should be refused by %q, got %q. %s", name, want, by, numbersDiffer)
		}
	}
	if by := refusedBy(t, conn, create, person, "Long", strings.Repeat("a", longestDescription)); by != "" {
		t.Errorf("a description of %d characters was refused by %s. %s", longestDescription, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, create, person, "Too long", strings.Repeat("a", longestDescription+1)); by != "lists_description_not_too_long" {
		t.Errorf("a description of %d characters should be refused by lists_description_not_too_long, got %q. %s", longestDescription+1, by, numbersDiffer)
	}
	// Changing a saved list is checked as well.
	if by := refusedBy(t, conn, `update lists set name = ' ' where name = 'Long'`); by != "lists_name_has_words" {
		t.Errorf("emptying a list's name should be refused by lists_name_has_words, got %q", by)
	}

	// A new list is only its owner's to see, has no description and is not a ranking, until the person says otherwise.
	if !testdb.One[bool](t, conn, `
		with made as (insert into lists (user_id, name) values ($1, 'Plain') returning only_me, ranked, description)
		select only_me and not ranked and description = '' from made`, person) {
		t.Error("a new list should start as only me, not ranked, with no description")
	}
	if by := refusedBy(t, conn, `insert into lists (user_id, name) values ('00000000-0000-4000-8000-000000000001', 'Nobody''s')`); by != "lists_user_id_fkey" {
		t.Errorf("a list by nobody should be refused by lists_user_id_fkey, got %q", by)
	}
}

// A list holds a film once, each film has a place of its own, and one statement can put them in a new order.
func TestAListKeepsItsOrder(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	first, second, third := addFilm(t, conn), addFilm(t, conn), addFilm(t, conn)
	list := testdb.One[string](t, conn, `insert into lists (user_id, name) values ($1, 'Order') returning id::text`, person)
	other := testdb.One[string](t, conn, `insert into lists (user_id, name) values ($1, 'Another') returning id::text`, person)
	const add = `insert into list_films (list_id, film_id, position, note) values ($1, $2, $3, $4)`

	testdb.MustExec(t, conn, add, list, first, 0, "")
	testdb.MustExec(t, conn, add, list, second, 1, "The one to start with.")
	// The same film and the same place are both free in another list.
	testdb.MustExec(t, conn, add, other, first, 0, "")

	if by := refusedBy(t, conn, add, list, first, 2, ""); by != "list_films_pkey" {
		t.Errorf("a film in a list twice should be refused by list_films_pkey, got %q", by)
	}
	if by := refusedBy(t, conn, add, list, third, 1, ""); by != "list_films_position_key" {
		t.Errorf("two films in one place should be refused by list_films_position_key, got %q", by)
	}
	if by := refusedBy(t, conn, add, list, third, -1, ""); by != "list_films_position_not_negative" {
		t.Errorf("a place before the first should be refused by list_films_position_not_negative, got %q", by)
	}
	longest, err := strconv.Atoi(configNumber(t, "LIST_NOTE_MAX_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	if by := refusedBy(t, conn, add, list, third, 2, strings.Repeat("a", longest+1)); by != "list_films_note_not_too_long" {
		t.Errorf("a note of %d characters should be refused by list_films_note_not_too_long, got %q. %s", longest+1, by, numbersDiffer)
	}
	testdb.MustExec(t, conn, add, list, third, 2, strings.Repeat("a", longest))
	if by := refusedBy(t, conn, add, list, "00000000-0000-4000-8000-000000000001", 3, ""); by != "list_films_film_id_fkey" {
		t.Errorf("no film in a list should be refused by list_films_film_id_fkey, got %q", by)
	}

	// The last film goes first and the others move down, in one statement, though every place is taken on the way.
	testdb.MustExec(t, conn, `update list_films set position = (position + 1) % 3 where list_id = $1`, list)
	order := testdb.List[string](t, conn, `select film_id::text from list_films where list_id = $1 order by position`, list)
	if !slices.Equal(order, []string{third, first, second}) {
		t.Errorf("the films should be in their new order, got %v", order)
	}
	// A statement that would leave two films in one place is still refused.
	if by := refusedBy(t, conn, `update list_films set position = 0 where list_id = $1`, list); by != "list_films_position_key" {
		t.Errorf("moving every film to the first place should be refused by list_films_position_key, got %q", by)
	}

	// Deleting a list deletes its films, and leaves the other list's.
	testdb.MustExec(t, conn, `delete from lists where id = $1`, list)
	if n := testdb.One[int](t, conn, `select count(*) from list_films`); n != 1 {
		t.Errorf("only the other list's film should be left, got %d rows", n)
	}
}

// The profile's row of favourites has FAVOURITES_MAX places, and the database holds that limit by itself.
func TestFavouritesFitTheRow(t *testing.T) {
	conn := migratedDatabase(t)
	mara, theo := addPerson(t, conn), addPerson(t, conn)
	most, err := strconv.Atoi(configNumber(t, "FAVOURITES_MAX"))
	if err != nil {
		t.Fatal(err)
	}
	const add = `insert into favourites (user_id, film_id, position) values ($1, $2, $3)`

	films := make([]string, most)
	for place := range most {
		films[place] = addFilm(t, conn)
		if by := refusedBy(t, conn, add, mara, films[place], place); by != "" {
			t.Errorf("favourite number %d of %d was refused by %s. %s", place+1, most, by, numbersDiffer)
		}
	}
	extra := addFilm(t, conn)
	if by := refusedBy(t, conn, add, mara, extra, most); by != "favourites_position_in_row" {
		t.Errorf("favourite number %d should be refused by favourites_position_in_row, got %q. %s", most+1, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, add, mara, extra, -1); by != "favourites_position_in_row" {
		t.Errorf("a place before the first should be refused by favourites_position_in_row, got %q", by)
	}
	// With every place taken there is nowhere left to put one more.
	if by := refusedBy(t, conn, add, mara, extra, 0); by != "favourites_position_key" {
		t.Errorf("a second film in the first place should be refused by favourites_position_key, got %q", by)
	}
	// Another person has a row of their own, and the same film may be in both.
	testdb.MustExec(t, conn, add, theo, films[0], 0)
	if by := refusedBy(t, conn, add, theo, films[0], 1); by != "favourites_pkey" {
		t.Errorf("a film that is a favourite twice should be refused by favourites_pkey, got %q", by)
	}

	// The whole row turns round in one statement.
	testdb.MustExec(t, conn, `update favourites set position = $2 - 1 - position where user_id = $1`, mara, most)
	order := testdb.List[string](t, conn, `select film_id::text from favourites where user_id = $1 order by position`, mara)
	slices.Reverse(films)
	if !slices.Equal(order, films) {
		t.Errorf("the favourites should be in the opposite order, got %v, want %v", order, films)
	}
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

// What an import added is kept as one object, no larger than IMPORT_RECORD_MAX_BYTES in lib/config.ts.
func TestAnImportsRecordIsAnObjectOfLimitedSize(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	most, err := strconv.Atoi(configNumber(t, "IMPORT_RECORD_MAX_BYTES"))
	if err != nil {
		t.Fatal(err)
	}
	const save = `insert into imports (user_id, record) values ($1, $2::jsonb)`

	// An import made before the column, or one that has been undone, has no record.
	if by := refusedBy(t, conn, `insert into imports (user_id) values ($1)`, person); by != "" {
		t.Errorf("an import with no record was refused by %s", by)
	}
	if by := refusedBy(t, conn, save, person, `{"importId": "made-up", "savedFilmIds": ["tmdb-1"]}`); by != "" {
		t.Errorf("an import with a record was refused by %s", by)
	}
	for _, notAnObject := range []string{`[]`, `"words"`, `7`, `null`} {
		if by := refusedBy(t, conn, save, person, notAnObject); by != "imports_record_is_object" {
			t.Errorf("a record of %s should be refused by imports_record_is_object, got %q", notAnObject, by)
		}
	}

	// The size is counted as the record is held before it is stored, so text that would pack down small is still
	// counted in full. One letter more or less in the record is one byte more or less.
	const sized = `insert into imports (user_id, record) values ($1, jsonb_build_object('a', repeat('a', $2::int)))`
	empty := testdb.One[int](t, conn, `select pg_column_size(jsonb_build_object('a', ''))`)
	if by := refusedBy(t, conn, sized, person, most-empty); by != "" {
		t.Errorf("a record of %d bytes was refused by %s. %s", most, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, sized, person, most-empty+1); by != "imports_record_size" {
		t.Errorf("a record of %d bytes should be refused by imports_record_size, got %q. %s", most+1, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, `update imports set record = jsonb_build_object('a', repeat('a', $1::int)) where record is null`, most-empty+1); by != "imports_record_size" {
		t.Errorf("changing a record to one of %d bytes should be refused by imports_record_size, got %q", most+1, by)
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

// The review check's own rules (lib/reviews/check): one row for a log, a yes only with its quote, and "passes"
// only as all three.
func TestAReviewCheckKeepsItsAnswersHonest(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	log := testdb.One[string](t, conn, `insert into logs (user_id, film_id, review) values ($1, $2, 'A note') returning id::text`, person, film)

	const checked = `insert into review_checks
		(log_id, prompt_version, model, text_hash, status, about_film, about_film_quote, reaction, reaction_quote, specific, specific_quote, not_watched, not_watched_quote, passes)
		values ($1, 'v1', 'a-model', repeat('a', 64), 'checked', $2, $3, $4, $5, $6, $7, false, null, $8)`
	refusals := []struct {
		why  string
		args []any
		by   string
	}{
		{"a yes with no quote", []any{log, true, nil, false, nil, false, nil, false}, "review_checks_yes_has_quote"},
		{"a no with a quote", []any{log, false, "A note", false, nil, false, nil, false}, "review_checks_yes_has_quote"},
		{"passing with two of three", []any{log, true, "A", true, "note", false, nil, true}, "review_checks_passes_is_all_three"},
		{"not passing with all three", []any{log, true, "A", true, "note", true, "A note", false}, "review_checks_passes_is_all_three"},
	}
	for _, refusal := range refusals {
		if by := refusedBy(t, conn, checked, refusal.args...); by != refusal.by {
			t.Errorf("%s should be refused by %s, got %q", refusal.why, refusal.by, by)
		}
	}
	testdb.MustExec(t, conn, checked, log, true, "A", true, "note", true, "A note", true)
	if by := refusedBy(t, conn, checked, log, true, "A", true, "note", true, "A note", true); by != "review_checks_pkey" {
		t.Errorf("a second row for one log should be refused by review_checks_pkey, got %q", by)
	}
	testdb.MustExec(t, conn, `delete from review_checks`)

	const base = `insert into review_checks (log_id, prompt_version, model, text_hash, status, not_checked_reason, about_film, passes) values ($1, 'v1', 'a-model', `
	for why, values := range map[string]string{
		"a checked row with no answers":             `repeat('a', 64), 'checked', null, null, null)`,
		"a checked row with a reason":               `repeat('a', 64), 'checked', 'timeout', null, null)`,
		"a row that was not checked with no reason": `repeat('a', 64), 'not-checked', null, null, null)`,
		"a row that was not checked with an answer": `repeat('a', 64), 'not-checked', 'timeout', false, null)`,
	} {
		if by := refusedBy(t, conn, base+values, log); by != "review_checks_answers_match_status" {
			t.Errorf("%s should be refused by review_checks_answers_match_status, got %q", why, by)
		}
	}
	if by := refusedBy(t, conn, base+`'not-a-hash', 'not-checked', 'timeout', null, null)`, log); by != "review_checks_text_hash_is_sha256" {
		t.Errorf("a hash that is not SHA-256 should be refused, got %q", by)
	}
	if by := refusedBy(t, conn, base+`repeat('a', 64), 'maybe', 'timeout', null, null)`, log); by != "review_checks_status_known" {
		t.Errorf("an unknown status should be refused, got %q", by)
	}
	testdb.MustExec(t, conn, base+`repeat('a', 64), 'not-checked', 'timeout', null, null)`, log)

	// The row goes with its log.
	testdb.MustExec(t, conn, `delete from logs where id = $1`, log)
	if left := testdb.One[int](t, conn, `select count(*) from review_checks`); left != 0 {
		t.Errorf("deleting a log should delete its check, %d left", left)
	}
}

func TestAnAppealIsOpenOrDecided(t *testing.T) {
	conn := migratedDatabase(t)
	person, film := addPerson(t, conn), addFilm(t, conn)
	log := testdb.One[string](t, conn, `insert into logs (user_id, film_id, review) values ($1, $2, 'A note') returning id::text`, person, film)

	const appeal = `insert into review_appeals (log_id, text_hash, status, decided_at) values ($1, `
	for why, refusal := range map[string][2]string{
		"an open appeal with a moment it was decided": {`repeat('a', 64), 'open', now())`, "review_appeals_decided_has_its_moment"},
		"a decided appeal with no moment":             {`repeat('a', 64), 'moved', null)`, "review_appeals_decided_has_its_moment"},
		"a status that is not one of the three":       {`repeat('a', 64), 'removed', now())`, "review_appeals_status_known"},
		"a hash that is not SHA-256":                  {`'not-a-hash', 'open', null)`, "review_appeals_text_hash_is_sha256"},
	} {
		if by := refusedBy(t, conn, appeal+refusal[0], log); by != refusal[1] {
			t.Errorf("%s should be refused by %s, got %q", why, refusal[1], by)
		}
	}
	testdb.MustExec(t, conn, appeal+`repeat('a', 64), 'kept', now())`, log)
	if by := refusedBy(t, conn, appeal+`repeat('b', 64), 'open', null)`, log); by != "review_appeals_pkey" {
		t.Errorf("a second appeal for one log should be refused by review_appeals_pkey, got %q", by)
	}

	const watched = `insert into review_watched (log_id, text_hash) values ($1, `
	if by := refusedBy(t, conn, watched+`'not-a-hash')`, log); by != "review_watched_text_hash_is_sha256" {
		t.Errorf("a hash that is not SHA-256 should be refused, got %q", by)
	}
	testdb.MustExec(t, conn, watched+`repeat('a', 64))`, log)
	if by := refusedBy(t, conn, watched+`repeat('a', 64))`, log); by != "review_watched_pkey" {
		t.Errorf("a second row for one log should be refused by review_watched_pkey, got %q", by)
	}

	// Both go with their log.
	testdb.MustExec(t, conn, `delete from logs where id = $1`, log)
	if left := testdb.One[int](t, conn, `select (select count(*) from review_appeals) + (select count(*) from review_watched)`); left != 0 {
		t.Errorf("deleting a log should delete its appeal and its \"I watched it\", %d left", left)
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

// A profile holds DOUBLE_BILLS_MAX double bills, and the database holds that limit and the rest of a bill's rules
// by itself: its copies of DOUBLE_BILLS_MAX and DOUBLE_BILL_LINE_MAX_CHARS in lib/config.ts.
func TestDoubleBillsFollowTheRules(t *testing.T) {
	conn := migratedDatabase(t)
	mara, theo := addPerson(t, conn), addPerson(t, conn)
	number := func(name string) int {
		n, err := strconv.Atoi(configNumber(t, name))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	most, longest := number("DOUBLE_BILLS_MAX"), number("DOUBLE_BILL_LINE_MAX_CHARS")
	const add = `insert into double_bills (user_id, id, first_film_id, second_film_id, line, position) values ($1, $2, $3, $4, $5, $6)`
	id := func() string { return testdb.One[string](t, conn, `select gen_random_uuid()::text`) }

	// Every place holds one bill: the first film with a film of its own.
	first := addFilm(t, conn)
	ids := make([]string, most)
	for place := range most {
		ids[place] = id()
		if by := refusedBy(t, conn, add, mara, ids[place], first, addFilm(t, conn), "Made up", place); by != "" {
			t.Errorf("double bill number %d of %d was refused by %s. %s", place+1, most, by, numbersDiffer)
		}
	}
	extra := addFilm(t, conn)
	if by := refusedBy(t, conn, add, mara, id(), first, extra, "Made up", most); by != "double_bills_position_in_row" {
		t.Errorf("double bill number %d should be refused by double_bills_position_in_row, got %q. %s", most+1, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, add, mara, id(), first, extra, "Made up", -1); by != "double_bills_position_in_row" {
		t.Errorf("a place before the first should be refused by double_bills_position_in_row, got %q", by)
	}
	if by := refusedBy(t, conn, add, mara, id(), first, extra, "Made up", 0); by != "double_bills_position_key" {
		t.Errorf("a second bill in the first place should be refused by double_bills_position_key, got %q", by)
	}

	// The whole order is turned around in one statement: places are checked when it ends, not row by row.
	testdb.MustExec(t, conn, `update double_bills set position = $2 - 1 - position where user_id = $1`, mara, most)
	order := testdb.List[string](t, conn, `select id::text from double_bills where user_id = $1 order by position`, mara)
	slices.Reverse(order)
	if !slices.Equal(order, ids) {
		t.Errorf("the double bills should be in the opposite order, got %v, want %v", order, ids)
	}

	// Another person, so every place is free. They may use an id the first person has: an id is one person's.
	a, b := addFilm(t, conn), addFilm(t, conn)
	if by := refusedBy(t, conn, add, theo, ids[0], a, b, "Made up", 0); by != "" {
		t.Errorf("a bill with another person's id was refused by %s", by)
	}
	if by := refusedBy(t, conn, add, theo, ids[0], a, extra, "Made up", 1); by != "double_bills_pkey" {
		t.Errorf("a person's own id a second time should be refused by double_bills_pkey, got %q", by)
	}
	refused := map[string]struct {
		values []any
		by     string
	}{
		"a film with itself":            {[]any{a, a, "Made up"}, "double_bills_two_films"},
		"the same two films again":      {[]any{a, b, "Made up"}, "double_bills_pair_key"},
		"the same two, the other first": {[]any{b, a, "Made up"}, "double_bills_pair_key"},
		"no line":                       {[]any{a, extra, ""}, "double_bills_line_has_words"},
		"a line of nothing but spaces":  {[]any{a, extra, javaScriptSpaces}, "double_bills_line_has_words"},
		"a line one character too long": {[]any{a, extra, strings.Repeat("a", longest+1)}, "double_bills_line_not_too_long"},
	}
	for name, one := range refused {
		values := append(append([]any{theo, id()}, one.values...), 1)
		if by := refusedBy(t, conn, add, values...); by != one.by {
			t.Errorf("%s: should be refused by %s, got %q. %s", name, one.by, by, numbersDiffer)
		}
	}
	for place, line := range []string{strings.Repeat("a", longest), strings.Repeat("🎬", longest)} {
		if by := refusedBy(t, conn, add, theo, id(), addFilm(t, conn), addFilm(t, conn), line, place+1); by != "" {
			t.Errorf("a line of %d characters was refused by %s. %s", longest, by, numbersDiffer)
		}
	}

	// A film on a bill cannot be deleted from under it, and a bill is nobody's.
	if by := refusedBy(t, conn, `delete from films where id = $1`, b); by != "double_bills_second_film_id_fkey" {
		t.Errorf("deleting a film on a bill should be refused by double_bills_second_film_id_fkey, got %q", by)
	}
	if by := refusedBy(t, conn, add, id(), id(), a, extra, "Made up", 5); by != "double_bills_user_id_fkey" {
		t.Errorf("a bill of nobody's should be refused by double_bills_user_id_fkey, got %q", by)
	}
}

// The database's own rules for an entry of a person's record, and its copies of RATING_MIN, RATING_MAX and
// RATING_STEP in lib/config.ts.
func TestTheRecordFollowsTheRules(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	limits := []any{configNumber(t, "RATING_MIN"), configNumber(t, "RATING_MAX"), configNumber(t, "RATING_STEP")}

	// Postgres does the sums, so no rating is changed by rounding on the way.
	allowed := testdb.List[string](t, conn,
		`select value::text from generate_series($1::text::numeric, $2::text::numeric, $3::text::numeric) value`, limits...)
	notRatings := testdb.List[string](t, conn, `
		with limits as (select $1::text::numeric as low, $2::text::numeric as high, $3::text::numeric as step)
		select unnest(array[low - step, low + step / 2, high + step, high - step / 2, 0, -low, 3.04, 'NaN', 'Infinity'])::text from limits`, limits...)

	const call = `insert into record_entries (user_id, film_id, mine) values ($1, $2, $3::text::numeric)`
	const settled = `insert into record_entries (user_id, film_id, mine, settled_rating, settled_at) values ($1, $2, 4, $3::text::numeric, now())`
	for _, rating := range allowed {
		if by := refusedBy(t, conn, call, person, addFilm(t, conn), rating); by != "" {
			t.Errorf("a call of %s was refused by %s. %s", rating, by, numbersDiffer)
		}
		if by := refusedBy(t, conn, settled, person, addFilm(t, conn), rating); by != "" {
			t.Errorf("a rating of %s was refused by %s. %s", rating, by, numbersDiffer)
		}
	}
	film := addFilm(t, conn)
	for _, rating := range notRatings {
		if by := refusedBy(t, conn, call, person, film, rating); by != "record_entries_mine_half_steps" {
			t.Errorf("a call of %s should be refused by record_entries_mine_half_steps, got %q. %s", rating, by, numbersDiffer)
		}
		if by := refusedBy(t, conn, settled, person, film, rating); by != "record_entries_settled_rating_half_steps" {
			t.Errorf("a rating of %s should be refused by record_entries_settled_rating_half_steps, got %q. %s", rating, by, numbersDiffer)
		}
	}

	// The site's guess is all three parts or none, in stars, and not held to half stars.
	const entry = `insert into record_entries (user_id, film_id, site_guess, site_usual, site_usual_from, mine, settled_rating, settled_at)
		values ($1, $2, $3::text::numeric, $4::text::numeric, $5, $6::text::numeric, $7::text::numeric, $8::timestamptz)`
	low, high := limits[0], limits[1]
	kept := map[string][]any{
		"a call with no guess":                 {nil, nil, nil, "4", nil, nil},
		"a call with the site's guess":         {"4.3", "4.1", "everyone", "4.5", nil, nil},
		"a call answered by a rating":          {"4.3", "4.1", "tmdb", "4.5", "4", "2026-03-09T21:30:00Z"},
		"a guess and a rating with no call":    {"4.3", "4.1", "everyone", nil, "4", "2026-03-09T21:30:00Z"},
		"a call answered, the site had none":   {nil, nil, nil, "4.5", "4", "2026-03-09T21:30:00Z"},
		"a guess at each end of what stars go": {low, high, "everyone", "4", nil, nil},
	}
	for name, values := range kept {
		if by := refusedBy(t, conn, entry, append([]any{person, addFilm(t, conn)}, values...)...); by != "" {
			t.Errorf("%s: refused by %s. %s", name, by, numbersDiffer)
		}
	}
	refused := map[string]struct {
		values []any
		by     string
	}{
		"a guess with no usual rating":       {[]any{"4.3", nil, nil, "4", nil, nil}, "record_entries_site_whole"},
		"a usual rating from nowhere":        {[]any{"4.3", "4.1", nil, "4", nil, nil}, "record_entries_site_whole"},
		"a usual rating from somewhere else": {[]any{"4.3", "4.1", "critics", "4", nil, nil}, "record_entries_site_usual_from_known"},
		"a guess above the most stars":       {[]any{"5.1", "4.1", "tmdb", "4", nil, nil}, "record_entries_site_in_stars"},
		"a usual rating under the fewest":    {[]any{"4.3", "0.4", "tmdb", "4", nil, nil}, "record_entries_site_in_stars"},
		"a rating with no moment":            {[]any{nil, nil, nil, "4", "4", nil}, "record_entries_settled_whole"},
		"a moment with no rating":            {[]any{nil, nil, nil, "4", nil, "2026-03-09T21:30:00Z"}, "record_entries_settled_whole"},
		"nothing at all":                     {[]any{nil, nil, nil, nil, nil, nil}, "record_entries_says_something"},
		"a guess nothing answered, no call":  {[]any{"4.3", "4.1", "tmdb", nil, nil, nil}, "record_entries_says_something"},
		"a rating with no guess and no call": {[]any{nil, nil, nil, nil, "4", "2026-03-09T21:30:00Z"}, "record_entries_says_something"},
	}
	for name, one := range refused {
		if by := refusedBy(t, conn, entry, append([]any{person, film}, one.values...)...); by != one.by {
			t.Errorf("%s: should be refused by %s, got %q. %s", name, one.by, by, numbersDiffer)
		}
	}

	// A film has one entry, an entry is somebody's, and its film cannot be deleted from under it.
	testdb.MustExec(t, conn, call, person, film, "4")
	if by := refusedBy(t, conn, call, person, film, "3"); by != "record_entries_pkey" {
		t.Errorf("a second entry on a film should be refused by record_entries_pkey, got %q", by)
	}
	nobody := testdb.One[string](t, conn, `select gen_random_uuid()::text`)
	if by := refusedBy(t, conn, call, nobody, film, "4"); by != "record_entries_user_id_fkey" {
		t.Errorf("a call by nobody should be refused by record_entries_user_id_fkey, got %q", by)
	}
	if by := refusedBy(t, conn, `delete from films where id = $1`, film); by != "record_entries_film_id_fkey" {
		t.Errorf("deleting a film with a call on it should be refused by record_entries_film_id_fkey, got %q", by)
	}
}

// The database's own rules for a message sent with "Report a problem", and its copies of FEEDBACK_MAX_CHARS and
// FEEDBACK_PAGE_MAX_CHARS in lib/config.ts.
func TestFeedbackIsWordsFromAPageOfTheSite(t *testing.T) {
	conn := migratedDatabase(t)
	person := addPerson(t, conn)
	most, err := strconv.Atoi(configNumber(t, "FEEDBACK_MAX_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	pageMost, err := strconv.Atoi(configNumber(t, "FEEDBACK_PAGE_MAX_CHARS"))
	if err != nil {
		t.Fatal(err)
	}
	const save = `insert into feedback (user_id, kind, message, page) values ($1, $2, $3, $4)`
	longestPage := "/" + strings.Repeat("a", pageMost-1)

	kept := map[string][]any{
		"no kind":                {nil, "The poster is missing.", "/films"},
		"something broken":       {"broken", "The poster is missing.", "/films/tmdb-1398?tab=thoughts"},
		"something to change":    {"change", "A darker page.\n\nAnd bigger posters.", "/"},
		"the longest message":    {nil, strings.Repeat("a", most), "/films"},
		"the longest, in emoji":  {nil, strings.Repeat("🎬", most), "/films"},
		"the longest page":       {nil, "a", longestPage},
		"markup, which is words": {nil, "<script>alert(1)</script>", "/films"},
	}
	for name, values := range kept {
		if by := refusedBy(t, conn, save, append([]any{person}, values...)...); by != "" {
			t.Errorf("%s: refused by %s. %s", name, by, numbersDiffer)
		}
	}

	refused := map[string]struct {
		values []any
		by     string
	}{
		"a kind that is not one of the two": {[]any{"praise", "a", "/films"}, "feedback_kind_known"},
		"no words":                          {[]any{nil, "", "/films"}, "feedback_message_has_words"},
		"nothing but spaces":                {[]any{nil, javaScriptSpaces, "/films"}, "feedback_message_trimmed"},
		"a space before":                    {[]any{nil, " a", "/films"}, "feedback_message_trimmed"},
		"a line break after":                {[]any{nil, "a\n", "/films"}, "feedback_message_trimmed"},
		"one character too many":            {[]any{nil, strings.Repeat("a", most+1), "/films"}, "feedback_message_not_too_long"},
		"a page that is not an address":     {[]any{nil, "a", "films"}, "feedback_page_is_an_address"},
		"a page on another site":            {[]any{nil, "a", "https://example.com/films"}, "feedback_page_is_an_address"},
		"no page":                           {[]any{nil, "a", ""}, "feedback_page_is_an_address"},
		"a page one character too long":     {[]any{nil, "a", longestPage + "a"}, "feedback_page_is_an_address"},
	}
	for name, one := range refused {
		if by := refusedBy(t, conn, save, append([]any{person}, one.values...)...); by != one.by {
			t.Errorf("%s: should be refused by %s, got %q. %s", name, one.by, by, numbersDiffer)
		}
	}

	// Nobody sends one without an account.
	if by := refusedBy(t, conn, `insert into feedback (user_id, message, page) values (gen_random_uuid(), 'a', '/films')`); by != "feedback_user_id_fkey" {
		t.Errorf("a message from nobody should be refused by feedback_user_id_fkey, got %q", by)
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
	// Each sent a message with "Report a problem".
	testdb.MustExec(t, conn, `insert into feedback (user_id, kind, message, page) values ($1, 'broken', 'The poster is missing', '/films'), ($2, null, 'A darker page', '/profile')`, person, other)
	// A count for a rate limit. It names nobody: the app stores a hash.
	testdb.MustExec(t, conn, `insert into rate_limits (name, key, count, expires_at) values ('logs-write', 'a-made-up-hash', 1, now() + interval '1 minute')`)

	// Each has a log from the log window and one from an import of their own.
	for _, one := range []string{person, other} {
		testdb.MustExec(t, conn, `insert into logs (user_id, film_id, watched_on, rating, review) values ($1, $2, '2026-01-01', 4, 'A note')`, one, film)
		testdb.MustExec(t, conn, `
			with added as (insert into imports (user_id, record) values ($1, '{"savedFilmIds": ["tmdb-1"]}') returning id)
			insert into logs (user_id, film_id, import_id) select $1, $2, id from added`, one, film)
	}
	// Each has one review that the review check read.
	testdb.MustExec(t, conn, `
		insert into review_checks (log_id, prompt_version, model, text_hash, status, about_film, about_film_quote, reaction, specific, not_watched, passes)
		select id, 'v1', 'a-model', repeat('a', 64), 'checked', true, 'A note', false, false, false, false from logs where review <> ''`)
	// Each appealed it, and said they watched the film.
	testdb.MustExec(t, conn, `insert into review_appeals (log_id, text_hash) select id, repeat('a', 64) from logs where review <> ''`)
	testdb.MustExec(t, conn, `insert into review_watched (log_id, text_hash) select id, repeat('a', 64) from logs where review <> ''`)
	// Each has the film under Want to watch, as a favourite, and in a list of their own.
	for _, one := range []string{person, other} {
		testdb.MustExec(t, conn, `insert into saved_films (user_id, film_id) values ($1, $2)`, one, film)
		testdb.MustExec(t, conn, `insert into favourites (user_id, film_id, position) values ($1, $2, 0)`, one, film)
		testdb.MustExec(t, conn, `
			with made as (insert into lists (user_id, name) values ($1, 'Made up') returning id)
			insert into list_films (list_id, film_id, position) select id, $2, 0 from made`, one, film)
	}
	// Each has a profile picture.
	testdb.MustExec(t, conn, `insert into profile_pictures (person_id, image, version) values ($1, '\x52494646', '0123456789abcdef'), ($2, '\x52494646', 'fedcba9876543210')`, person, other)
	// Each has a double bill of the two films, and a call on the first.
	second := addFilm(t, conn)
	for _, one := range []string{person, other} {
		testdb.MustExec(t, conn, `insert into double_bills (user_id, id, first_film_id, second_film_id, line, position) values ($1, gen_random_uuid(), $2, $3, 'Made up', 0)`, one, film, second)
		testdb.MustExec(t, conn, `insert into record_entries (user_id, film_id, mine) values ($1, $2, 4)`, one, film)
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
		"profiles": 1, "logs": 2, "review_checks": 1, "review_appeals": 1, "review_watched": 1, "imports": 1,
		"saved_films": 1, "lists": 1, "list_films": 1, "favourites": 1, "double_bills": 1, "record_entries": 1,
		"follows": 0, "blocks": 0,
		"reports": 1, "feedback": 1, "invites": 2, "films": 2,
		"rate_limits": 1,
	}
	for table, want := range rowsLeft {
		if got := testdb.One[int](t, conn, `select count(*) from `+table); got != want {
			t.Errorf("%s has %d rows left, want %d", table, got, want)
		}
	}
	// The deleted person's logs point at their imports, and both go in the one statement.
	for _, table := range []string{"logs", "imports", "saved_films", "lists", "favourites", "double_bills", "record_entries", "feedback"} {
		if left := testdb.List[string](t, conn, `select distinct user_id::text from `+table); !slices.Equal(left, []string{other}) {
			t.Errorf("%s should hold only the other person's rows, got rows of %v", table, left)
		}
	}
	// A list's films go with the list.
	if !testdb.One[bool](t, conn, `select bool_and(user_id = $1) from list_films join lists on lists.id = list_id`, other) {
		t.Error("list_films should hold only the films of the other person's list")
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
		"saved_films", "lists", "list_films", "favourites", "double_bills", "record_entries",
		"follows", "blocks", "reports", "imports", "rate_limits", "review_checks", "review_appeals", "review_watched", "feedback", "goose_db_version",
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

// A person has at most one profile picture, no larger than PROFILE_PICTURE_KEPT_MAX_BYTES in lib/config.ts, and it
// goes when their account does.
func TestAProfilePictureIsSmallAndGoesWithTheAccount(t *testing.T) {
	conn := migratedDatabase(t)
	person, other := addPerson(t, conn), addPerson(t, conn)
	most, err := strconv.Atoi(configNumber(t, "PROFILE_PICTURE_KEPT_MAX_BYTES"))
	if err != nil {
		t.Fatal(err)
	}
	const save = `insert into profile_pictures (person_id, image, version) values ($1, decode(repeat('ab', $2::int), 'hex'), $3)`

	if by := refusedBy(t, conn, save, person, most, "0123456789abcdef"); by != "" {
		t.Errorf("a picture of %d bytes was refused by %s. %s", most, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, save, other, most+1, "0123456789abcdef"); by != "profile_pictures_image_size" {
		t.Errorf("a picture of %d bytes should be refused by profile_pictures_image_size, got %q. %s", most+1, by, numbersDiffer)
	}
	if by := refusedBy(t, conn, save, other, 0, "0123456789abcdef"); by != "profile_pictures_image_size" {
		t.Errorf("a picture of no bytes should be refused by profile_pictures_image_size, got %q", by)
	}
	for _, version := range []string{"", "0123456789ABCDEF", "0123456789abcde", "../0123456789abc"} {
		if by := refusedBy(t, conn, save, other, 8, version); by != "profile_pictures_version_shape" {
			t.Errorf("a version of %q should be refused by profile_pictures_version_shape, got %q", version, by)
		}
	}
	// One each: a second is refused, so a save replaces the row.
	if by := refusedBy(t, conn, save, person, 8, "0123456789abcdef"); by != "profile_pictures_pkey" {
		t.Errorf("a second picture for one person should be refused by profile_pictures_pkey, got %q", by)
	}

	testdb.MustExec(t, conn, `delete from auth.users where id = $1`, person)
	if left := testdb.One[int](t, conn, `select count(*)::int from profile_pictures`); left != 0 {
		t.Errorf("deleting an account left %d of its pictures", left)
	}
}
