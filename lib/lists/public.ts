import "server-only";
import { and, eq, gt, inArray, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { LISTS_API_PAGE_SIZE, LISTS_MAX } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, listFilms, lists, profiles } from "@/lib/db/schema";
import { canPersonBeRead, PERSON_IS_PUBLIC, personCanBeReadBy } from "@/lib/people/readable";
import { displayNameFrom } from "@/lib/profile/random-username";
import { FILM_COLUMNS, toFilmToSave } from "@/lib/saved/film-row";
import type { PublicList } from "./wire";

// Lists as another person may read them. Everything a person can learn about a list that is not their own comes
// through this file, and through the one rule at its top.
//
// A LIST A READER MAY NOT READ IS NEVER FOUND HERE. It is answered exactly as a list nobody has, so nobody can
// learn that it exists. No answer names its owner by account id: a person is named by username.

/**
 * THE ONE PLACE THAT DECIDES WHICH LISTS ARE PUBLIC TO A READER. A list, its films and their notes can be read
 * by another person when its owner said so (not "only me"), the owner has a username, and no block joins the two
 * in either direction. In SQL here and in TypeScript just below, and a test checks that the two never disagree.
 * The profiles row in the query is the owner's.
 */
export function listIsPublicTo(readerId: string): SQL<boolean> {
  return sql<boolean>`(not ${lists.onlyMe} and ${personCanBeReadBy(readerId)})`;
}

/** The same rule as listIsPublicTo, for a list already read. `blocked` is true when a block joins reader and owner in either direction. */
export function isListPublic(list: { onlyMe: boolean; ownerUsername: string | null; blocked: boolean }): boolean {
  return !list.onlyMe && canPersonBeRead({ username: list.ownerUsername, blocked: list.blocked });
}

/** A list a reader may read: it is their own, or it is public to them. */
function mayRead(readerId: string): SQL | undefined {
  return or(eq(lists.userId, readerId), listIsPublicTo(readerId));
}

const asMoment = (column: typeof lists.createdAt | typeof lists.updatedAt | typeof listFilms.addedAt) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * EVERYTHING ABOUT A LIST THAT ANOTHER PERSON IS EVER GIVEN. A fixed set, chosen by hand: a new column on lists
 * reaches nobody else until it is added here. The owner's account id is read only to say whether the list is the
 * reader's own, and is never put in an answer.
 */
const PUBLIC_LIST_COLUMNS = {
  id: lists.id,
  name: lists.name,
  description: lists.description,
  ranked: lists.ranked,
  createdAt: asMoment(lists.createdAt),
  updatedAt: asMoment(lists.updatedAt),
  ownerId: lists.userId,
  ownerUsername: profiles.username,
  ownerDisplayName: profiles.displayName,
};

/**
 * The lists that pass `which` and `may`, in order of id, each with its films. `may` is the rule for who is
 * asking: mayRead for a signed-in reader, LIST_IS_PUBLIC_TO_VISITORS for a visitor. `readerId` is null for a
 * visitor, and no list is theirs.
 */
async function readLists(may: SQL | undefined, readerId: string | null, which: SQL | undefined, atMost: number): Promise<PublicList[]> {
  const database = getDatabase();
  const rows = await database
    .select(PUBLIC_LIST_COLUMNS)
    .from(lists)
    .innerJoin(profiles, eq(profiles.id, lists.userId))
    .where(and(which, may))
    .orderBy(lists.id)
    .limit(atMost);
  if (rows.length === 0) return [];

  // The rule is asked again here, so a list made "only me" between the two reads gives none of its films or notes.
  const entries = await database
    .select({ listId: listFilms.listId, note: listFilms.note, addedAt: asMoment(listFilms.addedAt), ...FILM_COLUMNS })
    .from(listFilms)
    .innerJoin(lists, eq(lists.id, listFilms.listId))
    .innerJoin(profiles, eq(profiles.id, lists.userId))
    .innerJoin(films, eq(films.id, listFilms.filmId))
    .where(and(inArray(listFilms.listId, rows.map((list) => list.id)), may))
    .orderBy(listFilms.listId, listFilms.position);

  return rows.map(({ ownerId, ownerUsername, ownerDisplayName, ...list }) => ({
    ...list,
    // A person with no username can only be the reader, reading their own list.
    by: ownerUsername === null ? null : { username: ownerUsername, displayName: ownerDisplayName ?? displayNameFrom(ownerUsername) },
    yours: readerId !== null && ownerId === readerId,
    entries: entries
      .filter((entry) => entry.listId === list.id)
      .map((entry) => ({ film: toFilmToSave(entry), note: entry.note, addedAt: entry.addedAt })),
  }));
}

