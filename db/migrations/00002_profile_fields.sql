-- The optional extras on a profile, and a check on usernames.

-- +goose Up

alter table profiles
  add column pronouns text,
  -- A full https address. The rules are in lib/profile/link.ts.
  add column link text,
  -- False when the person hides how many films they have logged and how many people they follow.
  add column show_counts boolean not null default true,
  -- The characters and lengths are copies of the rules in lib/profile/username.ts and lib/config.ts.
  -- The tests in db/ compare them. Empty is allowed, until the person chooses one.
  add constraint profiles_username_allowed check (username ~ '^[a-z0-9_]{3,20}$');

-- +goose Down

-- Only the tests run this part. It deletes what people wrote in these columns.
alter table profiles
  drop constraint profiles_username_allowed,
  drop column show_counts,
  drop column link,
  drop column pronouns;
