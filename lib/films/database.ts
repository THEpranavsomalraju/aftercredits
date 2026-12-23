import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { after, connection } from "next/server";
import { cache } from "react";
import { ZodError } from "zod";
import { isSignedIn } from "@/lib/auth/session";
import {
  FILM_EXTRAS_TIMEOUT_MS,
  FILM_INCOMPLETE_REFRESH_AFTER_DAYS,
  FILM_REFRESH_AFTER_DAYS,
  FILM_REFRESH_RETRY_AFTER_HOURS,
} from "@/lib/config";
import { getDatabase, logDatabaseFailure } from "@/lib/db";
import { filmGenres, films, peopleCredits } from "@/lib/db/schema";
import { fetchTmdbFilm, isNotOnTmdb, tmdbToken, type TmdbFilm } from "@/lib/tmdb/client";
import { posterAccent } from "@/lib/tmdb/poster-color";
import { fetchFilmFacts, type FilmFacts } from "@/lib/wikidata/film";
import { isIncomplete, toCreditRows, toFilm, toFilmColumns, toGenreRows, type FetchedFilm, type FilmRows } from "./rows";
import type { Film } from "./types";

// The films saved in our database. A film is saved when somebody opens it or logs it, and never for only
// turning up in a search. Call this only where databaseConfigured() is true.

/** A film in our database. */
export type SavedFilm = {
  /** The id of its row, which ratings, diary entries and reviews point at. It never changes. */
  rowId: string;
  /** The film as the pages show it. */
  film: Film;
};

/**
 * The saved film with this TMDB id. A film we do not have yet is fetched and saved first.
 * Null when there is no such film to show: TMDB does not have it, has no release date for it, or marks it as adult.
 *
 * A copy older than FILM_REFRESH_AFTER_DAYS is given back as it is, and fetched again after the page has been sent.
 * So nobody waits for a refresh, and a TMDB that is down costs nothing but an older copy. However many people open
 * it, one of them sets off the refresh, and the next try is FILM_REFRESH_RETRY_AFTER_HOURS later.
 *
 * Only a signed-in person can make us ask TMDB or write a row. For anyone else a new film throws. It also throws
 * when TMDB or our database is down, so a page never says a film does not exist when we could not find out.
 *
 * "cache" makes the page and its title, drawn in one request, share one answer.
 */
export const openFilm = cache(async (tmdbId: number): Promise<SavedFilm | null> => {
  // Next.js can draw a page before anybody opens it, for a link on screen. It never goes past this line then,
  // so a film is only saved for a person who opened it.
  await connection();

  const saved = await fromDatabase(() => readFilm(tmdbId));
  if (saved && !needsRefresh(saved.film)) return toSavedFilm(tmdbId, saved);

  // Without a token this machine cannot ask TMDB for anything. It still shows the films it has.
  const canAsk = tmdbToken() !== "";
  if (saved) {
    if (canAsk && (await isSignedIn())) after(() => refreshFilm(tmdbId));
    return toSavedFilm(tmdbId, saved);
  }

  if (!canAsk) return null;
  if (!(await isSignedIn())) throw new Error("Only a signed-in person can add a film.");

  const fetched = await fetchFilm(tmdbId);
  if (!fetched) return null;
  return toSavedFilm(tmdbId, await fromDatabase(() => saveFilm(tmdbId, fetched)));
});

function toSavedFilm(tmdbId: number, rows: FilmRows): SavedFilm {
  return { rowId: rows.film.id, film: toFilm(tmdbId, rows) };
}

/** True when our copy is old, and nobody has tried to refresh it in the last few hours. */
function needsRefresh(film: FilmRows["film"]): boolean {
  const days = isIncomplete(film) ? FILM_INCOMPLETE_REFRESH_AFTER_DAYS : FILM_REFRESH_AFTER_DAYS;
  const triedLately = film.refreshTriedAt !== null && hoursSince(film.refreshTriedAt) < FILM_REFRESH_RETRY_AFTER_HOURS;
  return hoursSince(film.updatedAt) > days * 24 && !triedLately;
}

function hoursSince(moment: string): number {
  return (Date.now() - Date.parse(moment)) / (60 * 60 * 1000);
}

/** Fetches a saved film again. Never throws: whatever goes wrong, the copy we have stays. */
async function refreshFilm(tmdbId: number): Promise<void> {
  try {
    if (!(await fromDatabase(() => claimRefresh(tmdbId)))) return;
    const fetched = await fetchFilm(tmdbId);
    if (fetched) await fromDatabase(() => saveFilm(tmdbId, fetched));
    else console.warn(`TMDB no longer has film ${tmdbId}. Keeping our copy, because logs may point at it.`);
  } catch (error) {
    console.warn(`Could not refresh film ${tmdbId}. Keeping our copy.`, error);
  }
}

