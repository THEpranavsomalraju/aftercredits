"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { ProfileForm } from "@/components/profile-form";
import { lineLoading, ProfileIdentity, quietLink } from "@/components/profile-parts";
import { SetUpProfileLine } from "@/components/set-up-profile-line";
import { useMyProfile } from "@/lib/profile/use-profile";

// "Me on film" and the two links. On a phone the links sit beside the button, or under the line that stands in
// for it until there is a card. The row is as tall as that line with the links under it either way, so the
// header is one height whichever it turns out to be (#304).
const actionsRow = "mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 max-lg:min-h-13";

type ProfileHeaderProps = {
  /** The line of counts under the name (components/profile-counts.tsx). */
  counts?: ReactNode;
  /** The "Me on film" button, or the line that stands in for it (components/me-on-film.tsx). */
  meOnFilm?: ReactNode;
};

/**
 * The top of the person's own profile: their mark, name, @username and about line, their pronouns and a link
 * when they gave them, then the counts, "Me on film", and "Edit profile" and "Account" as quiet links.
 * On a wide screen it leads the side column, set down it. On a phone it is compact, the mark beside the name.
 * When it could not be read, or no username was chosen yet, it is the plain heading and one line on what to do.
 */
export function ProfileHeader({ counts, meOnFilm }: ProfileHeaderProps) {
  const { status, details, picture, save, retry } = useMyProfile();
  const [editing, setEditing] = useState(false);
  // Counts how many times the edit window has been opened. Each opening starts from the profile as it is.
  const [editOpening, setEditOpening] = useState(0);

  const account = (
    <Link href="/profile/account" className={quietLink}>
      Account
    </Link>
  );

  const loading = status === "loading";
  if (!details && !loading) {
    return (
      <header>
        <h1 className="text-3xl leading-tight font-bold tracking-tight">Your profile</h1>
        {status === "failed" ? (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-soft">Your name and username didn’t load.</p>
            <Button variant="quiet" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <SetUpProfileLine next="/profile" className="mt-2" />
        )}
        {/* The way to sign out stays, whatever could not be read. */}
        <p className="mt-3">{account}</p>
      </header>
    );
  }

  // While the name is on its way this is the same header, with gray lines for the name and the two links. The
  // counts and "Me on film" are in their places from the start and are never taken out and put back, so nothing
  // under the header moves when the name arrives (#304). An about line and a link are not known yet: the side
  // column holds the favourites back until they are (app/globals.css).
  return (
    <ProfileIdentity person={details && { ...details, picture }}>
      {counts}

      {/* On a phone the two links sit beside the button. Down the side column they go under it. */}
      <div className={actionsRow}>
        <div className="empty:hidden lg:w-full">{meOnFilm}</div>
        {details ? (
          <button
            type="button"
            onClick={() => {
              setEditOpening(editOpening + 1);
              setEditing(true);
            }}
            className={quietLink}
          >
            Edit profile
          </button>
        ) : (
          <span aria-hidden="true" className={`w-20 text-sm ${lineLoading}`}>
            &nbsp;
          </span>
        )}
        {details ? (
          account
        ) : (
          <span aria-hidden="true" className={`w-14 text-sm ${lineLoading}`}>
            &nbsp;
          </span>
        )}
      </div>

      {details && editOpening > 0 && (
        <Dialog open={editing} onClose={() => setEditing(false)} title="Edit profile">
          <div className="mt-2">
            <ProfileForm key={editOpening} start={details} action="Save" extras onSubmit={save} onSaved={() => setEditing(false)}>
              <Button variant="quiet" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            </ProfileForm>
          </div>
        </Dialog>
      )}
    </ProfileIdentity>
  );
}
