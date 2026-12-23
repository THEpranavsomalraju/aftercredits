"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { DISPLAY_NAME_MAX_CHARS, PROFILE_ABOUT_MAX_CHARS, USERNAME_MAX_CHARS, USERNAME_MIN_CHARS } from "@/lib/config";
import type { ProfileDetails } from "@/lib/profile/details";
import type { SaveResult } from "@/lib/profile/my-profile";
import { randomUsername } from "@/lib/profile/random-username";
import { usernameProblem } from "@/lib/profile/username";

type ProfileFormProps = {
  /** What the fields start with. Empty for a new person. */
  start?: ProfileDetails | null;
  /** The words on the main button. */
  action: string;
  /** Offers a button that puts a random username in the field. */
  offerRandom?: boolean;
  /** Saves what was typed, or says why it was refused. See lib/profile/my-profile.ts. */
  onSubmit: (typed: ProfileDetails) => Promise<SaveResult>;
  /** Called once the details are saved. The form stays busy until it is done. */
  onSaved: (details: ProfileDetails) => void | Promise<void>;
  /** True while something beside the form is running, such as a skip, so the two never run at once. */
  busy?: boolean;
  /** A second, quieter choice beside the main button: "Cancel", or a way to skip. */
  children?: ReactNode;
};

/**
 * A username, a name and an optional line about the person. The welcome step and
 * "Edit profile" are both this form. The username is checked as it is typed, against
 * the same rules the server uses (lib/profile/username.ts).
 */
export function ProfileForm({ start, action, offerRandom = false, onSubmit, onSaved, busy = false, children }: ProfileFormProps) {
  const [username, setUsername] = useState(start?.username ?? "");
  const [displayName, setDisplayName] = useState(start?.displayName ?? "");
  const [about, setAbout] = useState(start?.about ?? "");
  // Two reasons that only come back when saving: someone else has the username, or it could not be saved at all.
  const [taken, setTaken] = useState("");
  const [failed, setFailed] = useState("");
  // The last random username, read out to a person who cannot see the field change.
  const [rolled, setRolled] = useState("");
  // Once a username was taken, the random ones after it get a number, which makes another clash unlikely.
  const [withNumber, setWithNumber] = useState(false);
  const [saving, setSaving] = useState(false);
  const usernameId = useId();
  const usernameHelpId = useId();
  const nameId = useId();
  const nameHelpId = useId();
  const aboutId = useId();
  const aboutHelpId = useId();

  // Nothing typed is not a mistake yet, so it gets the plain rules and no reason.
  const reason = username === "" ? null : (usernameProblem(username) ?? (taken || null));
  const complete = username !== "" && reason === null && displayName.trim() !== "";
  // What is typed while a save runs would be lost, so the fields hold still.
  const locked = saving || busy;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!complete || locked) return;
    setSaving(true);
    setFailed("");
    const result = await onSubmit({ username, displayName, about });
    if (result.ok) {
      await onSaved(result.details);
    } else if (result.taken) {
      setTaken(result.reason);
      setWithNumber(true);
    } else {
      setFailed(result.reason);
    }
    setSaving(false);
  }

  function rollUsername() {
    const next = randomUsername({ withNumber });
    setUsername(next);
    setRolled(next);
    setTaken("");
  }

  return (
    <form onSubmit={save} className="grid gap-4">
      <div className="grid gap-1.5">
        <label htmlFor={usernameId} className="text-sm font-semibold">
          Username
        </label>
        <div className="relative">
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-soft">
            @
          </span>
          <TextInput
            id={usernameId}
            value={username}
            onChange={(event) => {
              // Capitals and spaces are tidied as they are typed, the way the rules would tidy them.
              setUsername(event.target.value.toLowerCase().replace(/\s/g, ""));
              setTaken("");
              setRolled("");
            }}
            readOnly={locked}
            maxLength={USERNAME_MAX_CHARS}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            aria-invalid={reason !== null}
            aria-describedby={usernameHelpId}
            className="pl-8"
          />
        </div>
        {/* One line under the field: the rules, or the reason this username is refused. */}
        <p id={usernameHelpId} aria-live="polite" className={`text-sm ${reason ? "text-ink" : "text-soft"}`}>
          {reason ??
            `Lowercase letters, numbers and underscores, ${USERNAME_MIN_CHARS} to ${USERNAME_MAX_CHARS} characters.`}
        </p>
        {offerRandom && (
          <div>
            <Button variant="quiet" onClick={rollUsername} disabled={locked}>
              {rolled ? "Pick another" : "Pick a random one"}
            </Button>
            <span role="status" className="sr-only">
              {rolled && `Your username is now ${rolled}`}
            </span>
          </div>
        )}
      </div>

      {/* The line under each field is its description, not part of its name, so a screen reader says the label alone first. */}
      <div className="grid gap-1.5">
        <label htmlFor={nameId} className="text-sm font-semibold">
          Name
        </label>
        <TextInput
          id={nameId}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          readOnly={locked}
          maxLength={DISPLAY_NAME_MAX_CHARS}
          autoComplete="name"
          required
          aria-describedby={nameHelpId}
        />
        <p id={nameHelpId} className="text-sm text-soft">
          Shown beside what you write.
        </p>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor={aboutId} className="text-sm font-semibold">
          About, if you want it
        </label>
        <TextInput
          id={aboutId}
          value={about}
          onChange={(event) => setAbout(event.target.value)}
          readOnly={locked}
          maxLength={PROFILE_ABOUT_MAX_CHARS}
          autoComplete="off"
          aria-describedby={aboutHelpId}
        />
        <p id={aboutHelpId} className="text-sm text-soft">
          One line. What you watch, or what you look for.
        </p>
      </div>

      {failed && (
        <p role="alert" className="text-sm">
          {failed}
        </p>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button type="submit" disabled={!complete || locked} aria-busy={saving}>
          {action}
        </Button>
        {children}
      </div>
    </form>
  );
}