/**
 * Takes the refresh of a film, or says no when somebody else has it. Many people can open one old film at the same
 * moment, on several servers. The row is locked while it is read again, so only the first still finds it in need.
 */
async function claimRefresh(tmdbId: number): Promise<boolean> {
  return getDatabase().transaction(async (tx) => {
    const [film] = await tx.select().from(films).where(eq(films.tmdbId, tmdbId)).for("no key update");
    if (!film || !needsRefresh(film)) return false;
    await tx.update(films).set({ refreshTriedAt: sql`now()` }).where(eq(films.id, film.id));
    return true;
  });
}

/** One film from TMDB with its color and facts, or null when there is no such film to show. Throws when TMDB is down. */
async function fetchFilm(tmdbId: number): Promise<FetchedFilm | null> {
  let film: TmdbFilm;
  try {
    film = await fetchTmdbFilm(tmdbId, tmdbToken());
  } catch (error) {
    if (isNotOnTmdb(error)) return null;
    if (error instanceof ZodError) {
      console.warn(`TMDB's answer for film ${tmdbId} is missing something a film page needs.`, error);
      return null;
    }
    throw error;
  }
  if (film.adult) return null;

  // Somebody is waiting for these two, and a film can do without them for a day.
  const [accent, facts] = await Promise.all([
    film.posterPath ? posterAccent(film.posterPath, FILM_EXTRAS_TIMEOUT_MS) : null,
    factsOf(film),
  ]);
  return { film, accent, facts };
}

/** What Wikidata says about a film. Null when it did not answer. */
async function factsOf({ wikidataId }: TmdbFilm): Promise<FilmFacts | null> {
  const nothing: FilmFacts = { aspectRatio: "", colour: "" };
  if (wikidataId === "") return nothing;
  const facts = await fetchFilmFacts([wikidataId], FILM_EXTRAS_TIMEOUT_MS);
  return facts && (facts.get(wikidataId) ?? nothing);
}

/** All three reads see the film as it was at one moment, so a save in between never mixes two versions of it. */
async function readFilm(tmdbId: number): Promise<FilmRows | null> {
  return getDatabase().transaction(
    async (tx) => {
      const [film] = await tx.select().from(films).where(eq(films.tmdbId, tmdbId));
      if (!film) return null;

      const credits = await tx.select().from(peopleCredits).where(eq(peopleCredits.filmId, film.id)).orderBy(asc(peopleCredits.position));
      const genres = await tx.select().from(filmGenres).where(eq(filmGenres.filmId, film.id)).orderBy(asc(filmGenres.position));
      return { film, credits, genres };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/** Saves a film, or saves it again over the copy we have. All of it is saved, or none of it. */
async function saveFilm(tmdbId: number, fetched: FetchedFilm): Promise<FilmRows> {
  return getDatabase().transaction(async (tx) => {
    // Two people can open the same new film at once. The second waits here for the first, then finds its row.
    await tx
      .insert(films)
      .values({ tmdbId, title: fetched.film.title, countries: [] })
      .onConflictDoNothing({ target: films.tmdbId });
    // The row is locked until we are done, so two saves of one film never mix their credits.
    const [kept] = await tx.select().from(films).where(eq(films.tmdbId, tmdbId)).for("no key update");

    // Each column is named, because Drizzle quietly leaves out a key that has no column.
    const columns = toFilmColumns(fetched, kept);
    const [film] = await tx
      .update(films)
      .set({
        title: columns.title,
        originalTitle: columns.originalTitle,
        year: columns.year,
        releaseDate: columns.releaseDate,
        runtime: columns.runtime,
        synopsis: columns.synopsis,
        language: columns.language,
        countries: columns.countries,
        posterPath: columns.posterPath,
        backdropPath: columns.backdropPath,
        accentHex: columns.accentHex,
        facts: columns.facts,
        updatedAt: sql`now()`,
      })
      .where(eq(films.id, kept.id))
      .returning();

    // Credits and genres are replaced, so nobody TMDB has taken off the film stays on it.
    await tx.delete(peopleCredits).where(eq(peopleCredits.filmId, film.id));
    await tx.delete(filmGenres).where(eq(filmGenres.filmId, film.id));
    const credits = toCreditRows(fetched.film);
    const genres = toGenreRows(fetched.film);
    if (credits.length > 0) {
      await tx.insert(peopleCredits).values(
        credits.map(({ role, position, name, tmdbPersonId }) => ({ filmId: film.id, role, position, name, tmdbPersonId })),
      );
    }
    if (genres.length > 0) {
      await tx.insert(filmGenres).values(genres.map(({ genre, position }) => ({ filmId: film.id, genre, position })));
    }

    return { film, credits, genres };
  });
}

/** Runs database work. A failure goes to the log without the database's address, and a plain error goes on to the page. */
async function fromDatabase<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    logDatabaseFailure(error);
    throw new Error("The film database did not answer.");
  }
}
