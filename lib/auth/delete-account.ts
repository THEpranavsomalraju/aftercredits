import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { pgSchema, uuid } from "drizzle-orm/pg-core";
import { z } from "zod";
import { getDatabase } from "@/lib/db";
import { profiles } from "@/lib/db/schema";

/** Supabase's own table of accounts. It is not one of ours, so it is here and not in lib/db/schema.ts. */
const accounts = pgSchema("auth").table("users", { id: uuid().primaryKey() });

/**
 * What the person sends to delete their account: their username, typed out. Tidied like any username, but not held
 * to the rules for a new one, so an account stays deletable when those rules change.
 */
export const deleteAccountSchema = z.object({ username: z.string().trim().toLowerCase().min(1) });

/**
 * Deletes a person's account, and gives false when the username is not theirs. `userId` is the id requireUser() gave.
 *
 * The username is checked in the same statement. It also protects a second person: a tab that still shows one
 * person's profile sends that person's username, so it cannot delete whoever signed in on this browser since.
 *
 * Everything the person owns goes with the account, in this one statement, through "on delete cascade" in
 * db/migrations. So all of it is deleted, or nothing is. A new table that holds something of a person's needs the
 * same rule.
 */
export async function deleteAccount(userId: string, username: string): Promise<boolean> {
  const theirs = getDatabase()
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(sql`lower(${profiles.username})`, username));
  const deleted = await getDatabase()
    .delete(accounts)
    .where(and(eq(accounts.id, userId), inArray(accounts.id, theirs)))
    .returning({ id: accounts.id });
  return deleted.length > 0;
}
