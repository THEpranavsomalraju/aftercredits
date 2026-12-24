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

/**
 * THE ONE PLACE THAT DECIDES WHETHER A PERSON MAY BE SHOWN TO A VISITOR WHO IS NOT SIGNED IN (#297): they have
 * chosen a username. The profiles row in the query is theirs. It takes nobody's id, because there is nobody.
 *
 * A BLOCK CANNOT APPLY HERE. A block joins two accounts, and a visitor has none: a person someone blocked can
 * sign out and read the same public parts anyone can. What a block does keep from them is everything that needs
 * an account: the whole log, "You and them", their card and following.
 *
 * A PERSON CAN KEEP THEIR PAGE FROM VISITORS (#321): the switch on the Account page sets
 * `profiles.hidden_from_visitors`, and a person who turned it on is not public. Because every read for a visitor
 * carries this rule, their page, favourites and lists all answer exactly as for a username nobody has. Only
 * visitors are kept out: personCanBeReadBy above never reads the column, so a signed-in reader sees what they
 * always did.
 */
export const PERSON_IS_PUBLIC = sql<boolean>`(${profiles.username} is not null and not ${profiles.hiddenFromVisitors})`;
