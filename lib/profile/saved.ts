import "server-only";
import { eq, isNull } from "drizzle-orm";
import { RANDOM_USERNAME_MAX_TRIES } from "@/lib/config";
import { getDatabase, isAlreadyTaken, type DatabaseOrTransaction, type Transaction } from "@/lib/db";
import { profiles } from "@/lib/db/schema";
import type { ProfileDetails } from "./details";
import { profileLinkSchema } from "./link";
import { displayNameFrom, randomUsername } from "./random-username";

// Profiles in the database. Every function takes the id that requireUser() or Supabase gave, never one the browser sent.
// They throw when the database cannot be reached. The caller decides what the person is told.

/** The unique index that ignores capitals. It decides who gets a username. */
const USERNAME_INDEX = "profiles_username_key";

const PROFILE_COLUMNS = {
  username: profiles.username,
  displayName: profiles.displayName,
  about: profiles.about,
  link: profiles.link,
  pronouns: profiles.pronouns,
  showCounts: profiles.showCounts,
};

/** A row as a profile, or null when the person has no username yet. */
function toProfile(row: Pick<typeof profiles.$inferSelect, keyof typeof PROFILE_COLUMNS>): ProfileDetails | null {
  if (row.username === null) return null;
  return {
    username: row.username,
    displayName: row.displayName ?? displayNameFrom(row.username),
    about: row.about ?? "",
    // People can press this one, so a link that got into the table some other way is checked again.
    link: profileLinkSchema.catch("").parse(row.link),
    pronouns: row.pronouns ?? "",
    showCounts: row.showCounts,
  };
}

/** The person's profile, or null when they have no username yet. Makes their row the first time they sign in. */
export async function openProfile(userId: string): Promise<ProfileDetails | null> {
  const [row] = await getDatabase().select(PROFILE_COLUMNS).from(profiles).where(eq(profiles.id, userId));
  if (row) return toProfile(row);

  await ensureProfileRow(userId);
  return null;
}

/**
 * True when the person has a username. A person with no row yet has none. Unlike openProfile this makes no row,
 * because the sign-in gate (proxy.ts) asks it before a page is drawn.
 */
export async function hasUsername(userId: string): Promise<boolean> {
  const [row] = await getDatabase().select({ username: profiles.username }).from(profiles).where(eq(profiles.id, userId));
  return row !== undefined && row.username !== null;
}

/**
 * Makes the person's row when it is missing. Everything a person owns points at it, so a write for someone who
 * has not opened a page yet calls this first, inside its own transaction.
 */
export async function ensureProfileRow(userId: string, database: DatabaseOrTransaction = getDatabase()): Promise<void> {
  // Two requests can arrive at once for a new person. The second finds the row already there, which is fine.
  await database.insert(profiles).values({ id: userId }).onConflictDoNothing({ target: profiles.id });
}

/**
 * Holds the person's profile row until the transaction ends. A write that must count what the person already has
 * (their logs, the films they saved, the people they follow) starts here, so two of one person's writes never run
 * at the same moment. That is what makes a limit true when two requests arrive together: the second waits, and
 * then counts the first.
 *
 * "No key update" is the weakest hold that still makes the second wait. A plain "for update" would also make
 * every other table's foreign-key check on this person wait (someone following them, a report), and those have
 * nothing to do with what the person is writing.
 */
export async function holdPerson(transaction: Transaction, userId: string): Promise<void> {
  await transaction.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, userId)).for("no key update");
}

/**
 * Saves the person's profile and gives back what the database now holds. "taken" means someone else has the
 * username, and nothing was saved. The unique index decides that, so two people who send one name at the same
 * moment never both get it.
 */
export async function saveProfile(userId: string, details: ProfileDetails): Promise<ProfileDetails | null | "taken"> {
  try {
    const [saved] = await getDatabase()
      .insert(profiles)
      // Each column is named, because Drizzle quietly leaves out a key that has no column.
      .values({
        id: userId,
        username: details.username,
        displayName: details.displayName,
        about: details.about,
        link: details.link,
        pronouns: details.pronouns,
        showCounts: details.showCounts,
      })
      .onConflictDoUpdate({
        target: profiles.id,
        set: {
          username: details.username,
          displayName: details.displayName,
          about: details.about,
          link: details.link,
          pronouns: details.pronouns,
          showCounts: details.showCounts,
        },
      })
      .returning(PROFILE_COLUMNS);
    return toProfile(saved);
  } catch (error) {
    if (isAlreadyTaken(error, USERNAME_INDEX)) return "taken";
    throw error;
  }
}

/** Gives a person a random username, and a name made from it. Someone who already has a username keeps it. */
export async function giveRandomUsername(userId: string): Promise<ProfileDetails | null> {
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
      return row ? toProfile(row) : await openProfile(userId);
    } catch (error) {
      if (!isAlreadyTaken(error, USERNAME_INDEX)) throw error;
    }
  }
  throw new Error("Every random username that was tried is taken.");
}
