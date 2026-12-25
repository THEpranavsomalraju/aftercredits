import "server-only";
import { eq } from "drizzle-orm";
import { cache } from "react";
import { connection } from "next/server";
import { requireUser } from "@/lib/auth/session";
import { databaseConfigured, getDatabase, logDatabaseFailure } from "@/lib/db";
import { imports } from "@/lib/db/schema";

// Whether a person has ever imported, as their account says it. The profile puts the way in to an import first
// until they have, and last from then on (see lib/import/place.ts).

/**
 * True when the account has a row for an import by this person. An import leaves one before its first write, with
 * what it is about to add (keepImportRecord in lib/import/record-database.ts), or the first time a log of its is
 * saved (saveBatch in lib/logs/saved.ts). Undoing the import does not take the row away.
 * `userId` is the id requireUser() gave, never one the browser sent.
 */
export async function hasRecordedImport(userId: string): Promise<boolean> {
  const found = await getDatabase().select({ id: imports.id }).from(imports).where(eq(imports.userId, userId)).limit(1);
  return found.length > 0;
}

/**
 * The same, for whoever opened the page. Null when the account cannot say: on a copy of the site with no
 * database, when nobody is signed in, and when the database does not answer. The browser's own record of its
 * imports decides then. The profile asks in two places, and the account is asked once.
 */
export const getMyImportRecorded = cache(async (): Promise<boolean | null> => {
  if (!databaseConfigured()) return null;
  // Next.js can draw a page before anybody opens it. It never goes past this line then, so who is reading is
  // only ever asked for a person who opened the page.
  await connection();
  const user = await requireUser();
  if (user instanceof Response) return null;
  try {
    return await hasRecordedImport(user.id);
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
});
