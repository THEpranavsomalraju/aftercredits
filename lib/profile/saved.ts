import "server-only";
import { eq, isNull } from "drizzle-orm";
import { RANDOM_USERNAME_MAX_TRIES } from "@/lib/config";
import { getDatabase, isAlreadyTaken } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import type { ProfileDetails } from "./details";
import { checkLink } from "./link";
import { displayNameFrom, randomUsername } from "./random-username";

// Profiles in the database. Every function takes the id that requireUser() or Supabase gave, never one the browser sent.
// They throw when the database cannot be reached. The caller decides what the person is told.

/** The unique index that ignores capitals. It decides who gets a username. */
const USERNAME_INDEX = "profiles_username_key";

/** The columns that make a profile, for reading rows and for getting back the row a write saved. */
const PROFILE_COLUMNS = {
  username: profiles.username,
  displayName: profiles.displayName,
  about: profiles.about,
  link: profiles.link,
  pronouns: profiles.pronouns,
  showCounts: profiles.showCounts,
};

type ProfileRow = Pick<typeof profiles.$inferSelect, keyof typeof PROFILE_COLUMNS>;

/** A row as a profile, or null when the person has no username yet. */
function toProfile(row: ProfileRow): ProfileDetails | null {
  if (row.username === null) return null;
  // People can press this one, so a link that got into the table some other way is checked again.
  const link = checkLink(row.link ?? "");
  return {
    username: row.username,
    displayName: row.displayName ?? displayNameFrom(row.username),
    about: row.about ?? "",
    link: link.ok ? link.link : "",
    pronouns: row.pronouns ?? "",
    showCounts: row.showCounts,
  };
}

/**
 * The person's profile, or null when they have no username yet.
 * The first time someone signs in, this makes their row.
 */
export async function openProfile(userId: string): Promise<ProfileDetails | null> {
  const [row] = await getDatabase().select(PROFILE_COLUMNS).from(profiles).where(eq(profiles.id, userId));
  if (row) return toProfile(row);

  // Two pages can open at once for a new person. The second finds the row already there, which is fine.
  await getDatabase().insert(profiles).values({ id: userId }).onConflictDoNothing({ target: profiles.id });
  return null;
}

/**
 * Saves the person's profile and gives back what the database now holds. "taken" means someone else has the
 * username, and nothing was saved.
 *
 * The username is not looked up first. Two people can send the same name at the same moment, and both would be
 * told it is free. The database's unique index lets one of them have it and refuses the other.
 */
export async function saveProfile(userId: string, details: ProfileDetails): Promise<ProfileDetails | "taken"> {
  // Each column is named, because Drizzle quietly leaves out a key that has no column.
  // "satisfies" stops the build when a profile gains a field that is not saved here.
  const row = {
    id: userId,
    username: details.username,
    displayName: details.displayName,
    about: details.about,
    link: details.link,
    pronouns: details.pronouns,
    showCounts: details.showCounts,
  } satisfies Record<"id" | keyof ProfileDetails, unknown>;

  try {
    const [savedRow] = await getDatabase()
      .insert(profiles)
      .values(row)
      .onConflictDoUpdate({ target: profiles.id, set: row })
      .returning(PROFILE_COLUMNS);
    const saved = toProfile(savedRow);
    if (!saved) throw new Error("The profile was saved without its username.");
    return saved;
  } catch (error) {
    if (isAlreadyTaken(error, USERNAME_INDEX)) return "taken";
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
    const displayName = displayNameFrom(username);
    try {
      const [row] = await getDatabase()
        .insert(profiles)
        .values({ id: userId, username, displayName })
        .onConflictDoUpdate({ target: profiles.id, set: { username, displayName }, setWhere: isNull(profiles.username) })
        .returning(PROFILE_COLUMNS);
      // No row comes back when they already had a username, so theirs is read instead.
      const profile = row ? toProfile(row) : await openProfile(userId);
      if (profile) return profile;
    } catch (error) {
      if (!isAlreadyTaken(error, USERNAME_INDEX)) throw error;
    }
  }
  throw new Error("Every random username that was tried is taken.");
}
