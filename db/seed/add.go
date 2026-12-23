package main

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

// Every insert here ends in "on conflict ... do nothing", and nothing updates or deletes.
// halation-dev is shared, so a row that is already there may be a real person's, or one a teammate changed on purpose.

// result counts the rows that were added.
type result struct {
	films, people, ratings, reviews int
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
		ratings, reviews, err := addReview(ctx, tx, r, author, filmUUIDs[r.FilmID])
		if err != nil {
			return result{}, fmt.Errorf("the review of %s by %s: %w", r.FilmID, r.Author, err)
		}
		done.ratings += ratings
		done.reviews += reviews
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

// addReview adds a published review and the rating that belongs to it.
func addReview(ctx context.Context, tx pgx.Tx, r review, author, film string) (ratings, reviews int, err error) {
	ratings, err = insert(ctx, tx, `
		insert into ratings (user_id, film_id, value, source)
		values ($1, $2, $3, 'site')
		on conflict (user_id, film_id) do nothing`,
		author, film, r.Rating)
	if err != nil {
		return 0, 0, err
	}
	reviews, err = insert(ctx, tx, `
		insert into reviews (user_id, film_id, body, status, spoilers, published_at)
		values ($1, $2, $3, 'published', $4, now())
		on conflict (user_id, film_id) do nothing`,
		author, film, r.Text, r.Spoilers)
	return ratings, reviews, err
}
