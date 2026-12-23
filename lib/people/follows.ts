import "server-only";
import { and, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { FOLLOWS_MAX } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { blocks, follows, profiles } from "@/lib/db/schema";
import { displayNameFrom } from "@/lib/profile/random-username";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";

// Who a person follows, in the database. One row of follows is one person following another.
//
// Every function takes the id of the person who follows first. It is the id requireUser() gave, never one the
// browser sent, and every statement here carries it. The other person is named by username, the only name for a
// person that a browser knows.
//
// WHO A PERSON FOLLOWS IS THEIRS ALONE TO READ. Nothing here answers "who follows this person", in a list or as a
// number, and nothing may be added that does: nobody on this site is ranked by followers (docs/PROJECT.md).
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/** A person someone follows, as a screen shows them. */
export type Followed = {
  username: string;
  displayName: string;
  /** When the follow was made, as a full date and time: "2026-12-22T19:30:00.000Z". */
  since: string;
};

/**
 * THE ONE PLACE THAT DECIDES WHO CAN BE FOLLOWED, AND WHO SHOWS AMONG THE PEOPLE SOMEONE FOLLOWS: a person who has
 * chosen a username, where no block joins the two in either direction. `readerId` is the person who follows, and
 * the profiles row in the query is the other person's.
 *
 * A block answers exactly like a person who does not exist, so nobody can learn from this that they were blocked.
 */
function canBeFollowedBy(readerId: string): SQL {
  return sql`(
    ${profiles.username} is not null
    and not exists (
      select 1 from ${blocks}
      where (${blocks.blockerId} = ${readerId} and ${blocks.blockedId} = ${profiles.id})
        or (${blocks.blockerId} = ${profiles.id} and ${blocks.blockedId} = ${readerId})
    )
  )`;
}

const FOLLOWED_COLUMNS = {
  username: profiles.username,
  displayName: profiles.displayName,
  // Made by the database, so it is the same from every driver.
  since: sql<string>`to_char(${follows.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
};

/** The people one person follows, newest follow first. `which` narrows them further, and can never widen them to another person's. */
async function readFollowing(database: DatabaseOrTransaction, userId: string, which?: SQL): Promise<Followed[]> {
  const rows = await database
    .select(FOLLOWED_COLUMNS)
    .from(follows)
    .innerJoin(profiles, eq(profiles.id, follows.followeeId))
    .where(and(eq(follows.followerId, userId), canBeFollowedBy(userId), which))
    // The username breaks a tie, so two follows made in one moment always come in the same order.
    .orderBy(desc(follows.createdAt), profiles.username);
  return rows.flatMap((row) =>
    row.username === null ? [] : [{ username: row.username, displayName: row.displayName ?? displayNameFrom(row.username), since: row.since }],
  );
}

/** Everyone the person follows, newest follow first. At most FOLLOWS_MAX people, so it is one read. */
export async function listFollowing(userId: string): Promise<Followed[]> {
  return readFollowing(getDatabase(), userId);
}

/**
 * What came of following one person. `made` is false when they were followed already: the row that was there
 * comes back, untouched, so sending a follow again after no answer is safe.
 * "not-found" is a username nobody has, or a person a block stands between: the two are never told apart.
 * "yourself" is the person's own username, and "full" is someone who follows FOLLOWS_MAX people.
 */
export type FollowOutcome = { followed: Followed; made: boolean } | "not-found" | "yourself" | "full";

/** Makes the person follow whoever has this username, and gives the follow back as the database saved it. */
export async function follow(userId: string, username: string): Promise<FollowOutcome> {
  return getDatabase().transaction(async (transaction) => {
    const [them] = await transaction
      .select({ id: profiles.id })
      .from(profiles)
      // A username is kept in small letters, and the unique index on it is what finds the row.
      .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), canBeFollowedBy(userId)))
      // Held lightly until the transaction ends, so an account deleted at this very moment waits for the follow,
      // and then takes the follow with it. Nothing else of theirs waits for this.
      .for("key share");
    if (!them) return "not-found";
    if (them.id === userId) return "yourself";

    await ensureProfileRow(userId, transaction);
    // Held, so two of this person's follows never count at the same moment and both fit under the limit.
    await holdPerson(transaction, userId);

    const mine = eq(follows.followerId, userId);
    const thisPerson = and(mine, eq(follows.followeeId, them.id));
    const [there] = await transaction.select({ followeeId: follows.followeeId }).from(follows).where(thisPerson);
    if (!there) {
      const [{ held }] = await transaction.select({ held: count() }).from(follows).where(mine);
      if (held >= FOLLOWS_MAX) return "full";
      await transaction.insert(follows).values({ followerId: userId, followeeId: them.id });
    }

    const [followed] = await readFollowing(transaction, userId, eq(follows.followeeId, them.id));
    return { followed, made: !there };
  });
}

/**
 * Stops the person following whoever has this username. Gives the username as it is kept, or null when nobody has
 * it or the person was not following them. A block does not stand in the way of this: a follow made before the
 * block can always be taken back.
 */
export async function unfollow(userId: string, username: string): Promise<string | null> {
  const database = getDatabase();
  const them = database
    .select({ id: profiles.id })
    .from(profiles)
    .where(eq(sql`lower(${profiles.username})`, username.toLowerCase()));
  const [removed] = await database
    .delete(follows)
    .where(and(eq(follows.followerId, userId), inArray(follows.followeeId, them)))
    .returning({ followeeId: follows.followeeId });
  return removed ? username.toLowerCase() : null;
}
