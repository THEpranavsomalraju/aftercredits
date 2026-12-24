-- The switch on the Account page that hides a person from visitors without an account (#321).
--
-- False for everyone, as it was before this column: a person with a username has a public page that anyone with
-- the link can open. True takes the whole of it away from a visitor who is not signed in: the page, the
-- favourites and the lists all answer as for a username nobody has. The rule is PERSON_IS_PUBLIC in
-- lib/people/readable.ts. A signed-in reader is shown the same as before either way.

-- +goose Up

alter table profiles
  add column hidden_from_visitors boolean not null default false;

-- +goose Down

-- Only the tests run this part. It forgets who had hidden their page.
alter table profiles
  drop column hidden_from_visitors;
