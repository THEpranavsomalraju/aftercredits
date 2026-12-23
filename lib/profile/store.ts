import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseProfileDetails, type ProfileDetails } from "./details";

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const PROFILE_KEY = "profile:v1";

/**
 * A profile kept in this browser only, for a copy of the site with no database. Null means none has been set up.
 * Screens do not read it themselves: lib/profile/use-profile.ts knows where the profile lives.
 */
export function createProfileStore(): Store<ProfileDetails | null> {
  return createBrowserStore<ProfileDetails | null>(PROFILE_KEY, parseProfileDetails, null);
}
