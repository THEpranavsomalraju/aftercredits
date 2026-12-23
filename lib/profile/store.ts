import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseProfileDetails, type ProfileDetails } from "./details";

/**
 * A profile kept in this browser only, on the same kind of store as "Want to watch" and Lists. Used where the
 * site has no database, and to fill in the form for a person who set up their profile before there was one.
 * Screens do not read it themselves. They ask lib/profile/my-profile.ts, which knows where the profile lives.
 * Null means no profile has been set up in this browser.
 */
export type ProfileStore = Store<ProfileDetails | null>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const PROFILE_KEY = "profile:v1";

/** A store that keeps the profile in this browser. Everything read back is checked (see parseProfileDetails). */
export function createProfileStore(): ProfileStore {
  return createBrowserStore<ProfileDetails | null>(PROFILE_KEY, parseProfileDetails, null);
}
