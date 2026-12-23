"use client";

import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { ProfileForm } from "@/components/profile-form";
import { SetUpProfileLine } from "@/components/set-up-profile-line";
import { shownLink } from "@/lib/profile/link";
import { useMyProfile } from "@/lib/profile/use-profile";

/**
 * The top of the person's own profile: their mark, name, @username and about line, with
 * "Edit profile", and their pronouns and a link when they gave them. While that is on its way there
 * are gray boxes in its place. When it could not be read, or on a copy of the site with no database
 * when no username was chosen yet, it is the plain heading and one line on what to do.
 */
export function ProfileHeader() {
  const { status, details, save, retry } = useMyProfile();
  const [editing, setEditing] = useState(false);
  // Counts how many times the edit window has been opened. Each opening starts from the profile as it is.
  const [editOpening, setEditOpening] = useState(0);

  if (status === "loading") {
    return (
      <div aria-busy="true" aria-label="Loading your name" className="flex items-start gap-4">
        <div className="mt-0.5 size-[46px] rounded-full bg-raised" />
        <div className="grid gap-2.5">
          <div className="mt-1 h-9 w-48 rounded-button bg-raised" />
          <div className="h-5 w-28 rounded-button bg-raised" />
        </div>
      </div>
    );
  }

  if (!details) {
    return (
      <>
        <h1 className="text-4xl leading-tight font-bold tracking-tight">Your profile</h1>
        {status === "failed" ? (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-soft">We could not load your name and username just now.</p>
            <Button variant="quiet" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <SetUpProfileLine next="/profile" className="mt-2" />
        )}
      </>
    );
  }

  return (
    <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-4">
        {/* Nudged down to sit level with the first line of the name. */}
        <span className="mt-0.5">
          <Avatar name={details.displayName} size="mark" />
        </span>
        <div className="min-w-0">
          <h1 className="text-4xl leading-tight font-bold tracking-tight wrap-anywhere">{details.displayName}</h1>
          {/* Everything the person typed is drawn as text. */}
          <p className="text-soft wrap-anywhere">
            @{details.username}
            {details.pronouns && <span> · {details.pronouns}</span>}
          </p>
          {details.about && <p className="mt-2 max-w-[52ch] wrap-anywhere">{details.about}</p>}
          {details.link && (
            <p className="mt-1.5 max-w-[52ch] text-sm">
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
        </div>
      </div>
      <Button
        variant="quiet"
        onClick={() => {
          setEditOpening(editOpening + 1);
          setEditing(true);
        }}
      >
        Edit profile
      </Button>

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
