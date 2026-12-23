-- The first version of the database: every table the beta needs.
--
-- Never edit this file once it is merged. To change a table, add a new numbered file next to it.
--
-- The numbers in the checks below are copies of the ones in lib/config.ts, because SQL cannot read that file.
-- The tests in db/ compare the two, so changing only one side fails.

-- +goose Up

-- One row per person who signed in. Supabase keeps the account itself (email, sign-in) in auth.users.
-- Deleting the account deletes this row, and everything below that belongs to the person.
create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  -- Both are empty until the person fills in the welcome step.
  username text,
  display_name text,
  about text,
  avatar_url text,
  created_at timestamptz not null default now()
);

-- "Mara" and "mara" are the same username.
create unique index profiles_username_key on profiles (lower(username));

create table invites (
  code text primary key,
  created_by uuid references profiles (id) on delete set null,
  used_by uuid references profiles (id) on delete set null,
  -- This says whether the code is used, not used_by: used_by goes empty when that person deletes their account.
  used_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint invites_used_by_needs_used_at check (used_by is null or used_at is not null)
);

create index invites_created_by_idx on invites (created_by);
create index invites_used_by_idx on invites (used_by);

-- Films saved from TMDB, so a page view never has to ask TMDB. A column is empty when TMDB has nothing for it.
create table films (
  id uuid primary key default gen_random_uuid(),
  -- Empty for the made-up films used as seed data.
  tmdb_id integer constraint films_tmdb_id_key unique,
  title text not null,
  -- The title in its own language. Empty when it is the same as the title.
  original_title text,
  year integer,
  release_date date,
  -- In minutes.
  runtime integer,
  synopsis text,
  -- An English name: "French".
  language text,
  -- English names, in TMDB's order.
  countries text[] not null default '{}',
  poster_path text,
  backdrop_path text,
  accent_hex text,
  -- Facts only some films have: aspect ratio, colour, premiere, awards and registry year.
  -- The shape is FilmDetails in lib/films/types.ts.
  facts jsonb not null default '{}',
  -- When the details were last saved from TMDB.
  updated_at timestamptz not null default now()
);

-- Who made a film and who is in it.
create table people_credits (
  film_id uuid not null references films (id) on delete cascade,
  -- The crew roles are CREW_ROLES in lib/films/crew.ts.
  role text not null
    constraint people_credits_role_known
    check (role in ('director', 'cinematography', 'editing', 'music', 'writing', 'cast')),
  -- The billing order within the role. The lowest comes first.
  position integer not null,
  name text not null,
  -- TMDB's id for the person. Empty for cast, because we only keep their names.
  tmdb_person_id integer,
  primary key (film_id, role, position)
);

create index people_credits_tmdb_person_id_idx on people_credits (tmdb_person_id);

create table film_genres (
  film_id uuid not null references films (id) on delete cascade,
  genre text not null,
  -- TMDB's order. The app shows the lowest one as the film's genre.
  position integer not null,
  primary key (film_id, genre),
  constraint film_genres_position_key unique (film_id, position)
);

create index film_genres_genre_idx on film_genres (genre);

-- The one public rating a person gives a film. A log marked "Only you can see this" never touches this table.
create table ratings (
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  -- Plain numeric on purpose. numeric(2,1) would round 3.04 to 3.0 and accept it.
  value numeric not null
    constraint ratings_value_half_steps
    check (value between 0.5 and 5 and mod(value, 0.5) = 0),
  -- A rating made here always beats an imported one.
  source text not null
    constraint ratings_source_known
    check (source in ('site', 'import')),
  updated_at timestamptz not null default now(),
  primary key (user_id, film_id)
);

create index ratings_film_id_idx on ratings (film_id);

