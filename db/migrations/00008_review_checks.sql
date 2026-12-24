-- The review check (#44): what an automated check found in the words of a public review. Three questions about
-- what is in the text, and one about whether it says the film was not watched. The app's rules, the prompt and the
-- numbers are in lib/reviews/check and lib/config.ts.
--
-- One row for a log, holding the newest answers. A row is about the words the log had when it was asked: the app
-- stores a hash of them, and asks again when the words or the prompt's version change.
--
-- The quotes are pieces of the review. Show them to nobody who could not read the review itself.

-- +goose Up

create table review_checks (
  -- The log whose review was read. The row goes when the log does, and so when its writer deletes their account.
  log_id uuid primary key references logs (id) on delete cascade,
  -- Which wording of the questions was asked: REVIEW_CHECK_PROMPT_VERSION in lib/reviews/check/prompt.ts.
  prompt_version text not null,
  -- The model that was asked, as the API names it.
  model text not null,
  -- SHA-256 of the review's words as they were when asked, in hex.
  text_hash text not null
    constraint review_checks_text_hash_is_sha256 check (text_hash ~ '^[0-9a-f]{64}$'),
  status text not null
    constraint review_checks_status_known check (status in ('checked', 'not-checked')),
  -- Why there are no answers. The app checks the word, so a new reason needs no migration.
  not_checked_reason text,
  -- The answers. Each is true only with the review's own words beside it.
  about_film boolean,
  about_film_quote text,
  reaction boolean,
  reaction_quote text,
  specific boolean,
  specific_quote text,
  -- True when the text says its writer did not watch the film, or did not finish it. Used for nothing yet.
  not_watched boolean,
  not_watched_quote text,
  -- True when the first three answers are all true.
  passes boolean,
  -- What the question cost, as the API counted it. Null when the model was never asked.
  input_tokens integer,
  output_tokens integer,
  created_at timestamptz not null default now(),
  -- When these answers, or this reason, were saved.
  checked_at timestamptz not null default now(),

  -- A checked row has every answer and no reason. A row that was not checked has a reason and no answers.
  constraint review_checks_answers_match_status check (
    case status
      when 'checked' then
        not_checked_reason is null
        and about_film is not null and reaction is not null and specific is not null
        and not_watched is not null and passes is not null
      else
        not_checked_reason is not null
        and about_film is null and reaction is null and specific is null
        and not_watched is null and passes is null
        and about_film_quote is null and reaction_quote is null and specific_quote is null and not_watched_quote is null
    end
  ),
  -- A yes always has its quote, and a no never has one.
  constraint review_checks_yes_has_quote check (
    (about_film is true) = (about_film_quote is not null)
    and (reaction is true) = (reaction_quote is not null)
    and (specific is true) = (specific_quote is not null)
    and (not_watched is true) = (not_watched_quote is not null)
  ),
  constraint review_checks_passes_is_all_three check (passes is null or passes = (about_film and reaction and specific))
);

-- The newest checks first, for the admins' list.
create index review_checks_checked_at_idx on review_checks (checked_at desc, log_id);

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table review_checks enable row level security;

-- +goose Down

drop table review_checks;
