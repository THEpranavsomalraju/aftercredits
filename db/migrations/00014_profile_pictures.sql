-- A person's profile picture (#371): one small square picture each, kept here in the database.
--
-- The bytes are a WebP file the server made itself (lib/profile/picture.ts): PROFILE_PICTURE_PX pixels square,
-- with nothing from the camera left in it. Never what a browser sent. A person with no row has no picture, and
-- their initial is drawn.
--
-- `version` names the picture in its address, so a browser can keep a picture and still get the new one when it
-- changes. It is the start of a hash of the bytes.
--
-- Who may be sent a picture is decided where it is read (lib/profile/picture-saved.ts), by the same two rules as
-- the rest of a profile: personCanBeReadBy and PERSON_IS_PUBLIC in lib/people/readable.ts.
--
-- Deleting an account deletes its picture, through the profile.
--
-- profiles.avatar_url is not used by this, or by anything. It has always been empty, and stays.
--
-- The number in the size check is a copy of PROFILE_PICTURE_KEPT_MAX_BYTES in lib/config.ts. The tests in db/
-- compare the two.

-- +goose Up

create table profile_pictures (
  person_id uuid primary key references profiles (id) on delete cascade,
  image bytea not null,
  version text not null,
  updated_at timestamptz not null default now(),
  constraint profile_pictures_image_size check (octet_length(image) between 1 and 131072),
  constraint profile_pictures_version_shape check (version ~ '^[0-9a-f]{16}$')
);

-- No policies: the public key reaches nothing. The app's own role reads and writes it.
alter table profile_pictures enable row level security;

-- +goose Down

-- Only the tests run this part. It deletes every picture.
drop table profile_pictures;
