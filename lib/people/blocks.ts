import "server-only";
import { and, count, desc, eq, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { BLOCKS_MAX } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { blocks, follows, profiles } from "@/lib/db/schema";
import { displayNameFrom } from "@/lib/profile/random-username";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { personCanBeReadBy } from "./readable";
import type { Blocked } from "./wire";

// Who a person has blocked, in the database. One row of blocks is one person blocking another. What a block
// hides is not decided here: every read of another person asks personCanBeReadBy (lib/people/readable.ts), and
// a film's reviews ask mayRead (lib/reviews/saved.ts).
//
// Every function takes the id of the person who blocks first. It is the id requireUser() gave, never one the
// browser sent, and every statement here carries it. The other person is named by username, the only name for a
// person that a browser knows. The row keeps their id, so a person who changes their username stays blocked,
// and is listed and unblocked under the new one.
//
// WHO A PERSON HAS BLOCKED IS THEIRS ALONE TO READ. Nothing here answers "who blocked this person", in a list, as
// a number or as a yes or no, and nothing may be added that does. A person who was blocked is answered exactly
// as they would be if the other account did not exist.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

const BLOCKED_COLUMNS = {
  username: profiles.username,
  displayName: profiles.displayName,
  // Made by the database, so it is the same from every driver.
  since: sql<string>`to_char(${blocks.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
};

/** The people one person has blocked, newest block first. `which` narrows them further, and can never widen them to another person's. */
async function readBlocks(database: DatabaseOrTransaction, userId: string, which?: SQL): Promise<Blocked[]> {
  const rows = await database
    .select(BLOCKED_COLUMNS)
    .from(blocks)
    .innerJoin(profiles, eq(profiles.id, blocks.blockedId))
    .where(and(eq(blocks.blockerId, userId), which))
    // The username breaks a tie, so two blocks made in one moment always come in the same order.
    .orderBy(desc(blocks.createdAt), profiles.username);
  return rows.flatMap((row) =>
    row.username === null ? [] : [{ username: row.username, displayName: row.displayName ?? displayNameFrom(row.username), since: row.since }],
  );
}

/** Everyone the person has blocked, newest block first. At most BLOCKS_MAX people, so it is one read. */
export async function listBlocks(userId: string): Promise<Blocked[]> {
  return readBlocks(getDatabase(), userId);
}

/**
 * What came of blocking one person. `made` is false when they were blocked already: the row that was there comes
 * back, untouched, so sending a block again after no answer is safe.
 * "not-found" is a username nobody has, or a person who has blocked the asker: the two are never told apart.
 * "yourself" is the person's own username, and "full" is someone who has blocked BLOCKS_MAX people.
 */
export type BlockOutcome = { blocked: Blocked; made: boolean } | "not-found" | "yourself" | "full";

/**
 * Makes the person block whoever has this username, and gives the block back as the database saved it. Any
 * follow between the two, in either direction, ends in the same transaction.
 */
export async function block(userId: string, username: string): Promise<BlockOutcome> {
  return getDatabase().transaction(async (transaction) => {
    const [them] = await transaction
      .select({ id: profiles.id })
      .from(profiles)
      // A username is kept in small letters, and the unique index on it is what finds the row.
      .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), isNotNull(profiles.username)))
      // Held lightly until the transaction ends, so an account deleted at this very moment waits for the block,
      // and then takes the block with it.
      .for("key share");
    if (!them) return "not-found";
    if (them.id === userId) return "yourself";

    await ensureProfileRow(userId, transaction);
    // Both people are held, always in the same order, so two blocks between the same two people take turns and
    // never wait on each other. A follow holds the person who follows (lib/people/follows.ts), so a follow made
    // at this very moment either ends here or finds the block and is refused.
    for (const id of [userId, them.id].sort()) await holdPerson(transaction, id);

    const mine = eq(blocks.blockerId, userId);
    const [there] = await transaction.select({ blockedId: blocks.blockedId }).from(blocks).where(and(mine, eq(blocks.blockedId, them.id)));
    if (!there) {
      // Someone who has blocked the asker is nobody to them, here as everywhere else.
      const [theirs] = await transaction
        .select({ blockerId: blocks.blockerId })
        .from(blocks)
        .where(and(eq(blocks.blockerId, them.id), eq(blocks.blockedId, userId)));
      if (theirs) return "not-found";

      const [{ held }] = await transaction.select({ held: count() }).from(blocks).where(mine);
      if (held >= BLOCKS_MAX) return "full";
      // Each column is named, because Drizzle quietly leaves out a key that has no column.
      await transaction.insert(blocks).values({ blockerId: userId, blockedId: them.id });
    }

    // Neither follows the other from here on. Asked again on a second send, so it is true whenever a block is.
    await transaction
      .delete(follows)
      .where(
        or(
          and(eq(follows.followerId, userId), eq(follows.followeeId, them.id)),
          and(eq(follows.followerId, them.id), eq(follows.followeeId, userId)),
        ),
      );

    const [blocked] = await readBlocks(transaction, userId, eq(blocks.blockedId, them.id));
    return { blocked, made: !there };
  });
}

/**
 * Takes back the person's block of whoever has this username, and gives the username as it is kept. A person
 * who was not blocked gives the same answer, so an unblock with no answer can be sent again.
 *
 * Null is a username nobody has, or a person who has blocked the asker and whom the asker has not: the two are
 * never told apart. "yourself" is the person's own username. Only the asker's own row is ever removed: a block
 * the other person made stays exactly as it was.
 */
export async function unblock(userId: string, username: string): Promise<string | "yourself" | null> {
  const database = getDatabase();
  const [them] = await database
    .select({ id: profiles.id, username: profiles.username, readable: personCanBeReadBy(userId) })
    .from(profiles)
    .where(eq(sql`lower(${profiles.username})`, username.toLowerCase()));
  if (!them || them.username === null) return null;
  if (them.id === userId) return "yourself";

  const [removed] = await database
    .delete(blocks)
    .where(and(eq(blocks.blockerId, userId), eq(blocks.blockedId, them.id)))
    .returning({ blockedId: blocks.blockedId });
  // With no block of the asker's own, `readable` says only whether they have blocked the asker.
  return removed || them.readable ? them.username : null;
}
