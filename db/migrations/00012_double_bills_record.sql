-- The last two things a person keeps move from one browser to their account (#229): double bills, and the record
-- of their calls. Favourites already have their table, in 00006, and need nothing more, so it is not touched here.
--
-- Nothing is dropped or reshaped, so there is nothing to stop for: these tables are new and start empty.
--
-- The numbers in the checks are copies of the ones in lib/config.ts. The tests in db/ compare the two.

-- +goose Up

-- Double bills: two films a person programmes together, with one line on why, in the person's own order.
-- Part of the profile, as favourites are.
create table double_bills (
  user_id uuid not null references profiles (id) on delete cascade,
  -- The browser chooses the id, so sending the same bill twice makes it once. It is only ever looked up among
  -- its owner's bills, which is why the owner is part of the key: nobody can take, or learn of, another person's id.
  id uuid not null,
  -- The film that plays first, and the film that plays second.
  first_film_id uuid not null references films (id),
  second_film_id uuid not null references films (id),
  -- Why the two belong together, in the person's words, on one line. The app tidies it (tidyLine in lib/double-bills/model.ts).
  line text not null,
  -- The place on the profile, counting from 0. DOUBLE_BILLS_MAX places and no more: with one bill to a place,
  -- the database itself holds the limit, also when two requests arrive at the same moment.
  position integer not null
    constraint double_bills_position_in_row
    check (position >= 0 and position < 12),
  -- When it was programmed. A bill brought from a browser keeps the moment it says.
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  -- A film cannot play with itself.
  constraint double_bills_two_films check (first_film_id <> second_film_id),
  -- A bill always says why. The list is everything JavaScript's trim() removes, as in logs_review_trimmed.
  constraint double_bills_line_has_words check (
    btrim(
      line,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    ) <> ''
  ),
  -- DOUBLE_BILL_LINE_MAX_CHARS. char_length() counts an emoji as one character.
  -- JavaScript's .length counts it as two or more, so the app's own limit is always the stricter one.
  constraint double_bills_line_not_too_long check (char_length(line) <= 140),
  -- As favourites_position_key: checked when a statement ends, so one update can put the bills in a new order.
  constraint double_bills_position_key unique (user_id, position) deferrable initially immediate
);

-- The same two films are kept once, whichever plays first.
create unique index double_bills_pair_key
  on double_bills (user_id, least(first_film_id, second_film_id), greatest(first_film_id, second_film_id));

-- The record: what a person called a film before watching it, and what the site guessed, kept beside the rating
-- they then gave. One row is one film. Nobody but that person ever reads it.
-- There is no index on film_id on purpose: nothing asks who called a film.
create table record_entries (
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  -- The site's guess as it stood when it was kept, in stars to one decimal, the film's usual rating that day, and
  -- whose number that was. All three or none: none when the site had no guess. Written once and never changed.
  site_guess numeric,
  site_usual numeric,
  site_usual_from text
    constraint record_entries_site_usual_from_known
    check (site_usual_from in ('everyone', 'tmdb')),
  -- The person's own call: the rating they expect to give. Empty when they made none.
  mine numeric
    constraint record_entries_mine_half_steps
    check (mine between 0.5 and 5 and mod(mine, 0.5) = 0),
  -- When the guess was kept or the call first made. Changing a call does not change it.
  made_at timestamptz not null default now(),
  -- The rating that answered it, and when. Both or neither: neither until the film has a rating.
  settled_rating numeric
    constraint record_entries_settled_rating_half_steps
    check (settled_rating between 0.5 and 5 and mod(settled_rating, 0.5) = 0),
  settled_at timestamptz,
  -- A film has one entry.
  primary key (user_id, film_id),
  -- RATING_MIN and RATING_MAX, as in logs_rating_half_steps. A guess is not held to half stars.
  constraint record_entries_site_in_stars check (site_guess between 0.5 and 5 and site_usual between 0.5 and 5),
  constraint record_entries_site_whole check (num_nulls(site_guess, site_usual, site_usual_from) in (0, 3)),
  constraint record_entries_settled_whole check (num_nulls(settled_rating, settled_at) in (0, 2)),
  -- An entry is a call, or a guess with the rating that answered it. Anything else says nothing.
  constraint record_entries_says_something check (mine is not null or (site_guess is not null and settled_rating is not null))
);

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table double_bills enable row level security;
alter table record_entries enable row level security;

-- +goose Down

-- Only the tests run this part. It deletes every double bill and every entry of every record.
drop table record_entries;
drop table double_bills;
