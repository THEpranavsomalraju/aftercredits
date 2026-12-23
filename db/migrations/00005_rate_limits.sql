-- The counts behind the rate limits (#38): how many times one person, or one network address, did one kind of
-- thing in the stretch of time that is running now. The app's rules and numbers are in lib/limits and lib/config.ts.
--
-- The copies of the server share nothing but this database, so the count has to be kept here.

-- +goose Up

-- Unlogged: a count is written on almost every request and is worth nothing after a crash, so it skips the
-- write-ahead log. Postgres empties an unlogged table when it recovers from a crash, and then every count starts again.
create unlogged table rate_limits (
  -- Which limit: a key of RATE_LIMITS in lib/config.ts. The app checks it, so adding one needs no migration.
  name text not null,
  -- Who is counted. Never a person's id or a network address as it is: the app stores a keyed hash of it
  -- (lib/limits/who.ts), so a row cannot be traced to anyone, and nothing here needs deleting with an account.
  key text not null,
  count integer not null,
  -- When this stretch ends. After it the next request starts the count again, and the row may be deleted.
  expires_at timestamptz not null,
  primary key (name, key)
);

-- For deleting the rows whose stretch has ended.
create index rate_limits_expires_at_idx on rate_limits (expires_at);

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table rate_limits enable row level security;

-- +goose Down

drop table rate_limits;
