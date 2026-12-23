-- When we last tried to refresh a saved film, so a film is not asked for again on every visit.

-- +goose Up

alter table films
  -- Set before TMDB is asked, whether the refresh works or not. Empty until the first try.
  add column refresh_tried_at timestamptz;

-- +goose Down

-- Only the tests run this part.
alter table films drop column refresh_tried_at;
