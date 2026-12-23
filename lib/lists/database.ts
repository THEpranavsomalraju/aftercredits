import "server-only";
import { and, count, eq, gt, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import { LISTS_API_PAGE_SIZE, LISTS_MAX } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { films, listFilms, lists } from "@/lib/db/schema";
import { filmRowsFor } from "@/lib/logs/films";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { FILM_COLUMNS, toFilmToSave } from "@/lib/saved/film-row";
import type { AccountList, ListChange, ListFilmNotSavedReason, ListFilms, NewAccountList } from "./wire";

// A person's own lists in the database. One row of lists is a list, and one row of list_films is a film in it.
//
// Every function takes the person's id first. It is the id requireUser() gave, never one the browser sent, and
// every statement here carries it. That is the whole permission check: a list that is someone else's is never
// found, and so it is answered exactly as a list nobody has.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/** A moment as the screens read it: "2026-12-22T19:30:00.000Z". Made by the database, so it is the same from every driver. */
const asMoment = (column: SQL | typeof lists.createdAt | typeof lists.updatedAt | typeof listFilms.addedAt) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const LIST_COLUMNS = {
  id: lists.id,
  name: lists.name,
  description: lists.description,
  ranked: lists.ranked,
  onlyMe: lists.onlyMe,
  createdAt: asMoment(lists.createdAt),
  updatedAt: asMoment(lists.updatedAt),
};

const ENTRY_COLUMNS = {
  listId: listFilms.listId,
  note: listFilms.note,
  addedAt: asMoment(listFilms.addedAt),
  ...FILM_COLUMNS,
};

/**
 * One person's lists in order of id, each with its films in the order the person put them. `which` narrows them
 * further, and can never widen them to another person's. At most `atMost` lists.
 */
async function readLists(database: DatabaseOrTransaction, userId: string, which: SQL | undefined, atMost: number): Promise<AccountList[]> {
  const rows = await database
    .select(LIST_COLUMNS)
    .from(lists)
    .where(and(eq(lists.userId, userId), which))
    .orderBy(lists.id)
    .limit(atMost);
  if (rows.length === 0) return [];

  const entries = await database
    .select(ENTRY_COLUMNS)
    .from(listFilms)
    .innerJoin(films, eq(films.id, listFilms.filmId))
    .where(inArray(listFilms.listId, rows.map((list) => list.id)))
    .orderBy(listFilms.listId, listFilms.position);

  return rows.map((list) => ({
    ...list,
    entries: entries
      .filter((entry) => entry.listId === list.id)
      .map((entry) => ({ film: toFilmToSave(entry), note: entry.note, addedAt: entry.addedAt })),
  }));
}

/** One of the person's lists, or undefined when they have no list with that id. */
async function readList(database: DatabaseOrTransaction, userId: string, listId: string): Promise<AccountList | undefined> {
  const [list] = await readLists(database, userId, eq(lists.id, listId), 1);
  return list;
}

/** The moment something says it was made, but never later than the server's own clock. */
function notInTheFuture(moment: string, now: Date): string {
  return Date.parse(moment) > now.getTime() ? now.toISOString() : moment;
}

/**
 * One page of the person's lists, LISTS_API_PAGE_SIZE of them in order of id, each with all its films.
 * `after` is the id of the last list of the page before. `next` is the id to pass for the page after this one,
 * or null when this was the last.
 */
export async function listLists(userId: string, after?: string): Promise<{ lists: AccountList[]; next: string | null }> {
  // One more than a page, only to learn whether another page follows.
  const found = await readLists(getDatabase(), userId, after === undefined ? undefined : gt(lists.id, after), LISTS_API_PAGE_SIZE + 1);
  const page = found.slice(0, LISTS_API_PAGE_SIZE);
  return { lists: page, next: found.length > page.length ? page[page.length - 1].id : null };
}

/**
 * What came of making a list. `made` is false when the person has a list with that id already: the list that was
 * there comes back, untouched, so sending a list again after no answer is safe.
 * "taken" is an id that is someone else's list, and "full" is a person with LISTS_MAX lists.
 */
export type AddedList = { list: AccountList; made: boolean } | "taken" | "full";

/** Makes a list for the person, and gives it back as the database saved it. A new list is always only theirs to read. */
export async function addList(userId: string, list: NewAccountList): Promise<AddedList> {
  return getDatabase().transaction(async (transaction) => {
    await ensureProfileRow(userId, transaction);
    // Held, so two of this person's new lists never count the lists at the same moment and both fit under the limit.
    await holdPerson(transaction, userId);

    const there = await readList(transaction, userId, list.id);
    if (there) return { list: there, made: false };

    const [{ held }] = await transaction.select({ held: count() }).from(lists).where(eq(lists.userId, userId));
    if (held >= LISTS_MAX) return "full";

    const createdAt = list.createdAt === undefined ? undefined : notInTheFuture(list.createdAt, new Date());
    await transaction
      .insert(lists)
      .values({
        id: list.id,
        userId,
        name: list.name,
        description: list.description,
        ranked: list.ranked,
        onlyMe: true,
        createdAt,
      })
      // The id is someone else's list. Nothing is written, and nothing of theirs is read.
      .onConflictDoNothing({ target: lists.id });

    const made = await readList(transaction, userId, list.id);
    return made ? { list: made, made: true } : "taken";
  });
}

/** Changes a list's name, description or ranking, or who can read it. Gives the list as saved, or null when the person has no such list. */
export async function changeList(userId: string, listId: string, change: ListChange): Promise<AccountList | null> {
  return getDatabase().transaction(async (transaction) => {
    const [changed] = await transaction
      .update(lists)
      // A part that was not sent is undefined, and is left as it is.
      .set({ name: change.name, description: change.description, ranked: change.ranked, onlyMe: change.onlyMe, updatedAt: sql`now()` })
      .where(and(eq(lists.id, listId), eq(lists.userId, userId)))
      .returning({ id: lists.id });
    if (!changed) return null;
    return (await readList(transaction, userId, listId)) ?? null;
  });
}

/** Deletes a list, and its films with it. Gives the list's id, or null when the person has no such list. */
export async function removeList(userId: string, listId: string): Promise<string | null> {
  const [removed] = await getDatabase()
    .delete(lists)
    .where(and(eq(lists.id, listId), eq(lists.userId, userId)))
    .returning({ id: lists.id });
  return removed ? removed.id : null;
}

/** What came of setting a list's films: the list as saved, and each film that was left out with the reason. */
export type SavedListFilms = { list: AccountList; notSaved: { tmdbId: number; reason: ListFilmNotSavedReason }[] };

/**
 * Makes a list hold exactly the films given, in that order, with their notes, in one transaction. Adding a film,
 * removing one, a note and a new order are all this one write, so a list can never end with a gap or two films
 * in one place. Gives null when the person has no such list, and then nothing is written.
 *
 * A film that could not be loaded is left out and named in `notSaved`. A film already in the list keeps the
 * moment it was added. When two of these arrive together for one list, the later one wins.
 */
export async function setListFilms(userId: string, listId: string, sent: ListFilms["films"]): Promise<SavedListFilms | null> {
  const mine = and(eq(lists.id, listId), eq(lists.userId, userId));

  // First, so that a list that is not the person's is refused before any film is fetched for it.
  const [found] = await getDatabase().select({ id: lists.id }).from(lists).where(mine);
  if (!found) return null;

  // Before the transaction, because the films we do not have are fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor(sent.map((film) => film.tmdbId));

  return getDatabase().transaction(async (transaction) => {
    // Held until the end, so two writes of one list happen one after the other, and it cannot be deleted meanwhile.
    const [held] = await transaction.select({ id: lists.id }).from(lists).where(mine).for("update");
    if (!held) return null;

    const now = new Date();
    const notSaved: SavedListFilms["notSaved"] = [];
    const kept: { filmId: string; note: string; addedAt: string | undefined }[] = [];
    for (const film of sent) {
      const filmId = filmRows.rows.get(film.tmdbId);
      if (filmId === undefined) {
        notSaved.push({ tmdbId: film.tmdbId, reason: filmRows.unavailable.has(film.tmdbId) ? "film-unavailable" : "film-not-found" });
      } else {
        kept.push({ filmId, note: film.note, addedAt: film.addedAt === undefined ? undefined : notInTheFuture(film.addedAt, now) });
      }
    }

    const inThisList = eq(listFilms.listId, listId);
    await transaction.delete(listFilms).where(
      kept.length === 0
        ? inThisList
        : and(
            inThisList,
            notInArray(
              listFilms.filmId,
              kept.map((film) => film.filmId),
            ),
          ),
    );
    if (kept.length > 0) {
      // One statement, so the rule that two films never share a place is checked once every film has its new place.
      await transaction
        .insert(listFilms)
        .values(kept.map((film, position) => ({ listId, filmId: film.filmId, position, note: film.note, addedAt: film.addedAt })))
        .onConflictDoUpdate({
          target: [listFilms.listId, listFilms.filmId],
          // A film that was in the list keeps the moment it was added.
          set: { position: sql`excluded.position`, note: sql`excluded.note` },
        });
    }
    await transaction.update(lists).set({ updatedAt: sql`now()` }).where(mine);

    const list = await readList(transaction, userId, listId);
    return list ? { list, notSaved } : null;
  });
}
