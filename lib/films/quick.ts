import "server-only";
import { inArray } from "drizzle-orm";
import { ZodError } from "zod";
import { FILMS_FOR_LOGS_AT_ONCE, FILMS_FOR_LOGS_BUDGET_MS } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { filmGenres, films, peopleCredits } from "@/lib/db/schema";
import { fetchTmdbFilm, isNotOnTmdb, tmdbToken, type TmdbFilm } from "@/lib/tmdb/client";
import { toCreditRows, toGenreRows, toQuickFilmColumns } from "./rows";

// Saves films in a hurry, for logs that name films we do not have. An import can bring fifty new films in one
// request, and opening each the way a film page does (lib/films/database.ts) waits seconds per film for the
// poster color and Wikidata. Here a film is saved from TMDB's answer alone, and marked so that the first person
// to open it has it fetched in full.

export type QuicklySaved = {
  /** The row id of each film that is in our database now, by its TMDB id. */
  rows: Map<number, string>;
  /**
   * The films we could not find out about: TMDB did not answer, or the time ran out. Asking again later may work.
   * A film in neither is one TMDB does not have, or one we never save.
   */
  unavailable: Set<number>;
};

/** What asking TMDB for one film came to. */
type Asked = TmdbFilm | "not-found" | "unavailable";

/**
 * Saves the films with these TMDB ids that we do not have, and gives the row of each. Call it only for a signed-in
 * person, with ids already checked to be TMDB ids, and never inside a transaction: it waits for TMDB.
 *
 * It asks for at most FILMS_FOR_LOGS_AT_ONCE films at the same moment and stops asking after
 * FILMS_FOR_LOGS_BUDGET_MS. It throws only when our own database fails.
 */
export async function saveFilmsQuickly(tmdbIds: number[]): Promise<QuicklySaved> {
  const ids = [...new Set(tmdbIds)];
  const token = tmdbToken();
  // Without a token this machine cannot ask TMDB for anything, now or on a second try. So the films are not found.
  if (ids.length === 0 || token === "") return { rows: new Map(), unavailable: new Set() };

  const asked = await askForAll(ids, token, Date.now() + FILMS_FOR_LOGS_BUDGET_MS);
  const fetched = [...asked].flatMap(([tmdbId, film]) => (typeof film === "string" ? [] : [{ tmdbId, film }]));
  const unavailable = new Set(ids.filter((id) => asked.get(id) === "unavailable"));
  return { rows: await saveNew(fetched), unavailable };
}

/** Asks TMDB for each film, a few at a time, until `giveUpAt`. Every id is in the answer. */
async function askForAll(ids: number[], token: string, giveUpAt: number): Promise<Map<number, Asked>> {
  const asked = new Map<number, Asked>();
  const waiting = [...ids];
  let firstFailure: unknown;

  /** Takes the next film that nobody has asked for, until there is none. */
  async function askInTurn(): Promise<void> {
    for (let tmdbId = waiting.shift(); tmdbId !== undefined; tmdbId = waiting.shift()) {
      asked.set(tmdbId, await askForOne(tmdbId, token, giveUpAt, (failure) => (firstFailure ??= failure)));
    }
  }
  await Promise.all(Array.from({ length: Math.min(FILMS_FOR_LOGS_AT_ONCE, ids.length) }, askInTurn));

  const failed = [...asked.values()].filter((film) => film === "unavailable").length;
  // One line for the request, not one for each film, because a TMDB that is down fails all of them the same way.
  if (failed > 0) console.warn(`Could not load ${failed} of ${ids.length} films from TMDB for a log. The first reason:`, firstFailure);
  return asked;
}

/** One film from TMDB. Never throws. */
async function askForOne(tmdbId: number, token: string, giveUpAt: number, failedWith: (failure: unknown) => void): Promise<Asked> {
  try {
    const film = await fetchTmdbFilm(tmdbId, token, giveUpAt);
    // As a film page does: we never save a film TMDB marks as adult.
    return film.adult ? "not-found" : film;
  } catch (error) {
    if (isNotOnTmdb(error)) return "not-found";
    // TMDB has it, without something every film here needs, such as a release date. A film page does not show it either.
    if (error instanceof ZodError) return "not-found";
    failedWith(error);
    return "unavailable";
  }
}

/**
 * Saves the films that are not in our database yet, in one transaction, and gives the row of every one of them,
 * whoever saved it. A film that is already here is left exactly as it is.
 */
async function saveNew(fetched: { tmdbId: number; film: TmdbFilm }[]): Promise<Map<number, string>> {
  const rows = new Map<number, string>();
  if (fetched.length === 0) return rows;
  // Always in the same order. Two requests that save the same films each wait for the other's rows, and in
  // opposite orders they would wait for each other for ever.
  const inOrder = [...fetched].sort((a, b) => a.tmdbId - b.tmdbId);
  const newRows = inOrder.map(({ tmdbId, film }) => ({ tmdbId, columns: toQuickFilmColumns(film) }));

  return getDatabase().transaction(async (transaction) => {
    // Two requests can bring the same new film at the same moment. The second waits here for the first, and
    // then adds nothing: "returning" gives only the rows this request made.
    const made = await transaction
      .insert(films)
      .values(
        // Each column is named, because Drizzle quietly leaves out a key that has no column.
        newRows.map(({ tmdbId, columns }) => ({
          tmdbId,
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
        })),
      )
      .onConflictDoNothing({ target: films.tmdbId })
      .returning({ id: films.id, tmdbId: films.tmdbId });

    // Credits and genres go only to the rows made here. Nobody else can see those rows yet, so nothing can mix.
    // A log's line on screen names the film's directors, which is why they cannot wait for the first open.
    const rowMade = new Map(made.map((film) => [film.tmdbId, film.id]));
    const mine = inOrder.flatMap(({ tmdbId, film }) => {
      const filmId = rowMade.get(tmdbId);
      return filmId === undefined ? [] : [{ filmId, film }];
    });
    const credits = mine.flatMap(({ filmId, film }) => toCreditRows(film).map((credit) => ({ filmId, credit })));
    const genres = mine.flatMap(({ filmId, film }) => toGenreRows(film).map((genre) => ({ filmId, genre })));
    if (credits.length > 0) {
      await transaction.insert(peopleCredits).values(
        credits.map(({ filmId, credit }) => ({
          filmId,
          role: credit.role,
          position: credit.position,
          name: credit.name,
          tmdbPersonId: credit.tmdbPersonId,
        })),
      );
    }
    if (genres.length > 0) {
      await transaction.insert(filmGenres).values(genres.map(({ filmId, genre }) => ({ filmId, genre: genre.genre, position: genre.position })));
    }

    // Read back, so the answer is the rows that are saved: ours, and the ones another request made first.
    const saved = await transaction
      .select({ id: films.id, tmdbId: films.tmdbId })
      .from(films)
      .where(inArray(films.tmdbId, inOrder.map(({ tmdbId }) => tmdbId)));
    for (const film of saved) {
      if (film.tmdbId !== null) rows.set(film.tmdbId, film.id);
    }
    return rows;
  });
}
