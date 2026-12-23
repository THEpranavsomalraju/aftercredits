-- The details line of a log (#262): where and how a person watched a film, in their own words, exactly as they
-- wrote it. The app sorts what it can of the line into how_watched, cut, version_note, place, watched_with and
-- rewatch (lib/logs/details.ts), and those columns are still what every screen reads. The line is kept beside
-- them so the person's own words are never lost.
--
-- Empty for a log from a file, and for every log made before this column. Nothing is filled in here.
--
-- It can say who they were with. Never show it to anyone but the author, exactly like watched_with.
--
-- The number in the check is a copy of LOG_DETAILS_LINE_MAX_CHARS in lib/config.ts. The tests in db/ compare the two.

-- +goose Up

alter table logs
  add column details_line text
    -- char_length() counts an emoji as one character. JavaScript's .length counts it as two or more, so the
    -- app's own limit is always the stricter one.
    constraint logs_details_line_not_too_long check (char_length(details_line) <= 200)
    -- No line is null, never ''.
    constraint logs_details_line_not_empty check (details_line <> '');

-- +goose Down

alter table logs drop column details_line;
