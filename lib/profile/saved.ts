import "server-only";
import { eq, isNull } from "drizzle-orm";
import { RANDOM_USERNAME_MAX_TRIES } from "@/lib/config";
import { getDatabase, isAlreadyTaken } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import type { ProfileDetails } from "./details";
import { displayNameFrom, randomUsername } from "./random-username";

// Profiles in the database. Every function takes the id that requireUser() or Supabase gave, never one the browser sent.
// They throw when the database cannot be reached. The caller decides what the person is told.

/**
 * The person's profile, or null when they have no username yet.
 * The first time someone signs in, this makes their row.
 */
export async function openProfile(userId: string): Promise<ProfileDetails | null> {
  const [row] = await getDatabase()
    .select({ username: profiles.username, displayName: profiles.displayName, about: profiles.about })
    .from(profiles)
    .where(eq(profiles.id, userId));

  if (!row) {
    // Two pages can open at once for a new person. The second finds the row already there, which is fine.
    await getDatabase().insert(profiles).values({ id: userId }).onConflictDoNothing({ target: profiles.id });
    return null;
  }
  if (row.username === null) return null;
  return { username: row.username, displayName: row.displayName ?? displayNameFrom(row.username), about: row.about ?? "" };
}

/**
 * Saves the person's profile. "taken" means someone else has the username, and nothing was saved.
 *
 * The username is not looked up first. Two people can send the same name at the same moment, and both would be
 * told it is free. The database's unique index lets one of them have it and refuses the other.
 */
export async function saveProfile(userId: string, details: ProfileDetails): Promise<"saved" | "taken"> {
  try {
    await getDatabase()
      .insert(profiles)
      .values({ id: userId, ...details })
      .onConflictDoUpdate({ target: profiles.id, set: details });
    return "saved";
  } catch (error) {
    if (isAlreadyTaken(error)) return "taken";
    throw error;
  }
}

/**
 * Gives a person who skipped the welcome step a random username, and a name made from it.
 * Someone who already has a username keeps it, so pressing skip twice, or in two tabs, changes nothing.
 */
export async function giveRandomUsername(userId: string): Promise<ProfileDetails> {
  for (let tried = 0; tried < RANDOM_USERNAME_MAX_TRIES; tried++) {
    // The first try is the plain pair of words. Once a name was taken, a number goes on the end.
    const username = randomUsername({ withNumber: tried > 0 });
    const given = { username, displayName: displayNameFrom(username) };
    try {
      await getDatabase()
        .insert(profiles)
        .values({ id: userId, ...given })
        .onConflictDoUpdate({ target: profiles.id, set: given, setWhere: isNull(profiles.username) });
    } catch (error) {
      if (isAlreadyTaken(error)) continue;
      throw error;
    }
    const profile = await openProfile(userId);
    if (profile) return profile;
  }
  throw new Error("Every random username that was tried is taken.");
}
