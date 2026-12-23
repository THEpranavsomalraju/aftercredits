import "server-only";
import { and, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { SAVED_FILMS_MAX, SAVED_TITLE_MAX_CHARS, TMDB_POSTER_SIZE } from "@/lib/config";
import { getDatabase, type DatabaseOrTransaction } from "@/lib/db";
import { films, savedFilms } from "@/lib/db/schema";
import { filmRowsFor } from "@/lib/logs/films";
import { ensureProfileRow, holdPerson } from "@/lib/profile/saved";
import { tmdbImageUrl } from "@/lib/tmdb/client";
import { idWithoutPage, type SavedFilm } from "./model";
import type { NotSavedReason, SavedBatch, SavedBatchAnswer } from "./wire";

// "Want to watch" in the database. One row of saved_films is one film a person saved to watch later.
//
// Every function takes the person's id first. It is the id requireUser() gave, never one the browser sent, and
// every statement here carries it. That is the whole permission check, and there is no other reader:
// NOTHING HERE MAY EVER TAKE ANOTHER PERSON'S ID TO READ WHAT THEY SAVED. Want to watch is private to its owner.
//
// They throw when the database cannot be reached. The caller decides what the person is told.

/** What a saved film on the wire is built from: when it was saved, and what its film's row says. */
const SAVED_COLUMNS = {
  // As the screens read a moment: "2026-12-22T19:30:00.000Z". Made by the database, so it is the same from every driver.
  savedAt: sql<string>`to_char(${savedFilms.savedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
  filmRowId: films.id,
  tmdbId: films.tmdbId,
  title: films.title,
  year: films.year,
  runtime: films.runtime,
  releaseDate: films.releaseDate,
  posterPath: films.posterPath,
  accentHex: films.accentHex,
};

type SavedRow = Pick<typeof films.$inferSelect, "tmdbId" | "title" | "year" | "runtime" | "releaseDate" | "posterPath" | "accentHex"> & {
  savedAt: string;
  filmRowId: string;
};

/** The only shape of color a saved film may carry (savedFilmSchema in lib/saved/model.ts). */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * A row as the saved film the screens draw (SavedFilm in lib/saved/model.ts). What the film's row does not have is
 * left out, exactly as the browser keeps a saved film. Every film here has a row, so every one has a page.
 */
function toSavedFilm(row: SavedRow): SavedFilm {
  return {
    // The browser knows a film by its TMDB id. A made-up film has none, so it goes by its row.
    filmId: row.tmdbId === null ? row.filmRowId : idWithoutPage(row.tmdbId),
    savedAt: row.savedAt,
    title: row.title.slice(0, SAVED_TITLE_MAX_CHARS),
    inCatalogue: true,
    ...(row.year !== null && { year: row.year }),
    ...(row.runtime !== null && row.runtime > 0 && { runtime: row.runtime }),
    ...(row.releaseDate !== null && { releaseDate: row.releaseDate }),
    ...(row.posterPath && { poster: tmdbImageUrl(row.posterPath, TMDB_POSTER_SIZE) }),
    ...(row.accentHex && HEX_COLOR.test(row.accentHex) && { accent: row.accentHex }),
    ...(row.tmdbId !== null && { tmdbId: row.tmdbId }),
  };
}

/** One person's saved films, newest saved first. `which` narrows them further, and can never widen them to another person's. */
async function readSaved(database: DatabaseOrTransaction, userId: string, which?: SQL): Promise<SavedFilm[]> {
  const rows = await database
    .select(SAVED_COLUMNS)
    .from(savedFilms)
    .innerJoin(films, eq(films.id, savedFilms.filmId))
    .where(and(eq(savedFilms.userId, userId), which))
    // The film's row breaks a tie, so two films saved in one moment always come in the same order.
    .orderBy(desc(savedFilms.savedAt), films.id);
  return rows.map(toSavedFilm);
}

/** Everything the person has under "Want to watch", newest saved first. At most SAVED_FILMS_MAX films, so it is one read. */
export async function listSavedFilms(userId: string): Promise<SavedFilm[]> {
  return readSaved(getDatabase(), userId);
}

/** A film to save: TMDB's id for it, and the moment it was saved when it was saved somewhere else first. */
export type FilmToSaveForLater = {
  tmdbId: number;
  /** Left out for a film saved just now, so the database gives it its own clock's moment. */
  savedAt?: string;
};

/**
 * What came of saving one film. `made` is false when the film was saved already: the row that was there comes
 * back, untouched, so sending a film again after no answer is safe.
 * "full" is a list at SAVED_FILMS_MAX, "film-not-found" is a film TMDB does not have, and "film-unavailable" is a
 * film that could not be loaded from TMDB just now.
 */
export type AddedSavedFilm = { film: SavedFilm; made: boolean } | "full" | "film-not-found" | "film-unavailable";

/** The moment a film says it was saved, but never later than the server's own clock. */
function notInTheFuture(savedAt: string, now: Date): string {
  return Date.parse(savedAt) > now.getTime() ? now.toISOString() : savedAt;
}

/** Puts one film under the person's "Want to watch", and gives it back as the database saved it. */
export async function addSavedFilm(userId: string, film: FilmToSaveForLater): Promise<AddedSavedFilm> {
  // Before the transaction, because a film we do not have is fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor([film.tmdbId]);
  const filmId = filmRows.rows.get(film.tmdbId);
  // Nothing of the person's is written without a film: not even a profile row.
  if (filmId === undefined) return filmRows.unavailable.has(film.tmdbId) ? "film-unavailable" : "film-not-found";

  return getDatabase().transaction(async (transaction) => {
    await ensureProfileRow(userId, transaction);
    // Held, so two of this person's saves never count the list at the same moment and both fit under the limit.
    await holdPerson(transaction, userId);

    const mine = eq(savedFilms.userId, userId);
    const thisFilm = and(mine, eq(savedFilms.filmId, filmId));
    const [there] = await transaction.select({ filmId: savedFilms.filmId }).from(savedFilms).where(thisFilm);
    if (!there) {
      const [{ held }] = await transaction.select({ held: count() }).from(savedFilms).where(mine);
      if (held >= SAVED_FILMS_MAX) return "full";
      await transaction.insert(savedFilms).values({
        userId,
        filmId,
        savedAt: film.savedAt === undefined ? undefined : notInTheFuture(film.savedAt, new Date()),
      });
    }

    const [saved] = await readSaved(transaction, userId, eq(savedFilms.filmId, filmId));
    return { film: saved, made: !there };
  });
}

/**
 * Takes one film off the person's "Want to watch". Gives the film's TMDB id, or null when it was not on their
 * list. It never asks TMDB: a film we have no row for cannot have been saved.
 */
export async function removeSavedFilm(userId: string, tmdbId: number): Promise<number | null> {
  const database = getDatabase();
  const [removed] = await database
    .delete(savedFilms)
    .where(
      and(
        eq(savedFilms.userId, userId),
        inArray(savedFilms.filmId, database.select({ id: films.id }).from(films).where(eq(films.tmdbId, tmdbId))),
      ),
    )
    .returning({ filmId: savedFilms.filmId });
  return removed ? tmdbId : null;
}

/**
 * Saves a batch for one person in one transaction: first the films it takes off, then the films it adds, so a
 * batch that takes films off makes room for the ones it adds.
 *
 * One film that cannot be saved does not stop the rest. It is named in `notSaved` with the reason, and everything
 * else is saved. A film to add that was saved already comes back in `saved` as the row that was there, untouched.
 * `saved` is read back from the database, so it is what was saved and not what was sent.
 */
export async function saveSavedBatch(userId: string, batch: SavedBatch): Promise<SavedBatchAnswer> {
  // Before the transaction, because the films we do not have are fetched from TMDB, and nobody is held while that waits.
  const filmRows = await filmRowsFor(batch.add.map((film) => film.tmdbId));

  return getDatabase().transaction(async (transaction) => {
    // The row is made only when a film may really be added, so a batch of nothing but refusals leaves nothing behind.
    if (batch.add.some((film) => filmRows.rows.has(film.tmdbId))) await ensureProfileRow(userId, transaction);
    await holdPerson(transaction, userId);
    const mine = eq(savedFilms.userId, userId);
    const notSaved: { tmdbId: number; reason: NotSavedReason }[] = [];

    // The films to take off, where they are on this person's list. A film we have no row for was never saved.
    const toRemove =
      batch.remove.length === 0
        ? []
        : await transaction
            .select({ filmId: films.id, tmdbId: films.tmdbId })
            .from(savedFilms)
            .innerJoin(films, eq(films.id, savedFilms.filmId))
            .where(and(mine, inArray(films.tmdbId, batch.remove)));
    if (toRemove.length > 0) {
      await transaction.delete(savedFilms).where(and(mine, inArray(savedFilms.filmId, toRemove.map((film) => film.filmId))));
    }
    const removed = batch.remove.filter((tmdbId) => toRemove.some((film) => film.tmdbId === tmdbId));
    for (const tmdbId of batch.remove) {
      if (!removed.includes(tmdbId)) notSaved.push({ tmdbId, reason: "not-found" });
    }

    // Counted after the removals, so what a batch takes off makes room for what it adds.
    const held = await transaction.select({ filmId: savedFilms.filmId }).from(savedFilms).where(mine);
    const there = new Set(held.map((film) => film.filmId));
    let room = SAVED_FILMS_MAX - there.size;

    const now = new Date();
    const toAdd: { filmId: string; savedAt: string | undefined }[] = [];
    const answered: string[] = [];
    for (const film of batch.add) {
      const filmId = filmRows.rows.get(film.tmdbId);
      if (filmId === undefined) {
        notSaved.push({ tmdbId: film.tmdbId, reason: filmRows.unavailable.has(film.tmdbId) ? "film-unavailable" : "film-not-found" });
      } else if (there.has(filmId)) {
        answered.push(filmId);
      } else if (room <= 0) {
        notSaved.push({ tmdbId: film.tmdbId, reason: "full" });
      } else {
        room--;
        // Two TMDB ids never share a row, and a batch names a film once, so no film is added twice here.
        there.add(filmId);
        answered.push(filmId);
        toAdd.push({ filmId, savedAt: film.savedAt === undefined ? undefined : notInTheFuture(film.savedAt, now) });
      }
    }
    if (toAdd.length > 0) {
      await transaction.insert(savedFilms).values(toAdd.map((film) => ({ userId, filmId: film.filmId, savedAt: film.savedAt })));
    }

    const saved = answered.length === 0 ? [] : await readSaved(transaction, userId, inArray(savedFilms.filmId, answered));
    return { saved, removed, notSaved };
  });
}