/** The lists that pass `which`, in order of id, each with its films, as the reader may be given them. */
function readPublicLists(readerId: string, which: SQL | undefined, atMost: number): Promise<PublicList[]> {
  return readLists(mayRead(readerId), readerId, which, atMost);
}

/**
 * One list, for a reader: their own, or one that is public to them. Null for anything else, and a list the
 * reader may not read is null exactly as a list nobody has.
 */
export async function listFor(listId: string, readerId: string): Promise<PublicList | null> {
  const [list] = await readPublicLists(readerId, eq(lists.id, listId), 1);
  return list ?? null;
}

/**
 * One list on the profile of the person a username names (/@username/lists/<id>), for a reader who is not that
 * person. Null for everything else, and nothing tells these apart: an id no list has, text that could never be
 * an id, a list that is "only me", a list whose owner the reader may not be shown, the reader's own list, and a
 * list that belongs to somebody other than the person named.
 */
export async function listOfPerson(username: string, listId: string, readerId: string): Promise<PublicList | null> {
  // A list in the account is kept by a uuid. Anything else is no list, and is never sent to the database.
  if (!z.uuid().safeParse(listId).success) return null;
  const list = await listFor(listId, readerId);
  return list && !list.yours && list.by?.username === username.toLowerCase() ? list : null;
}

/**
 * One page of the lists a person shows to this reader, LISTS_API_PAGE_SIZE of them in order of id, each with its
 * films. The person is named by username. Null when the reader may not be shown that person at all: nobody has
 * the username, or a block joins the two. A person whose lists are all "only me" gives no lists, exactly as a
 * person who made none.
 *
 * Only public lists are here, also when a person asks for their own: it is what others are shown.
 */
export async function publicListsOf(username: string, readerId: string, after?: string): Promise<{ lists: PublicList[]; next: string | null } | null> {
  const [person] = await getDatabase()
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), personCanBeReadBy(readerId)));
  if (!person) return null;

  const theirs = and(eq(lists.userId, person.id), listIsPublicTo(readerId), after === undefined ? undefined : gt(lists.id, after));
  // One more than a page, only to learn whether another page follows.
  const found = await readPublicLists(readerId, theirs, LISTS_API_PAGE_SIZE + 1);
  const page = found.slice(0, LISTS_API_PAGE_SIZE);
  return { lists: page, next: found.length > page.length ? page[page.length - 1].id : null };
}

// For a visitor who is not signed in (#297). These take no reader, because there is none.

/**
 * THE ONE PLACE THAT DECIDES WHICH LISTS A VISITOR WHO IS NOT SIGNED IN MAY READ: its owner said so (not "only
 * me") and the owner may be shown to visitors (PERSON_IS_PUBLIC). No block can apply: a visitor has no account.
 * The profiles row in the query is the owner's.
 */
const LIST_IS_PUBLIC_TO_VISITORS = sql<boolean>`(not ${lists.onlyMe} and ${PERSON_IS_PUBLIC})`;

/**
 * Every list a person lets others read, for their public page, each with its films. A person has at most
 * LISTS_MAX lists, so it is one read. Null when nobody has the username. A person whose lists are all "only me"
 * gives none, exactly as a person who made none.
 */
export async function listsForVisitors(username: string): Promise<PublicList[] | null> {
  const [person] = await getDatabase()
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), PERSON_IS_PUBLIC));
  if (!person) return null;
  return readLists(LIST_IS_PUBLIC_TO_VISITORS, null, eq(lists.userId, person.id), LISTS_MAX);
}

/**
 * One public list on the page of the person a username names (/@username/lists/<id>), for a visitor. Null for
 * everything else, and nothing tells these apart: an id no list has, text that could never be an id, a list
 * that is "only me", and a list that belongs to somebody other than the person named.
 */
export async function listForVisitors(username: string, listId: string): Promise<PublicList | null> {
  // A list in the account is kept by a uuid. Anything else is no list, and is never sent to the database.
  if (!z.uuid().safeParse(listId).success) return null;
  const [list] = await readLists(LIST_IS_PUBLIC_TO_VISITORS, null, eq(lists.id, listId), 1);
  return list && list.by?.username === username.toLowerCase() ? list : null;
}
