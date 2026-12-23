import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { blocks, profiles } from "@/lib/db/schema";

/**
 * THE ONE PLACE THAT DECIDES WHETHER ONE PERSON MAY BE SHOWN TO ANOTHER: they have chosen a username, and no
 * block joins the two in either direction. `readerId` is the person asking, and the profiles row in the query
 * is the other person's. Following, a person's public lists and their favourites all filter on this.
 *
 * A block answers exactly like a person who does not exist, so nobody can learn from this that they were blocked.
 */
export function personCanBeReadBy(readerId: string): SQL<boolean> {
  return sql<boolean>`(
    ${profiles.username} is not null
    and not exists (
      select 1 from ${blocks}
      where (${blocks.blockerId} = ${readerId} and ${blocks.blockedId} = ${profiles.id})
        or (${blocks.blockerId} = ${profiles.id} and ${blocks.blockedId} = ${readerId})
    )
  )`;
}

/** The same rule as personCanBeReadBy, for a person already read. `blocked` is true when a block joins the two in either direction. */
export function canPersonBeRead(person: { username: string | null; blocked: boolean }): boolean {
  return person.username !== null && !person.blocked;
}
