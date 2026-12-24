import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured, getDatabase, logDatabaseFailure } from "@/lib/db";
import { profiles } from "@/lib/db/schema";

// Whether a person hides their profile from visitors without an account (#321), in the database. Every function
// takes the id that requireUser() gave, never one the browser sent, so a person can only read and change their
// own. What the column does to a visitor's reads is PERSON_IS_PUBLIC in lib/people/readable.ts.
// They throw when the database cannot be reached. The caller decides what the person is told.

/** True when the person turned the switch on. A person with no row yet has not. */
export async function isHiddenFromVisitors(userId: string): Promise<boolean> {
  const [row] = await getDatabase().select({ hiddenFromVisitors: profiles.hiddenFromVisitors }).from(profiles).where(eq(profiles.id, userId));
  return row?.hiddenFromVisitors ?? false;
}

/**
 * Turns the switch on or off for one person and gives back what the database now holds. It writes this one
 * column of this one person's row, and makes the row for a person who has none yet.
 */
export async function setHiddenFromVisitors(userId: string, hidden: boolean): Promise<boolean> {
  const [saved] = await getDatabase()
    .insert(profiles)
    // Each column is named, because Drizzle quietly leaves out a key that has no column.
    .values({ id: userId, hiddenFromVisitors: hidden })
    .onConflictDoUpdate({ target: profiles.id, set: { hiddenFromVisitors: hidden } })
    .returning({ hiddenFromVisitors: profiles.hiddenFromVisitors });
  return saved.hiddenFromVisitors;
}

/**
 * The same read, for whoever opened the page. Null when there is no switch to draw: on a copy of the site with
 * no database, which has no public pages, when nobody is signed in, and when the database does not answer.
 */
export const getMyHiddenFromVisitors = cache(async (): Promise<boolean | null> => {
  if (!databaseConfigured()) return null;
  // Next.js can draw a page before anybody opens it. It never goes past this line then, so who is reading is
  // only ever asked for a person who opened the page.
  await connection();
  const user = await requireUser();
  if (user instanceof Response) return null;
  try {
    return await isHiddenFromVisitors(user.id);
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
});
