"use client";

import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { ProfileForm } from "@/components/profile-form";
import { SetUpProfileLine } from "@/components/set-up-profile-line";
import { shownLink } from "@/lib/profile/link";
import { useProfileDetails } from "@/lib/profile/use-profile";

/**
 * The top of the person's own profile: their mark, name, @username and about line, with
 * "Edit profile", and their pronouns and a link when they gave them. Until a username is chosen it is the plain heading and one quiet line
 * that points at the welcome step. The profile is kept in the browser, so the server and
 * the first moment in the browser draw the plain heading too.
 */
export function ProfileHeader() {
  const { details, ready, save } = useProfileDetails();
  const [editing, setEditing] = useState(false);
  // Counts how many times the edit window has been opened. Each opening starts from the profile as it is.
  const [editOpening, setEditOpening] = useState(0);

  if (!ready || !details) {
    return (
      <>
        <h1 className="text-4xl leading-tight font-bold tracking-tight">Your profile</h1>
        <SetUpProfileLine next="/profile" className="mt-2" />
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
