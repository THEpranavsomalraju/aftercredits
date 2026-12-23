import { z } from "zod";
import { APP_NAME, USERNAME_MAX_CHARS, USERNAME_MIN_CHARS } from "@/lib/config";

// The rules for a username, in one place. The welcome step checks with them as the person
// types, and the server will check with the same schema when profiles are saved (#58).

/**
 * Names nobody can take. A username will be part of a person's address, so it must never
 * be mistaken for one of the site's own pages, or for someone who speaks for the site.
 * Write them in lower case. Add a name here when a new top-level page is added under app/.
 */
export const RESERVED_USERNAMES: ReadonlySet<string> = new Set([
  // The site's own pages.
  "api",
  "auth",
  "crew",
  "dev",
  "films",
  "home",
  "import",
  "join",
  "lists",
  "people",
  "profile",
  "promises",
  "reviews",
  "settings",
  "try",
  "welcome",
  // Words that sound like the site speaking.
  APP_NAME.toLowerCase(),
  "about",
  "admin",
  "administrator",
  "everyone",
  "help",
  "moderator",
  "official",
  "staff",
  "support",
  "team",
]);

/** What a refused username is told. Plain reasons, because the person reads them as they type. */
export const USERNAME_REASONS = {
  empty: "Choose a username.",
  letters: "Use only lowercase letters, numbers and underscores.",
  short: `Use at least ${USERNAME_MIN_CHARS} characters.`,
  long: `Use ${USERNAME_MAX_CHARS} characters or fewer.`,
  reserved: "That name is kept for the site. Choose another.",
  taken: "That username is taken. Choose another.",
} as const;

/**
 * A username as it is kept: lowercase letters, numbers and underscores, between
 * USERNAME_MIN_CHARS and USERNAME_MAX_CHARS long, and not a reserved name.
 * Capital letters and spaces at either end are tidied, not refused, so "Mara_K " is "mara_k".
 * Each step runs only when the one before it passed, so a person sees one reason at a time.
 */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.string().min(1, USERNAME_REASONS.empty))
  .pipe(z.string().regex(/^[a-z0-9_]+$/, USERNAME_REASONS.letters))
  .pipe(z.string().min(USERNAME_MIN_CHARS, USERNAME_REASONS.short).max(USERNAME_MAX_CHARS, USERNAME_REASONS.long))
  .pipe(z.string().refine((name) => !RESERVED_USERNAMES.has(name), USERNAME_REASONS.reserved));

/** Why a username is refused, in words for the person, or null when it is fine. */
export function usernameProblem(typed: string): string | null {
  const checked = usernameSchema.safeParse(typed);
  return checked.success ? null : checked.error.issues[0].message;
}

/**
 * Whether someone else already has this username.
 *
 * THIS IS THE ONE PLACE #58 FILLS IN. Profiles are kept in the browser for now, so there is
 * nobody else to clash with and the answer is always "free". When the profiles table exists,
 * ask the server here. The screens already wait for the answer and show the "taken" reason.
 */
export async function isUsernameTaken(username: string): Promise<boolean> {
  void username;
  return false;
}
