-- What people send with "Report a problem" (#283): a problem they met, or something they would change.
--
-- Only the admins read it, at /admin/feedback. It is never shown to another person and never leaves the database.

-- +goose Up

create table feedback (
  id uuid primary key default gen_random_uuid(),
  -- Who sent it. The row goes when they delete their account: the words are theirs, and may say who they are.
  user_id uuid not null references profiles (id) on delete cascade,
  -- 'broken': something is broken. 'change': something they would change. Empty when they did not say which.
  kind text
    constraint feedback_kind_known check (kind in ('broken', 'change')),
  -- What they wrote, as plain text. Never read as HTML.
  message text not null,
  -- The address of the page they were on, from the first "/" on: "/films/tmdb-1398?tab=thoughts".
  page text not null,
  created_at timestamptz not null default now(),
  -- Kept trimmed and never empty. The list is everything JavaScript's trim() removes, as in logs_review_trimmed.
  constraint feedback_message_trimmed check (
    message = btrim(
      message,
      E'\t\n\u000B\f\r \u00A0\u1680'
      '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
      '\u2028\u2029\u202F\u205F\u3000\uFEFF'
    )
  ),
  constraint feedback_message_has_words check (message <> ''),
  -- FEEDBACK_MAX_CHARS and FEEDBACK_PAGE_MAX_CHARS. char_length() counts an emoji as one character.
  -- JavaScript's .length counts it as two or more, so the app's own limit is always the stricter one.
  constraint feedback_message_not_too_long check (char_length(message) <= 2000),
  constraint feedback_page_is_an_address check (page like '/%' and char_length(page) <= 500)
);

-- The newest first, for the admins' screen.
create index feedback_created_at_idx on feedback (created_at desc, id);
-- A person's own, which go when their account does.
create index feedback_user_id_idx on feedback (user_id);

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table feedback enable row level security;

-- +goose Down

drop table feedback;
