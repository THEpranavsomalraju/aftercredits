import "server-only";
import { and, ne, or, sql } from "drizzle-orm";
import { PEOPLE_SEARCH_PAGE_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { follows, profiles } from "@/lib/db/schema";
import { PICTURE_OF_PERSON } from "@/lib/profile/picture-saved";
import { displayNameFrom } from "@/lib/profile/random-username";
import { personCanBeReadBy } from "./readable";
import type { FoundPerson, PeopleSearch } from "./shown";

// The search for a person, by the start of their username or the start of a word of their name (#290).
//
// THE STATEMENT CARRIES personCanBeReadBy (lib/people/readable.ts), so a person with no username and a person a
// block stands between, in either direction, are never found, and nothing says they were left out. The reader
// is never found either. Nothing is read first and filtered after.
//
// PEOPLE COME IN ALPHABETICAL ORDER AND NO OTHER. Nothing about who follows a person, how many do, or how much
// they logged or wrote is read here, so nothing of the kind can put one person above another.
//
// It reads the whole of profiles: neither the start of a username nor a word inside a name has an index it can
// use (docs/LATER.md). profiles has one short row a person.

/** The text with the three marks LIKE reads as its own written out plainly, so "100%" finds only "100%". */
function likeText(text: string): string {
  return text.toLowerCase().replace(/[\\%_]/g, (mark) => `\\${mark}`);
}

/**
 * One page of the people a search finds, PEOPLE_SEARCH_PAGE_SIZE at a time, and whether there are more.
 * `page` counts from 1. Capitals do not matter. With `usernamesOnly` (an "@" was typed in front) names are not
 * looked at.
 *
 * The one person whose username is exactly what was typed comes first. Everyone else is in alphabetical order,
 * by name and then by username.
 */
export async function findPeople(readerId: string, asked: PeopleSearch, page = 1): Promise<{ people: FoundPerson[]; more: boolean }> {
  const text = likeText(asked.text);
  const username = sql`lower(${profiles.username})`;
  const name = sql`lower(${profiles.displayName})`;
  const usernameStarts = sql`${username} like ${`${text}%`} escape '\\'`;
  // The start of the name, or of any word after a space in it. A person who typed no name is shown their username
  // as words ("Grainy Projector 42", displayNameFrom), so there a word starts after each "_".
  const aWordStarts = sql`(
    ${name} like ${`${text}%`} escape '\\' or ${name} like ${`% ${text}%`} escape '\\'
    or (${profiles.displayName} is null and ${username} like ${`%\\_${text}%`} escape '\\')
  )`;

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
    .where(and(personCanBeReadBy(readerId), ne(profiles.id, readerId), asked.usernamesOnly ? usernameStarts : or(usernameStarts, aWordStarts)))
    .orderBy(sql`(${username} = ${asked.text.toLowerCase()}) desc`, sql`lower(coalesce(${profiles.displayName}, ${profiles.username}))`, profiles.username)
    // One more than a page holds. It says whether there is a next page, and is not given out.
    .limit(PEOPLE_SEARCH_PAGE_SIZE + 1)
    .offset((page - 1) * PEOPLE_SEARCH_PAGE_SIZE);

  return {
    people: rows.slice(0, PEOPLE_SEARCH_PAGE_SIZE).flatMap((row) =>
      row.username === null ? [] : [{ username: row.username, displayName: row.displayName ?? displayNameFrom(row.username), ...(row.picture && { picture: row.picture }), following: row.following }],
    ),
    more: rows.length > PEOPLE_SEARCH_PAGE_SIZE,
  };
}
