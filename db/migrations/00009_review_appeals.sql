-- The review check, part 2 (#44): what people said back to it.
--
-- review_appeals: a writer pressed "This is a review" on a text the check put in Thoughts, and a person decides.
-- review_watched: a writer pressed "I watched it" on a text the check read as saying they did not.
--
-- Both are about the words the log had when the button was pressed: each row holds the same hash review_checks
-- holds. A row whose hash is not the hash of the log's words now stands for nothing, so an edit resets both
-- without anything being deleted, and a new check of the same words (a new prompt, a new model) undoes neither.
-- Neither table holds any of a review's words.

-- +goose Up

create table review_appeals (
  -- The log whose review was appealed. The row goes when the log does, and so when its writer deletes their account.
  log_id uuid primary key references logs (id) on delete cascade,
  -- SHA-256 of the review's words as they were when the writer asked, in hex.
  text_hash text not null
    constraint review_appeals_text_hash_is_sha256 check (text_hash ~ '^[0-9a-f]{64}$'),
  -- 'open': asked, and nobody has decided. 'kept': a person read it and it stays in Thoughts.
  -- 'moved': a person read it and it sits in Reviews, whatever the check says, while the words stay the same.
  status text not null default 'open'
    constraint review_appeals_status_known check (status in ('open', 'kept', 'moved')),
  asked_at timestamptz not null default now(),
  -- When a person decided. Which admin it was is in the server's log, as every admin write is (lib/admin/actions.ts).
  decided_at timestamptz,
  constraint review_appeals_decided_has_its_moment check ((status = 'open') = (decided_at is null))
);

-- The open appeals, oldest first, for the admins' screen.
create index review_appeals_status_asked_at_idx on review_appeals (status, asked_at, log_id);

create table review_watched (
  -- The log whose writer said they watched the film. The row goes when the log does.
  log_id uuid primary key references logs (id) on delete cascade,
  -- SHA-256 of the review's words as they were when the writer said so, in hex.
  text_hash text not null
    constraint review_watched_text_hash_is_sha256 check (text_hash ~ '^[0-9a-f]{64}$'),
  said_at timestamptz not null default now()
);

-- The public key reaches nothing. Our server is not held back by this. No policies, ever: see CONTRIBUTING.md.
alter table review_appeals enable row level security;
alter table review_watched enable row level security;

-- +goose Down

drop table review_watched;
drop table review_appeals;
