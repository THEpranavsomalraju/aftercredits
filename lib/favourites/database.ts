import "server-only";
import { and, eq, notInArray, sql, type SQL } from "drizzle-orm";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { favourites, films, profiles } from "@/lib/db/schema";
import { filmRowsFor } from "@/lib/logs/films";
import { PERSON_IS_PUBLIC, personCanBeReadBy } from "@/lib/people/readable";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { FILM_COLUMNS, toFilmToSave } from "@/lib/saved/film-row";
import type { Favourite } from "./model";
import type { SavedFavouritesAnswer } from "./wire";

// Favourites in the database. One row of favourites is one film at the top of a person's profile.
//
// Every function takes the person's id first. It is the id requireUser() gave, never one the browser sent, and
// every statement here carries it. That is the whole permission check: nothing here can change another person's.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/** One person's favourites, in the order they chose. `which` narrows them further. The profiles row in the query is theirs. */
async function readFavourites(database: DatabaseOrTransaction, userId: string, which?: SQL): Promise<Favourite[]> {
  const rows = await database
    .select(FILM_COLUMNS)
    .from(favourites)
    .innerJoin(films, eq(films.id, favourites.filmId))
    .innerJoin(profiles, eq(profiles.id, favourites.userId))
    .where(and(eq(favourites.userId, userId), which))
    .orderBy(favourites.position);
  return rows.map(toFilmToSave);
}

/** The person's own favourites, in order. At most FAVOURITES_MAX films, so it is one read. */
export async function listFavourites(userId: string): Promise<Favourite[]> {
  return readFavourites(getDatabase(), userId);
}

/**
 * Makes the person's favourites exactly the films given, in that order, in one transaction. Adding a film,
 * removing one and a new order are all this one write, so the row can never end with a gap or two films in one
 * place. The answer is read back from the database.
 *
 * A film that could not be loaded is left out and named in `notSaved`. A film that stays keeps the moment it
 * became a favourite. When two of these arrive together, the later one wins.
 */
export async function setFavourites(userId: string, tmdbIds: number[]): Promise<SavedFavouritesAnswer> {
  // Before the transaction, because the films we do not have are fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor(tmdbIds);

  const notSaved: SavedFavouritesAnswer["notSaved"] = [];
  const kept: string[] = [];
  for (const tmdbId of tmdbIds) {
    const filmId = filmRows.rows.get(tmdbId);
    if (filmId === undefined) notSaved.push({ tmdbId, reason: filmRows.unavailable.has(tmdbId) ? "film-unavailable" : "film-not-found" });
    else kept.push(filmId);
  }

  return getDatabase().transaction(async (transaction) => {
    // The row is made only when a film is really kept, so a write of nothing leaves nothing behind.
    if (kept.length > 0) await ensureProfileRow(userId, transaction);
    // Held, so two writes of one person's favourites happen one after the other.
    await holdPerson(transaction, userId);

    const mine = eq(favourites.userId, userId);
    await transaction.delete(favourites).where(kept.length === 0 ? mine : and(mine, notInArray(favourites.filmId, kept)));
    if (kept.length > 0) {
      // One statement, so the rule that two films never share a place is checked once every film has its new place.
      await transaction
        .insert(favourites)
        .values(kept.map((filmId, position) => ({ userId, filmId, position })))
        .onConflictDoUpdate({ target: [favourites.userId, favourites.filmId], set: { position: sql`excluded.position` } });
    }

    return { favourites: await readFavourites(transaction, userId), notSaved };
  });
}

/**
 * The favourites a person shows on their profile, for a reader. The person is named by username. Favourites are
 * part of the profile, so any signed-in person the profile may be shown to reads them (personCanBeReadBy).
 * Null when the reader may not be shown that person at all: nobody has the username, or a block joins the two.
 * No account id is in the answer.
 */
export async function favouritesOf(username: string, readerId: string): Promise<Favourite[] | null> {
  const database = getDatabase();
  const readable = personCanBeReadBy(readerId);
  const [person] = await database
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), readable));
  if (!person) return null;
  // The rule is asked again with the favourites, so a block made between the two reads gives none of them.
  return readFavourites(database, person.id, readable);
}

/**
 * The favourites a person shows on their profile, for a visitor who is not signed in (#297). It takes no reader,
 * because there is none: favourites are part of the profile's public parts (PERSON_IS_PUBLIC). Null when nobody
 * has the username. No account id is in the answer.
 */
export async function favouritesForVisitors(username: string): Promise<Favourite[] | null> {
  const database = getDatabase();
  const [person] = await database
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(sql`lower(${profiles.username})`, username.toLowerCase()), PERSON_IS_PUBLIC));
  if (!person) return null;
  return readFavourites(database, person.id, PERSON_IS_PUBLIC);
}
