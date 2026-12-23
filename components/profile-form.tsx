"use client";

import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { Switch, TextInput } from "@/components/field";
import {
  DISPLAY_NAME_MAX_CHARS,
  PROFILE_ABOUT_MAX_CHARS,
  PROFILE_PRONOUNS_MAX_CHARS,
  USERNAME_MAX_CHARS,
  USERNAME_MIN_CHARS,
} from "@/lib/config";
import type { ProfileDetails, TypedProfileDetails } from "@/lib/profile/details";
import { linkProblem, shownLink } from "@/lib/profile/link";
import type { SaveResult } from "@/lib/profile/my-profile";
import { randomUsername } from "@/lib/profile/random-username";
import { usernameProblem } from "@/lib/profile/username";

type ProfileFormProps = {
  /** What the fields start with. Empty for a new person. */
  start?: ProfileDetails;
  /** The words on the main button. */
  action: string;
  /**
   * Also asks for the three optional extras: a link, pronouns, and whether the counts show.
   * "Edit profile" does. The welcome step asks for as little as it can, so it does not.
   */
  extras?: boolean;
  /** Offers a button that puts a random username in the field. */
  offerRandom?: boolean;
  /** Saves what was typed, or says why it was refused. See lib/profile/my-profile.ts. */
  onSubmit: (typed: TypedProfileDetails) => Promise<SaveResult>;
  /** Called once the details are saved. The form stays busy until it is done. */
  onSaved: (details: ProfileDetails) => void | Promise<void>;
  /** True while something beside the form is running, such as a skip, so the two never run at once. */
  busy?: boolean;
  /** A second, quieter choice beside the main button: "Cancel", or a way to skip. */
  children?: ReactNode;
};

/**
 * A username, a name and an optional line about the person. The welcome step and
 * "Edit profile" are both this form, and "Edit profile" adds the optional extras. The username is checked as it
 * is typed, against the same rules the server uses (lib/profile/username.ts).
 */
export function ProfileForm({
  start,
  action,
  extras = false,
  offerRandom = false,
  onSubmit,
  onSaved,
  busy = false,
  children,
}: ProfileFormProps) {
  const [username, setUsername] = useState(start?.username ?? "");
  const [displayName, setDisplayName] = useState(start?.displayName ?? "");
  const [about, setAbout] = useState(start?.about ?? "");
  // The link is typed and shown without "https://", which is added again when it is saved.
  const [link, setLink] = useState(shownLink(start?.link ?? ""));
  // The link is only checked once the person has left the field, so half an address is never called a mistake.
  const [linkLeft, setLinkLeft] = useState(false);
  const [pronouns, setPronouns] = useState(start?.pronouns ?? "");
  const [showCounts, setShowCounts] = useState(start?.showCounts ?? true);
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
  const pronounsId = useId();
  const pronounsHelpId = useId();
  const linkId = useId();
  const linkHelpId = useId();
  const countsHelpId = useId();

  // Nothing typed is not a mistake yet, so it gets the plain rules and no reason.
  const reason = username === "" ? null : (usernameProblem(username) ?? (taken || null));
  const linkReason = linkLeft ? linkProblem(link) : null;
  const complete = username !== "" && reason === null && displayName.trim() !== "" && linkReason === null;
  // What is typed while a save runs would be lost, so the fields hold still.
  const locked = saving || busy;

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!complete || locked) return;
    // Pressing Enter in the link field saves without leaving it, so the link is checked here too.
    if (linkProblem(link)) return setLinkLeft(true);
    setSaving(true);
    setFailed("");
    const result = await onSubmit(extras ? { username, displayName, about, link, pronouns, showCounts } : { username, displayName, about });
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

      {extras && (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={pronounsId} className="text-sm font-semibold">
              Pronouns, if you want them
            </label>
            <TextInput
              id={pronounsId}
              value={pronouns}
              onChange={(event) => setPronouns(event.target.value)}
              readOnly={locked}
              maxLength={PROFILE_PRONOUNS_MAX_CHARS}
              autoComplete="off"
              autoCapitalize="none"
              aria-describedby={pronounsHelpId}
            />
            <p id={pronounsHelpId} className="text-sm text-soft">
              In your own words. Shown beside your username.
            </p>
          </div>

          <div className="grid gap-1.5">
            <label htmlFor={linkId} className="text-sm font-semibold">
              Link, if you want one
            </label>
            <TextInput
              id={linkId}
              // Not type="url": the browser would then refuse an address typed without "https://", in its own words.
              inputMode="url"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              onBlur={() => setLinkLeft(true)}
              readOnly={locked}
              // No maxLength: the browser would quietly cut a long pasted link, and the cut one would be kept.
              autoComplete="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={linkReason !== null}
              aria-describedby={linkHelpId}
            />
            {/* One line under the field: what the link is for, or the reason this one is refused. */}
            <p id={linkHelpId} aria-live="polite" className={`text-sm ${linkReason ? "text-ink" : "text-soft"}`}>
              {linkReason ?? "Where you write about films, or anywhere else of yours. It must be an https address."}
            </p>
          </div>

          <div>
            {/* The whole row is the label, so there is plenty to press. */}
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
              <span className="text-sm font-semibold">Show my counts</span>
              <Switch checked={showCounts} onChange={(event) => setShowCounts(event.target.checked)} disabled={locked} aria-describedby={countsHelpId} />
            </label>
            <p id={countsHelpId} className="text-sm text-soft">
              How many films you have logged and how many people you follow. Turn it off and your profile shows neither.
            </p>
          </div>
        </>
      )}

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
