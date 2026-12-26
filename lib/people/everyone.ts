import "server-only";
import { and, desc, ne, sql } from "drizzle-orm";
import { EVERYONE_PAGE_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { follows, profiles } from "@/lib/db/schema";
import { PICTURE_OF_PERSON } from "@/lib/profile/picture-saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { personCanBeReadBy } from "./readable";
import type { FoundPerson } from "./shown";

// Everyone on Halation, as one reader may be shown them (#367): the list on the People page.
//
// WHO IS LISTED IS DECIDED EXACTLY AS THE SEARCH FOR A PERSON DECIDES IT (lib/people/search.ts). The statement
// carries personCanBeReadBy (lib/people/readable.ts), so a person with no username and a person a block stands
// between, in either direction, are never listed, and nothing says they were left out. The reader is never
// listed either. Nothing is read first and filtered after.
//
// THE NEWEST ACCOUNT COMES FIRST, AND THAT IS THE ONLY ORDER. Nothing about who follows a person, how many do,
// or how much they logged or wrote is read here. Only a name and a username leave: never an email, an account
// id or the day a person joined.
//
// Pages are counted, as the search counts them. While someone reads, a person who joins moves everyone one place
// down, so the page drops anyone it already shows. A person who leaves moves everyone one place up, and one
// person can then be missed until the page is opened again.

/**
 * One page of everyone `readerId` may be shown, the newest account first, and whether there are more.
 * `page` counts from 1. `size` is how many people a page holds: the People page asks for a few, and the list
 * of everyone for EVERYONE_PAGE_SIZE.
 */
export async function everyoneFor(readerId: string, page = 1, size = EVERYONE_PAGE_SIZE): Promise<{ people: FoundPerson[]; more: boolean }> {
  const rows = await getDatabase()
    .select({
      username: profiles.username,
      displayName: profiles.displayName,
      picture: PICTURE_OF_PERSON,
      // The reader's own follow, and never anyone else's.
      following: sql<boolean>`exists (
        select 1 from ${follows} where ${follows.followerId} = ${readerId} and ${follows.followeeId} = ${profiles.id}
      )`,
    })
    .from(profiles)
    .where(and(personCanBeReadBy(readerId), ne(profiles.id, readerId)))
    // Two accounts made in the same moment keep one order between them on every page.
    .orderBy(desc(profiles.createdAt), desc(profiles.id))
    // One more than a page holds. It says whether there is a next page, and is not given out.
    .limit(size + 1)
    .offset((page - 1) * size);

  return {
    people: rows.slice(0, size).flatMap((row) =>
      row.username === null ? [] : [{ username: row.username, displayName: row.displayName ?? displayNameFrom(row.username), ...(row.picture && { picture: row.picture }), following: row.following }],
    ),
    more: rows.length > size,
  };
}
