"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { ProfileForm } from "@/components/profile-form";
import { quietLink } from "@/components/profile-parts";
import { SetUpProfileLine } from "@/components/set-up-profile-line";
import { shownLink } from "@/lib/profile/link";
import { useMyProfile } from "@/lib/profile/use-profile";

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
  const { status, details, save, retry } = useMyProfile();
  const [editing, setEditing] = useState(false);
  // Counts how many times the edit window has been opened. Each opening starts from the profile as it is.
  const [editOpening, setEditOpening] = useState(0);

  if (status === "loading") {
    return (
      <div aria-busy="true" aria-label="Loading your name" className="flex items-start gap-3.5 lg:flex-col lg:gap-4">
        <div className="size-[46px] shrink-0 rounded-full bg-raised" />
        <div className="grid gap-2">
          <div className="h-9 w-44 rounded-button bg-raised" />
          <div className="h-5 w-28 rounded-button bg-raised" />
        </div>
      </div>
    );
  }

  const account = (
    <Link href="/profile/account" className={quietLink}>
      Account
    </Link>
  );

  if (!details) {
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

  return (
    <header>
      <div className="flex items-start gap-3.5 lg:flex-col lg:gap-4">
        <Avatar name={details.displayName} size="mark" />
        <div className="min-w-0">
          <h1 className="text-3xl leading-[1.15] font-bold tracking-tight wrap-anywhere">{details.displayName}</h1>
          {/* Everything the person typed is drawn as text. */}
          <p className="text-soft wrap-anywhere">
            @{details.username}
            {details.pronouns && <span> · {details.pronouns}</span>}
          </p>
        </div>
      </div>
      {details.about && <p className="mt-2.5 max-w-[52ch] wrap-anywhere">{details.about}</p>}
      {details.link && (
        <p className="mt-1 max-w-[52ch] text-sm">
          {/* Kept links are always https (lib/profile/link.ts). The page it opens learns nothing about this one. */}
          <a
            href={details.link}
            target="_blank"
            rel="noopener nofollow"
            className="rounded-xs text-soft inline-flex min-h-11 items-center pointer-fine:min-h-0 underline decoration-line underline-offset-4 transition-colors duration-150 ease-out wrap-anywhere hover:text-ink"
          >
            {shownLink(details.link)}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      )}
      {counts}

      {/* On a phone the two links sit beside the button. Down the side column they go under it. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="empty:hidden lg:w-full">{meOnFilm}</div>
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
        {account}
      </div>

      {editOpening > 0 && (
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
    </header>
  );
}
