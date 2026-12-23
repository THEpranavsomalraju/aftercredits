package main

import (
	"database/sql"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/THEpranavsomalraju/halation/db/testdb"
	"github.com/jackc/pgx/v5"
	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
)

func TestMain(m *testing.M) {
	testdb.Main(m)
}

// The columns of Supabase's own accounts table that matter to the seed, with the same defaults,
// from the migrations in github.com/supabase/auth. The shared stand-in has only the id.
const realAccounts = `
	alter table auth.users
		add instance_id uuid,
		add aud varchar(255),
		add role varchar(255),
		add email varchar(255),
		add encrypted_password varchar(255),
		add email_confirmed_at timestamptz,
		add confirmation_token varchar(255),
		add recovery_token varchar(255),
		add email_change_token_new varchar(255),
		add email_change varchar(255),
		add email_change_token_current varchar(255) default '',
		add phone text unique,
		add phone_change text default '',
		add phone_change_token varchar(255) default '',
		add reauthentication_token varchar(255) default '',
		add created_at timestamptz,
		add updated_at timestamptz,
		add is_sso_user boolean not null default false;
	create unique index users_email_partial_key on auth.users (email) where not is_sso_user;
	create table auth.identities (user_id uuid not null references auth.users (id) on delete cascade);`

// migratedDatabase makes a new database with the real migrations in it, and gives its address and a connection.
func migratedDatabase(t *testing.T) (string, *pgx.Conn) {
	t.Helper()
	url := testdb.Empty(t)
	db, err := sql.Open("pgx", url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	provider, err := goose.NewProvider(goose.DialectPostgres, db, os.DirFS("../migrations"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := provider.Up(t.Context()); err != nil {
		t.Fatal(err)
	}
	conn := testdb.Connect(t, url)
	testdb.MustExec(t, conn, realAccounts)
	return url, conn
}

// mustSeed runs the program and gives what it printed.
func mustSeed(t *testing.T, url string) string {
	t.Helper()
	var out strings.Builder
	if err := seed(t.Context(), url, &out); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

func mustReadDemo(t *testing.T) demo {
	t.Helper()
	data, err := readDemo()
	if err != nil {
		t.Fatal(err)
	}
	return data
}

// everything gives every row the seed could touch, as text, by table.
func everything(t *testing.T, conn *pgx.Conn) map[string][]string {
	t.Helper()
	rows := map[string][]string{}
	for _, table := range []string{
		"auth.users", "auth.identities", "profiles", "films", "people_credits", "film_genres", "logs", "imports",
	} {
		rows[table] = testdb.List[string](t, conn, `select r::text from `+table+` r order by 1`)
	}
	return rows
}

func sameRows(a, b map[string][]string) bool {
	return maps.EqualFunc(a, b, slices.Equal)
}

// addRealPerson adds someone who really signed up.
func addRealPerson(t *testing.T, conn *pgx.Conn, username string) string {
	t.Helper()
	id := testdb.One[string](t, conn, `
		insert into auth.users (id, email) values (gen_random_uuid(), $1 || '@example.com') returning id::text`, username)
	testdb.MustExec(t, conn, `insert into profiles (id, username, display_name) values ($1, $2, 'A real person')`, id, username)
	return id
}

func TestEverythingArrives(t *testing.T) {
	url, conn := migratedDatabase(t)
	data := mustReadDemo(t)

	out := mustSeed(t, url)
	if !strings.Contains(out, "Added: 12 films, 6 people, 18 logs.") {
		t.Errorf("it should say what it added, got:\n%s", out)
	}

	// Each film with its own director and genre.
	var films []string
	for _, f := range data.Films {
		films = append(films, f.Title+" / "+f.Director+" / "+f.Genre+" / "+f.Accent)
	}
	slices.Sort(films)
	gotFilms := testdb.List[string](t, conn, `
		select concat_ws(' / ', title, name, genre, accent_hex)
		from films
		join people_credits on people_credits.film_id = films.id and role = 'director'
		join film_genres on film_genres.film_id = films.id
		where tmdb_id is null`)
	slices.Sort(gotFilms)
	if !slices.Equal(gotFilms, films) {
		t.Errorf("got the films\n%s\nwant\n%s", strings.Join(gotFilms, "\n"), strings.Join(films, "\n"))
	}

	// Each review on the right film, by the right person, with the right rating, as a log that everyone can read.
	titles := map[string]string{}
	for _, f := range data.Films {
		titles[f.ID] = f.Title
	}
	for _, r := range data.Reviews {
		if !testdb.One[bool](t, conn, `
			select exists (
				select 1 from logs
				join films on films.id = logs.film_id
				join profiles on profiles.id = logs.user_id
				where title = $1 and username = $2 and rating = $3 and review = $4 and spoilers = $5
					and watched_on = $6::date and rewatch = $7
					and how_watched is not distinct from $8 and cut is not distinct from $9
					and version_note is not distinct from $10 and place is not distinct from $11
					and not only_me and not review_private and review_removed_at is null and import_id is null
					and watched_with is null and not did_not_finish and tags = '{}'
			)`, titles[r.FilmID], r.Author, r.Rating, r.Text, r.Spoilers,
			r.WatchedOn, r.Rewatch, r.HowWatched, r.Cut, r.VersionNote, r.Where) {
			t.Errorf("the review of %s by %s is missing or wrong", titles[r.FilmID], r.Author)
		}
	}
}

func TestSeedingTwice(t *testing.T) {
	url, conn := migratedDatabase(t)

	mustSeed(t, url)
	before := everything(t, conn)
	out := mustSeed(t, url)

	if !strings.Contains(out, "Nothing to add") {
		t.Errorf("the second run should say there was nothing to add, got:\n%s", out)
	}
	if !sameRows(everything(t, conn), before) {
		t.Error("the second run should leave every row as it was")
	}
}

func TestOtherPeoplesRowsStay(t *testing.T) {
	url, conn := migratedDatabase(t)
	mustSeed(t, url)

	// Someone real logs a made-up film twice, once from a file, and a teammate changes a few of the seed's own rows.
	person := addRealPerson(t, conn, "maya")
	film := mustReadDemo(t).Films[0].UUID
	testdb.MustExec(t, conn, `insert into logs (user_id, film_id, rating, review, review_private) values ($1, $2, 1, 'Only for me', true)`, person, film)
	testdb.MustExec(t, conn, `
		with added as (insert into imports (user_id) values ($1) returning id)
		insert into logs (user_id, film_id, import_id) select $1, $2, id from added`, person, film)
	testdb.MustExec(t, conn, `update films set title = 'Renamed' where id = $1`, film)
	testdb.MustExec(t, conn, `update logs set review_removed_at = now() where film_id = $1 and user_id <> $2`, film, person)
	// A teammate logs the film again as one of the made-up people. The seed adds no third log for them.
	testdb.MustExec(t, conn, `
		insert into logs (user_id, film_id, rating)
		select user_id, film_id, 2 from logs where film_id = $1 and user_id <> $2 limit 1`, film, person)
	before := everything(t, conn)

	mustSeed(t, url)

	if !sameRows(everything(t, conn), before) {
		t.Error("the seed should not change or delete a row that was already there")
	}
}

func TestUsernameOfARealPerson(t *testing.T) {
	url, conn := migratedDatabase(t)
	person := addRealPerson(t, conn, "marlowe")
	profile := testdb.One[string](t, conn, `select p::text from profiles p`)

	for _, want := range []string{"Added: 12 films, 5 people, 15 logs.", "Nothing to add"} {
		out := mustSeed(t, url)
		if !strings.Contains(out, "Left out: marlowe") || !strings.Contains(out, want) {
			t.Errorf("it should say that marlowe was left out, and %q, got:\n%s", want, out)
		}
	}

	if after := testdb.One[string](t, conn, `select p::text from profiles p where id = $1`, person); after != profile {
		t.Errorf("the real profile changed from %s to %s", profile, after)
	}
	if n := testdb.One[int](t, conn, `select count(*) from logs where user_id = $1`, person); n != 0 {
		t.Errorf("the real person got %d made-up logs", n)
	}
	if n := testdb.One[int](t, conn, `select count(*) from auth.users`); n != 6 {
		t.Errorf("there should be 1 real account and 5 made-up ones, got %d", n)
	}
}

func TestAllOrNothing(t *testing.T) {
	url, conn := migratedDatabase(t)
	data := mustReadDemo(t)
	last := data.Reviews[len(data.Reviews)-1]
	testdb.MustExec(t, conn, `alter table logs add check (review not like '`+last.Text[:20]+`%')`)
	before := everything(t, conn)

	var out strings.Builder
	if err := seed(t.Context(), url, &out); err == nil {
		t.Fatal("the last review should be refused")
	}
	if !sameRows(everything(t, conn), before) {
		t.Error("when one row fails, nothing should be added")
	}
	if strings.Contains(out.String(), "Added") {
		t.Errorf("it should not say it added anything, got:\n%s", &out)
	}
}

func TestNobodyCanSignInAsAMadeUpPerson(t *testing.T) {
	url, conn := migratedDatabase(t)
	mustSeed(t, url)

	safe := testdb.One[int](t, conn, `
		select count(*) from auth.users
		where encrypted_password is null and phone is null
			and email like '%.invalid' and email_confirmed_at is not null`)
	if safe != 6 {
		t.Errorf("only %d of 6 accounts have no password, no phone, and a confirmed address that cannot exist", safe)
	}
	if n := testdb.One[int](t, conn, `select count(*) from auth.identities`); n != 0 {
		t.Errorf("there should be no way to sign in, got %d", n)
	}
	// Supabase's sign-in service fails on a row where one of these is null.
	readable := testdb.One[int](t, conn, `
		select count(*) from auth.users
		where num_nulls(
			instance_id, aud, role, created_at, updated_at, confirmation_token, recovery_token, email_change,
			email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token
		) = 0`)
	if readable != 6 {
		t.Errorf("Supabase can read only %d of 6 accounts", readable)
	}
}

func TestMissingTables(t *testing.T) {
	var out strings.Builder
	err := seed(t.Context(), testdb.Empty(t), &out)
	if err == nil || !strings.Contains(err.Error(), "npm run db:migrate") {
		t.Errorf("the error should say to run the migrations, got: %v", err)
	}
}

func TestMissingAddress(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	var out strings.Builder
	err := run(t.Context(), "no-such-file", &out)
	if err == nil || !strings.Contains(err.Error(), "DATABASE_URL is missing") {
		t.Errorf("the error should say DATABASE_URL is missing, got: %v", err)
	}
}

func TestThePasswordIsNeverShown(t *testing.T) {
	const password = "hunter2secret"
	url, conn := migratedDatabase(t)
	testdb.MustExec(t, conn, `create role seeder superuser login password '`+password+`'`)

	works := strings.Replace(url, "postgres:postgres@", "seeder:"+password+"@", 1)
	if out := mustSeed(t, works); !strings.Contains(out, "as seeder") || strings.Contains(out, password) {
		t.Errorf("it should name the user and not the password, got:\n%s", out)
	}

	for name, url := range map[string]string{
		"nothing listens there": "postgres://someone:" + password + "@127.0.0.1:1/postgres",
		"no such database":      strings.Replace(works, "/test_", "/no_such_", 1),
		"refused":               "postgres://someone:" + password + "@example.com/postgres",
		"a # in the password":   "postgres://someone:#" + password + "@127.0.0.1:1/postgres",
		"a % in the password":   "postgres://someone:%" + password + "@127.0.0.1:1/postgres",
		"a / in the password":   "postgres://someone:1/" + password + "@127.0.0.1:1/postgres",
		"a ? in the password":   "postgres://someone:1?" + password + "@127.0.0.1:1/postgres",
		"an @ in the password":  "postgres://someone:1@" + password + "@127.0.0.1:1/postgres",
		"not an address":        password,
	} {
		var out strings.Builder
		err := seed(t.Context(), url, &out)
		if err == nil {
			t.Errorf("%s: this should fail", name)
			continue
		}
		if strings.Contains(out.String()+err.Error(), password) {
			t.Errorf("%s: the password was shown", name)
		}
	}
}
