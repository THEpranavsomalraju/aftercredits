"use client";

import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/button";
import { TextInput } from "@/components/field";
import { switchClass } from "@/components/hide-scores-switch";
import {
  DISPLAY_NAME_MAX_CHARS,
  PROFILE_ABOUT_MAX_CHARS,
  PROFILE_LINK_MAX_CHARS,
  PRONOUNS_MAX_CHARS,
  USERNAME_MAX_CHARS,
  USERNAME_MIN_CHARS,
} from "@/lib/config";
import { linkProblem, type ProfileDetails, type TypedProfileDetails } from "@/lib/profile/details";
import type { SaveResult } from "@/lib/profile/store";
import { usernameProblem } from "@/lib/profile/username";

type ProfileFormProps = {
  /** What the fields start with. Left out for a new person, who is only asked for the first three. */
  start?: ProfileDetails;
  /** The words on the main button. */
  action: string;
  /** Keeps what was typed, or says why it was refused. See saveProfileDetails. */
  onSubmit: (typed: TypedProfileDetails) => Promise<SaveResult>;
  /** Called once the details are kept. */
  onSaved: (details: ProfileDetails) => void;
  /** A second, quieter choice beside the main button: "Cancel", or a way to skip. */
  children?: ReactNode;
};

/**
 * A username, a name and an optional line about the person. The welcome step and
 * "Edit profile" are both this form, and "Edit profile" also has pronouns, a link and
 * "Show my counts". The username is checked as it is typed, against
 * the same rules the server will use (lib/profile/username.ts).
 */
export function ProfileForm({ start, action, onSubmit, onSaved, children }: ProfileFormProps) {
  const [username, setUsername] = useState(start?.username ?? "");
  const [displayName, setDisplayName] = useState(start?.displayName ?? "");
  const [about, setAbout] = useState(start?.about ?? "");
  // A reason that only comes back when saving, such as a username someone else has.
  const [refused, setRefused] = useState("");
  const [saving, setSaving] = useState(false);
  const [pronouns, setPronouns] = useState(start?.pronouns ?? "");
  const [link, setLink] = useState(start?.link ?? "");
  // Said only once the person tries to save, because half an address is not a mistake yet.
  const [linkReason, setLinkReason] = useState<string | null>(null);
  const [showCounts, setShowCounts] = useState(start?.showCounts ?? true);
  const linkRef = useRef<HTMLInputElement>(null);
  const usernameId = useId();
  const usernameHelpId = useId();
  const nameId = useId();
  const nameHelpId = useId();
  const aboutId = useId();
  const aboutHelpId = useId();
  const pronounsId = useId();
  const linkId = useId();
  const linkHelpId = useId();
  const countsHelpId = useId();

  // Nothing typed is not a mistake yet, so it gets the plain rules and no reason.
  const reason = username === "" ? null : (usernameProblem(username) ?? (refused || null));
  const complete = username !== "" && reason === null && displayName.trim() !== "";

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!complete || saving) return;
    const problem = linkProblem(link);
    if (problem) {
      setLinkReason(problem);
      linkRef.current?.focus();
      return;
    }
    setSaving(true);
    const result = await onSubmit({ username, displayName, about, pronouns, link, showCounts });
    setSaving(false);
    if (result.ok) onSaved(result.details);
    else setRefused(result.reason);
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
              setRefused("");
            }}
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
          maxLength={PROFILE_ABOUT_MAX_CHARS}
          autoComplete="off"
          aria-describedby={aboutHelpId}
        />
        <p id={aboutHelpId} className="text-sm text-soft">
          One line. What you watch, or what you look for.
        </p>
      </div>

      {start && (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={pronounsId} className="text-sm font-semibold">
              Pronouns, if you want them
            </label>
            <TextInput
              id={pronounsId}
              value={pronouns}
              onChange={(event) => setPronouns(event.target.value)}
              maxLength={PRONOUNS_MAX_CHARS}
              autoComplete="off"
            />
          </div>

          <div className="grid gap-1.5">
            <label htmlFor={linkId} className="text-sm font-semibold">
              Link, if you want one
            </label>
            {/* Not type="url", which would refuse "example.com" before our own check could read it. */}
            <TextInput
              ref={linkRef}
              id={linkId}
              value={link}
              onChange={(event) => {
                setLink(event.target.value);
                setLinkReason(null);
              }}
              maxLength={PROFILE_LINK_MAX_CHARS}
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={linkReason !== null}
              aria-describedby={linkHelpId}
            />
            <p id={linkHelpId} aria-live="polite" className={`text-sm ${linkReason ? "text-ink" : "text-soft"}`}>
              {linkReason ?? "Somewhere you write, such as a blog."}
            </p>
          </div>

          <div>
            {/* The whole row is the label, so there is plenty to press. */}
            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
              <span className="text-sm font-semibold">Show my counts</span>
              <input
                type="checkbox"
                role="switch"
                checked={showCounts}
                onChange={(event) => setShowCounts(event.target.checked)}
                aria-describedby={countsHelpId}
                className={switchClass}
              />
            </label>
            <p id={countsHelpId} className="text-sm text-soft">
              How many films you have logged, and how many people you follow.
            </p>
          </div>
        </>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button type="submit" disabled={!complete || saving} aria-busy={saving}>
          {action}
        </Button>
        {children}
      </div>
    </form>
  );
}
