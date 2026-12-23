package main

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Every insert here adds a row only when it is not there yet, and nothing updates or deletes.
// halation-dev is shared, so a row that is already there may be a real person's, or one a teammate changed on purpose.

// result counts the rows that were added.
type result struct {
	films, people, logs int
	// The made-up people whose username a real person has.
	leftOut []string
}

func addDemo(ctx context.Context, tx pgx.Tx, data demo) (result, error) {
	var done result

	// The reviews name their film and author the way the demo does. These find the ids in the database.
	filmUUIDs := map[string]string{}
	for _, f := range data.Films {
		added, err := addFilm(ctx, tx, f)
		if err != nil {
			return result{}, fmt.Errorf("the film %s: %w", f.Title, err)
		}
		filmUUIDs[f.ID] = f.UUID
		done.films += added
	}

	personUUIDs := map[string]string{}
	for _, p := range data.People {
		taken, err := usernameTaken(ctx, tx, p)
		if err != nil {
			return result{}, err
		}
		if taken {
			done.leftOut = append(done.leftOut, p.Name)
			continue
		}
		added, err := addPerson(ctx, tx, p)
		if err != nil {
			return result{}, fmt.Errorf("the person %s: %w", p.Name, err)
		}
		personUUIDs[p.Name] = p.UUID
		done.people += added
	}

	for _, r := range data.Reviews {
		author, isHere := personUUIDs[r.Author]
		if !isHere {
			continue
		}
		added, err := addLog(ctx, tx, r, author, filmUUIDs[r.FilmID])
		if err != nil {
			return result{}, fmt.Errorf("the review of %s by %s: %w", r.FilmID, r.Author, err)
		}
		done.logs += added
	}
	return done, nil
}

// insert runs one insert and gives the number of rows it added: 0 when the row was already there.
func insert(ctx context.Context, tx pgx.Tx, sql string, args ...any) (int, error) {
	tag, err := tx.Exec(ctx, sql, args...)
	return int(tag.RowsAffected()), err
}

// addFilm adds a film with its director and genre. The demo's scores are left out: they come from ratings nobody gave.
func addFilm(ctx context.Context, tx pgx.Tx, f film) (int, error) {
	added, err := insert(ctx, tx, `
		insert into films (id, title, year, runtime, synopsis, accent_hex)
		values ($1, $2, $3, $4, $5, $6)
		on conflict (id) do nothing`,
		f.UUID, f.Title, f.Year, f.Runtime, f.Synopsis, f.Accent)
	// A film that was already there keeps the director and genres it has.
	if err != nil || added == 0 {
		return 0, err
	}
	if _, err := insert(ctx, tx, `
		insert into people_credits (film_id, role, position, name)
		values ($1, 'director', 0, $2)`,
		f.UUID, f.Director); err != nil {
		return 0, err
	}
	if _, err := insert(ctx, tx, `
		insert into film_genres (film_id, position, genre)
		values ($1, 0, $2)`,
		f.UUID, f.Genre); err != nil {
		return 0, err
	}
	return added, nil
}

// usernameTaken says whether someone other than this made-up person has the username.
func usernameTaken(ctx context.Context, tx pgx.Tx, p person) (bool, error) {
	var taken bool
	err := tx.QueryRow(ctx, `
		select exists (select 1 from profiles where lower(username) = lower($1) and id <> $2)`,
		p.Name, p.UUID).Scan(&taken)
	return taken, err
}

// addPerson adds a made-up person: a Supabase account, because every profile needs one, and the profile.
//
// Nobody can sign in to the account. It has no password and no Google identity, and sign-in emails cannot reach it,
// because no address that ends in .invalid can exist. The address counts as confirmed on purpose:
// signing up again with an unconfirmed one would hand over the account if email confirmation were ever turned off.
//
// The four empty texts, the two dates, aud and role have to be there. Supabase allows them to be null, but then
// its sign-in service fails with "converting NULL to string is unsupported". It only looks at rows with this instance_id.
func addPerson(ctx context.Context, tx pgx.Tx, p person) (int, error) {
	if _, err := insert(ctx, tx, `
		insert into auth.users (
			id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
			confirmation_token, recovery_token, email_change_token_new, email_change
		)
		values (
			$1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, now(), now(), now(),
			'', '', '', ''
		)
		on conflict (id) do nothing`,
		p.UUID, p.Name+"@demo.invalid"); err != nil {
		return 0, err
	}
	return insert(ctx, tx, `
		insert into profiles (id, username, display_name)
		values ($1, $2, $2)
		on conflict (id) do nothing`,
		p.UUID, p.Name)
}

// addLog adds a log with a rating and a review that everyone can read, on the day the demo says it was watched.
// The demo gives a person one review of a film, so a log of that film by that person means this one is already
// there, or that a teammate put another in its place.
func addLog(ctx context.Context, tx pgx.Tx, r review, author, film string) (int, error) {
	return insert(ctx, tx, `
		insert into logs (user_id, film_id, watched_on, rating, review, spoilers, how_watched, cut, version_note, place, rewatch)
		select $1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11
		where not exists (select 1 from logs where user_id = $1 and film_id = $2)`,
		author, film, r.WatchedOn, r.Rating, r.Text, r.Spoilers, r.HowWatched, r.Cut, r.VersionNote, r.Where, r.Rewatch)
}
