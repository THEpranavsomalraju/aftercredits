import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { after, connection } from "next/server";
import { cache } from "react";
import { ZodError } from "zod";
import { isSignedIn } from "@/lib/auth/session";
import {
  FILM_EXTRAS_TIMEOUT_MS,
  FILM_INCOMPLETE_REFRESH_AFTER_DAYS,
  FILM_REFRESH_AFTER_DAYS,
  FILM_REFRESH_RETRY_AFTER_MINUTES,
} from "@/lib/config";
import { getDatabase, logDatabaseFailure } from "@/lib/db";
import { filmGenres, films, peopleCredits } from "@/lib/db/schema";
import { fetchTmdbFilm, isNotOnTmdb, tmdbToken, type TmdbFilm } from "@/lib/tmdb/client";
import { posterAccent } from "@/lib/tmdb/poster-color";
import { fetchFilmFacts, type FilmFacts } from "@/lib/wikidata/film";
import {
  castOnlyNames,
  extrasNotAsked,
  isIncomplete,
  refreshTriedAt,
  toCreditRows,
  toFilm,
  toFilmColumns,
  toGenreRows,
  type FetchedFilm,
  type FilmRows,
} from "./rows";
import type { Film } from "./types";

// The films saved in our database. A film is saved when somebody opens it or logs it, and never for only
// turning up in a search. Call this only where databaseConfigured() is true.
// A film that a log names is saved by lib/films/quick.ts, and completed here the first time it is opened.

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
 * an old copy, it is fetched once, and after a try that came to nothing it is left alone for
 * FILM_REFRESH_RETRY_AFTER_MINUTES.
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
  if (saved && !needsRefresh(saved.film, hasCastNames(saved.credits))) return toSavedFilm(tmdbId, saved);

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

/** True when the credits table has any cast for a film. */
function hasCastNames(credits: FilmRows["credits"]): boolean {
  return credits.some((credit) => credit.role === "cast");
}

function toSavedFilm(tmdbId: number, rows: FilmRows): SavedFilm {
  return { rowId: rows.film.id, film: toFilm(tmdbId, rows) };
}

/** True when a saved copy is old enough to fetch again, and we have not just tried. */
function needsRefresh(film: FilmRows["film"], castNames: boolean): boolean {
  const now = Date.now();
  const days = isIncomplete(film) ? FILM_INCOMPLETE_REFRESH_AFTER_DAYS : FILM_REFRESH_AFTER_DAYS;
  // A film saved in a hurry for a log is due at once: nobody has asked for its color or its facts yet.
  // So is a film saved when we kept only the names of its cast, however new its copy is: see castOnlyNames.
  const dueAtOnce = extrasNotAsked(film) || castOnlyNames(film, castNames);
  if (!dueAtOnce && now - Date.parse(film.updatedAt) <= days * 24 * 60 * 60 * 1000) return false;
  const tried = refreshTriedAt(film);
  return tried === null || now - tried > FILM_REFRESH_RETRY_AFTER_MINUTES * 60 * 1000;
}

/** The films this server process is refreshing right now, so it never runs two refreshes of one film at once. */
const refreshing = new Set<number>();

/** Fetches a saved film again. Never throws: whatever goes wrong, the copy we have stays. */
async function refreshFilm(tmdbId: number): Promise<void> {
  if (refreshing.has(tmdbId)) return;
  refreshing.add(tmdbId);
  try {
    // Everyone who opened the old copy queued a refresh. Only the first to get here goes on.
    if (!(await fromDatabase(() => claimRefresh(tmdbId)))) return;
    const fetched = await fetchFilm(tmdbId);
    if (fetched) await fromDatabase(() => saveFilm(tmdbId, fetched));
    else console.warn(`TMDB no longer has film ${tmdbId}. Keeping our copy, because logs may point at it.`);
  } catch (error) {
    console.warn(`Could not refresh film ${tmdbId}. Keeping our copy.`, error);
  } finally {
    refreshing.delete(tmdbId);
  }
}

/**
 * Reads the film again, and if it still needs a refresh, writes down that we are trying now. False when it needs none:
 * another request or another server refreshed it, or tried, while this one was on its way.
 *
 * The time is kept in the row, because the live site runs as many server processes that share nothing else. It is
 * written before TMDB is asked, so a try that fails, or finds the film gone, still makes the next one wait. A save
 * writes the facts afresh, which takes the time out again.
 */
async function claimRefresh(tmdbId: number): Promise<boolean> {
  return getDatabase().transaction(async (tx) => {
    // The lock makes two servers look one after the other, so the second sees what the first wrote.
    const [film] = await tx.select().from(films).where(eq(films.tmdbId, tmdbId)).for("no key update");
    if (!film) return false;
    const [castName] = await tx
      .select({ position: peopleCredits.position })
      .from(peopleCredits)
      .where(and(eq(peopleCredits.filmId, film.id), eq(peopleCredits.role, "cast")))
      .limit(1);
    if (!needsRefresh(film, castName !== undefined)) return false;
    await tx
      .update(films)
      .set({ facts: sql`jsonb_set(${films.facts}, '{refreshTriedAt}', to_jsonb(now()))` })
      .where(eq(films.id, film.id));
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

/** A film with its credits and genres. One query, so all three come from the same save even while a refresh is running. */
async function readFilm(tmdbId: number): Promise<FilmRows | null> {
  const [row] = await getDatabase()
    .select({
      film: films,
      credits: sql<FilmRows["credits"]>`(
        select coalesce(
          json_agg(
            json_build_object('role', c.role, 'position', c.position, 'name', c.name, 'tmdbPersonId', c.tmdb_person_id)
            order by c.position
          ),
          '[]'::json
        )
        from people_credits c
        where c.film_id = films.id
      )`,
      genres: sql<FilmRows["genres"]>`(
        select coalesce(json_agg(json_build_object('genre', g.genre, 'position', g.position) order by g.position), '[]'::json)
        from film_genres g
        where g.film_id = films.id
      )`,
    })
    .from(films)
    .where(eq(films.tmdbId, tmdbId));
  return row ?? null;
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
