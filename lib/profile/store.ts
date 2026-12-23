import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseProfileDetails, profileDetailsSchema, type ProfileDetails } from "./details";
import { isUsernameTaken, USERNAME_REASONS } from "./username";

/**
 * Where a person's username, name and about line are kept: this browser, on the same kind of
 * store as "Want to watch" and Lists. So for now a profile is only on the device it was made on.
 * When the profiles table exists (#58), point this at the API. No screen changes.
 * Null means no profile has been set up.
 */
export type ProfileStore = Store<ProfileDetails | null>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const PROFILE_KEY = "profile:v1";

/** A store that keeps the profile in this browser. Everything read back is checked (see parseProfileDetails). */
export function createProfileStore(): ProfileStore {
  return createBrowserStore<ProfileDetails | null>(PROFILE_KEY, parseProfileDetails, null);
}

/** The store every screen uses. */
export const profileStore: ProfileStore = createProfileStore();

/** What came of trying to keep a profile: kept, or the reason it was refused, in words for the person. */
export type SaveResult = { ok: true; details: ProfileDetails } | { ok: false; reason: string };

/**
 * Checks what was typed and keeps it. Nothing is kept when a rule is broken or the username is taken.
 * A person keeping the username they already have is never told it is taken.
 */
export async function saveProfileDetails(typed: unknown, store: ProfileStore = profileStore): Promise<SaveResult> {
  const checked = profileDetailsSchema.safeParse(typed);
  if (!checked.success) return { ok: false, reason: checked.error.issues[0].message };

  const current = store.read()?.username;
  if (checked.data.username !== current && (await isUsernameTaken(checked.data.username))) {
    return { ok: false, reason: USERNAME_REASONS.taken };
  }

  store.write(checked.data);
  return { ok: true, details: checked.data };
}
