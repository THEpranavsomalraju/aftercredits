-- One table for what a person logs: a viewing with its date, rating, review, details and privacy (#21).
-- It replaces ratings, diary_entries and reviews, which split one log over three tables, allowed one review
-- per film, and kept private ratings out. A film watched twice has two rows, each with its own review.
-- helpful_votes goes too: nothing read it, and it pointed at reviews.
--
-- The numbers in the checks are copies of the ones in lib/config.ts. The tests in db/ compare the two.

-- +goose Up

-- Only the seed program ever wrote to the old tables, and it wrote ratings made on the site and reviews.
-- Anything else was put there by hand. Stop, so that someone looks before it is dropped.
-- +goose StatementBegin
do $$
begin
  if exists (select 1 from diary_entries)
    or exists (select 1 from helpful_votes)
    or exists (select 1 from ratings where source = 'import') then
    raise exception 'Found rows that no program wrote in diary_entries, helpful_votes or ratings. Nothing was changed.';
  end if;
end $$;
-- +goose StatementEnd

create table logs (
  -- The browser chooses the id, so sending the same log twice saves it once.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  -- Empty when a file does not say which day.
  watched_on date,
  -- True only when a file said so. A log is also a rewatch when the same film has an earlier one: the app works that out.
  rewatch boolean not null default false,
  -- Plain numeric on purpose. numeric(2,1) would round 3.04 to 3.0 and accept it.
  rating numeric
    constraint logs_rating_half_steps
    check (rating between 0.5 and 5 and mod(rating, 0.5) = 0),
  -- What they wrote. '' when they wrote nothing. Any length is a review.
  review text not null default '',
  -- The words are kept to their writer, on a log that others can otherwise see.
  review_private boolean not null default false,
  -- The words give away the plot, so readers see them covered until they ask.
  spoilers boolean not null default false,
  -- Set when an admin takes the words down. Nobody but the writer reads them after that.
  review_removed_at timestamptz,
  -- The ids of HOW_WATCHED and FILM_CUTS in lib/config.ts. The app checks them, so adding one needs no migration.
  how_watched text,
  cut text,
  version_note text,
  -- Where they saw it, in their own words.
  place text,
  -- Who they saw it with. Never show this to anyone but the author, even when the rest of the log is public.
  watched_with text,
  did_not_finish boolean not null default false,
  -- "Only you can see this". It covers the whole row. The rating still counts toward the Everyone score,
  -- as one number among everyone's. Nothing else about the row reaches another person.
  only_me boolean not null default false,
  tags text[] not null default '{}',
  -- The import that added it. Empty for a log made in the log window, whose rating beats an imported one.
  -- A log with an import is not news: no feed may show it as new.
  -- There is no "on delete" rule on purpose: an import cannot be deleted while logs point at it.
  -- Deleting an account removes both in one statement.
  import_id uuid references imports (id),
  -- When the log was made. A log brought from a file or from a browser keeps the moment it says.
  created_at timestamptz not null default now(),
  -- When our server received it. Never set from a file or a browser, so it is the true time.
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Kept trimmed, so "has words" is simply review <> ''. btrim() alone removes only spaces.
  -- The list is everything JavaScript's trim() removes, so the database and the app agree.
  constraint logs_review_trimmed check (
    review = btrim(
      review,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    )
  ),
  -- LOG_STORED_TEXT_MAX_CHARS. char_length() counts an emoji as one character. JavaScript's .length counts it
  -- as two or more, so the app's own limit is always the stricter one.
  constraint logs_review_not_too_long check (char_length(review) <= 100000),
  constraint logs_spoilers_need_words check (not spoilers or review <> '')
);

-- A person's own logs, a page at a time.
create index logs_user_id_id_idx on logs (user_id, id);
-- A person's logs of one film: their rating of it, and whether a log is already here.
create index logs_user_id_film_id_idx on logs (user_id, film_id);
-- A film's reviews and ratings.
create index logs_film_id_idx on logs (film_id);
create index logs_import_id_idx on logs (import_id);

-- What the seed program put in the old tables becomes logs: one for each rating with its review.
with old as (
  select
    coalesce(r.user_id, v.user_id) as user_id,
    coalesce(r.film_id, v.film_id) as film_id,
    r.value as rating,
    coalesce(btrim(
      v.body,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    ), '') as review,
    v.status,
    coalesce(v.spoilers, false) as spoilers,
    coalesce(v.published_at, r.updated_at, now()) as made_at
  from ratings r
  full join reviews v on v.user_id = r.user_id and v.film_id = r.film_id
)
insert into logs (user_id, film_id, rating, review, review_private, spoilers, review_removed_at, created_at, updated_at)
select
  user_id, film_id, rating, review,
  coalesce(status = 'private', false),
  spoilers and review <> '',
  case when status = 'removed' then now() end,
  made_at, made_at
from old;

drop table helpful_votes;
drop table reviews;
drop table diary_entries;
drop table ratings;

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table logs enable row level security;

-- +goose Down

-- Only the tests run this part. It deletes every log, and brings the four old tables back empty,
-- as migrations 00001 to 00003 left them.
drop table logs;

create table ratings (
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  value numeric not null
    constraint ratings_value_half_steps
    check (value between 0.5 and 5 and mod(value, 0.5) = 0),
  source text not null
    constraint ratings_source_known
    check (source in ('site', 'import')),
  updated_at timestamptz not null default now(),
  primary key (user_id, film_id)
);

create index ratings_film_id_idx on ratings (film_id);

create table diary_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  film_id uuid not null references films (id),
  watched_on date,
  rewatch boolean not null default false,
  how_watched text,
  cut text,
  version_note text,
  place text,
  watched_with text,
  did_not_finish boolean not null default false,
  only_me boolean not null default false,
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
  status text not null default 'private'
    constraint reviews_status_known
    check (status in ('private', 'published', 'removed')),
  spoilers boolean not null default false,
  published_at timestamptz,
  constraint reviews_user_id_film_id_key unique (user_id, film_id),
  -- As 00003 left it, so that going down through 00003 works.
  constraint reviews_published_not_empty check (
    status <> 'published'
    or btrim(
      body,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    ) <> ''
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

alter table ratings enable row level security;
alter table diary_entries enable row level security;
alter table reviews enable row level security;
alter table helpful_votes enable row level security;
