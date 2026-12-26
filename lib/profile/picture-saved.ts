import "server-only";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { profilePictures, profiles } from "@/lib/db/schema";
import { PERSON_IS_PUBLIC, personCanBeReadBy } from "@/lib/people/readable";
import type { KeptPicture } from "./picture";

// Profile pictures in the database (#371). A write takes the id that requireUser() gave, never one the browser
// sent, so a person can only save and remove their own.
//
// WHO IS SENT A PICTURE FOLLOWS THE REST OF THE PROFILE, by the same two rules every other read of a person
// carries (lib/people/readable.ts): a signed-in reader gets it unless a block stands between the two, and a
// visitor who is not signed in gets it unless the person hid their page from visitors. A refusal is no row,
// exactly as for a person with no picture, so nobody learns from it that they were blocked.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/**
 * The name of a person's picture, for any query that reads a person: add `picture: PICTURE_OF_PERSON` beside
 * their username. Null when they have none. The profiles row in the query is theirs. It names the picture and
 * hands out nothing: whether the reader then gets the bytes is decided again when they ask for them.
 */
export const PICTURE_OF_PERSON = sql<string | null>`(
  select ${profilePictures.version} from ${profilePictures} where ${profilePictures.personId} = ${profiles.id}
)`;

const KEPT = { image: profilePictures.image, version: profilePictures.version };

/** A row as the picture it holds. The two database drivers give bytes in different kinds of array. */
const toKept = (row: { image: Uint8Array; version: string }): KeptPicture => ({ image: Buffer.from(row.image), version: row.version });

/** The name of the person's own picture, or null when they have none. */
export async function myPictureVersion(userId: string): Promise<string | null> {
  const [row] = await getDatabase().select({ version: profilePictures.version }).from(profilePictures).where(eq(profilePictures.personId, userId));
  return row?.version ?? null;
}

/** The person's own picture, or null when they have none. */
export async function myPicture(userId: string): Promise<KeptPicture | null> {
  const [row] = await getDatabase().select(KEPT).from(profilePictures).where(eq(profilePictures.personId, userId));
  return row ? toKept(row) : null;
}

/**
 * Saves a person's picture in place of any they had, and gives back the name the database now holds. It makes
 * the person's profile row first when they have none yet: a new person can add a picture before a username.
 */
export async function savePicture(userId: string, picture: KeptPicture): Promise<string> {
  return getDatabase().transaction(async (transaction) => {
    await transaction.insert(profiles).values({ id: userId }).onConflictDoNothing({ target: profiles.id });
    const [saved] = await transaction
      .insert(profilePictures)
      // Each column is named, because Drizzle quietly leaves out a key that has no column.
      .values({ personId: userId, image: picture.image, version: picture.version })
      .onConflictDoUpdate({ target: profilePictures.personId, set: { image: picture.image, version: picture.version, updatedAt: sql`now()` } })
      .returning({ version: profilePictures.version });
    return saved.version;
  });
}

/** Deletes a person's picture. True when there was one. Their initial is drawn from then on. */
export async function removePicture(userId: string): Promise<boolean> {
  const removed = await getDatabase().delete(profilePictures).where(eq(profilePictures.personId, userId)).returning({ personId: profilePictures.personId });
  return removed.length > 0;
}

/** The picture of whoever has this username, when `which` lets the reader be shown that person. */
async function pictureWhere(username: string, which: SQL): Promise<KeptPicture | null> {
  const [row] = await getDatabase()
    .select(KEPT)
    .from(profilePictures)
    .innerJoin(profiles, eq(profiles.id, profilePictures.personId))
    .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), which));
  return row ? toKept(row) : null;
}

/**
 * A person's picture for a signed-in reader, or null: for a person with no picture, a username nobody has, and
 * a person a block stands between, in either direction. Nothing tells these apart.
 */
export function pictureFor(readerId: string, username: string): Promise<KeptPicture | null> {
  return pictureWhere(username, personCanBeReadBy(readerId));
}

/**
 * A person's picture for a visitor who is not signed in, or null: for a person with no picture, a username
 * nobody has, and a person who hid their page from visitors. It takes nobody's id, because there is nobody.
 */
export function pictureForVisitors(username: string): Promise<KeptPicture | null> {
  return pictureWhere(username, PERSON_IS_PUBLIC);
}

/**
 * Deletes the picture of whoever has this username, for an admin (lib/admin). Null when nobody has the username,
 * and otherwise their account's id and whether there was a picture to delete. Nothing here checks who is asking: the route does.
 */
export async function removePictureOf(username: string): Promise<{ person: string; removed: boolean } | null> {
  const [person] = await getDatabase()
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(sql`lower(${profiles.username})`, username.toLowerCase()));
  if (!person) return null;
  return { person: person.id, removed: await removePicture(person.id) };
}
