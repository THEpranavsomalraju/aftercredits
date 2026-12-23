-- Three things a person keeps move from one browser to their account (#229): Want to watch, their own lists, and favourites.
-- Follows are the fourth. Their table, follows, is in 00001 with its rule against following yourself and both of its
-- indexes, and it needs nothing more, so it is not touched here.
--
-- Nothing is dropped or reshaped, so there is nothing to stop for: these tables are new and start empty.
--
-- The numbers in the checks are copies of the ones in lib/config.ts. The tests in db/ compare the two.

-- +goose Up

-- Want to watch. One row is one film a person saved to watch later. Nobody but that person ever reads it.
-- There is no index on film_id on purpose: nothing asks who saved a film.
create table saved_films (
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  -- When they saved it. A film brought from a file or from a browser keeps the moment it says.
  saved_at timestamptz not null default now(),
  -- A film is saved once. Saving it again changes nothing.
  primary key (user_id, film_id)
);

-- A person's own lists of films.
create table lists (
  -- The browser chooses the id, so sending the same list twice makes it once. It is also the list's address.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  -- On one line and trimmed. The app tidies it (tidyName in lib/lists/model.ts).
  name text not null,
  -- '' when they wrote none.
  description text not null default '',
  -- True when the order is a ranking, so the films are numbered.
  ranked boolean not null default false,
  -- "Only you can see this", as on a log. It covers the list, its films and their notes.
  -- True until the person says otherwise, so a list is never shown to anyone by default.
  only_me boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- The list is everything JavaScript's trim() removes, as in logs_review_trimmed.
  constraint lists_name_has_words check (
    btrim(
      name,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    ) <> ''
  ),
  -- LIST_NAME_MAX_CHARS and LIST_DESCRIPTION_MAX_CHARS. char_length() counts an emoji as one character.
  -- JavaScript's .length counts it as two or more, so the app's own limit is always the stricter one.
  constraint lists_name_not_too_long check (char_length(name) <= 80),
  constraint lists_description_not_too_long check (char_length(description) <= 500)
);

-- A person's own lists.
create index lists_user_id_idx on lists (user_id);

-- The films in a list, in the order the person put them.
create table list_films (
  list_id uuid not null references lists (id) on delete cascade,
  film_id uuid not null references films (id),
  -- The place in the list, counting from 0. The app keeps them without gaps.
  position integer not null
    constraint list_films_position_not_negative
    check (position >= 0),
  -- Why the film is here. '' when they wrote nothing. LIST_NOTE_MAX_CHARS.
  note text not null default ''
    constraint list_films_note_not_too_long
    check (char_length(note) <= 280),
  added_at timestamptz not null default now(),
  -- A film is in a list once.
  primary key (list_id, film_id),
  -- Two films never share a place. "Deferrable" makes Postgres check this when a statement ends and not row by
  -- row, so one update can move every film of a list to its new place.
  constraint list_films_position_key unique (list_id, position) deferrable initially immediate
);

-- Favourites: the films at the top of a profile, in the person's own order. Part of the profile, so other people read them.
create table favourites (
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  -- The place in the row, counting from 0. FAVOURITES_MAX places and no more: with one film to a place,
  -- the database itself holds the limit, also when two requests arrive at the same moment.
  position integer not null
    constraint favourites_position_in_row
    check (position >= 0 and position < 12),
  created_at timestamptz not null default now(),
  -- A film is a favourite once.
  primary key (user_id, film_id),
  -- As list_films_position_key: checked when a statement ends, so one update can put the row in a new order.
  constraint favourites_position_key unique (user_id, position) deferrable initially immediate
);

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table saved_films enable row level security;
alter table lists enable row level security;
alter table list_films enable row level security;
alter table favourites enable row level security;

-- +goose Down

-- Only the tests run this part. It deletes every saved film, list and favourite.
drop table favourites;
drop table list_films;
drop table lists;
drop table saved_films;
