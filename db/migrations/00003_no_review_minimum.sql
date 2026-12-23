-- A review of any length can be published (#191). The check that asked for 200 characters goes.
--
-- A published review must still have words in it. The list of characters is everything JavaScript's
-- trim() removes, the same list the first migration used, so the database and the app agree on "empty".

-- +goose Up

alter table reviews drop constraint reviews_published_long_enough;

alter table reviews add constraint reviews_published_not_empty check (
  status <> 'published'
  or btrim(
    body,
    E'\t\n\u000B\f\r \u00A0\u1680'
    '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
    '\u2028\u2029\u202F\u205F\u3000\uFEFF'
  ) <> ''
);

-- +goose Down

-- Going back fails while a published review is shorter than 200 characters. Make those private first.
alter table reviews drop constraint reviews_published_not_empty;

alter table reviews add constraint reviews_published_long_enough check (
  status <> 'published'
  or char_length(btrim(
    body,
    E'\t\n\u000B\f\r \u00A0\u1680'
    '\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A'
    '\u2028\u2029\u202F\u205F\u3000\uFEFF'
  )) >= 200
);