-- One row per viewing, so a film watched twice has two rows.
create table diary_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  -- Empty when an import does not say which day.
  watched_on date,
  rewatch boolean not null default false,
  -- The ids of HOW_WATCHED and FILM_CUTS in lib/config.ts. The app checks them, so adding one needs no migration.
  how_watched text,
  cut text,
  version_note text,
  -- Where they saw it, in their own words.
  place text,
  -- Who they saw it with. Never show this to anyone but the author, even when the rest of the entry is public.
  watched_with text,
  did_not_finish boolean not null default false,
  -- "Only you can see this". It covers the whole row.
  only_me boolean not null default false,
  -- What this one viewing was rated, and what was noted about it. A private entry keeps both here,
  -- so it never changes the person's public row in ratings or reviews.
  rating numeric
    constraint diary_entries_rating_half_steps
    check (rating between 0.5 and 5 and mod(rating, 0.5) = 0),
  note text,
  created_at timestamptz not null default now()
);

create index diary_entries_user_id_watched_on_idx on diary_entries (user_id, watched_on desc);
create index diary_entries_film_id_idx on diary_entries (film_id);

create table reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  body text not null,
  -- "private" is seen by its author only. "removed" was taken down by an admin.
  status text not null default 'private'
    constraint reviews_status_known
    check (status in ('private', 'published', 'removed')),
  -- The review gives away the plot, so readers see it covered until they ask.
  spoilers boolean not null default false,
  published_at timestamptz,
  constraint reviews_user_id_film_id_key unique (user_id, film_id),
  -- btrim() alone removes only spaces. The list is everything JavaScript's trim() removes, so both agree:
  -- tab, line feed, vertical tab, form feed, carriage return, space, and the Unicode spaces and line breaks.
  -- char_length() counts an emoji as one character. JavaScript's .length counts it as two or more.
  constraint reviews_published_long_enough check (
    status <> 'published'
    or char_length(btrim(
      body,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    )) >= 200
  )
);

create index reviews_film_id_idx on reviews (film_id);

create table helpful_votes (
  review_id uuid not null references reviews (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (review_id, user_id)
);

create index helpful_votes_user_id_idx on helpful_votes (user_id);

create table follows (
  follower_id uuid not null references profiles (id) on delete cascade,
  followee_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint follows_not_yourself check (follower_id <> followee_id)
);

create index follows_followee_id_idx on follows (followee_id);

create table blocks (
  blocker_id uuid not null references profiles (id) on delete cascade,
  blocked_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create index blocks_blocked_id_idx on blocks (blocked_id);

create table reports (
  id uuid primary key default gen_random_uuid(),
  -- Empty once the person who reported deletes their account. The report stays.
  reporter_id uuid references profiles (id) on delete set null,
  target_type text not null
    constraint reports_target_type_known
    check (target_type in ('review', 'person')),
  -- The id of a review or a profile. It can outlive what it points at.
  target_id uuid not null,
  reason text not null,
  status text not null default 'open'
    constraint reports_status_known
    check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

create index reports_reporter_id_idx on reports (reporter_id);
create index reports_status_created_at_idx on reports (status, created_at);

create table imports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  status text not null default 'waiting'
    constraint imports_status_known
    check (status in ('waiting', 'running', 'done', 'failed')),
  -- How many films the file holds, and how many of them were and were not found on TMDB so far.
  total integer not null default 0,
  matched integer not null default 0,
  unmatched integer not null default 0,
  -- What went wrong, when the import failed.
  error text,
  created_at timestamptz not null default now()
);

create index imports_user_id_idx on imports (user_id);

-- Supabase lets anyone with the public key ask for any table in this schema. Row-level security with no policies
-- answers them with nothing. Our server is not held back by it. Every new table needs this line too.
alter table profiles enable row level security;
alter table invites enable row level security;
alter table films enable row level security;
alter table people_credits enable row level security;
alter table film_genres enable row level security;
alter table ratings enable row level security;
alter table diary_entries enable row level security;
alter table reviews enable row level security;
alter table helpful_votes enable row level security;
alter table follows enable row level security;
alter table blocks enable row level security;
alter table reports enable row level security;
alter table imports enable row level security;
-- Goose, which runs these files, keeps its list of finished migrations here.
alter table goose_db_version enable row level security;

-- +goose Down

-- Only the tests run this part. It deletes everything.
drop table imports;
drop table reports;
drop table blocks;
drop table follows;
drop table helpful_votes;
drop table reviews;
drop table diary_entries;
drop table ratings;
drop table film_genres;
drop table people_credits;
drop table films;
drop table invites;
drop table profiles;
