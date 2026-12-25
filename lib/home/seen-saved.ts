import "server-only";
import { desc, eq, inArray } from "drizzle-orm";
import { DEFAULT_ACCENT, TMDB_POSTER_SIZE } from "@/lib/config";
import { getDatabase } from "@/lib/db";
import { films, logs } from "@/lib/db/schema";
import type { ListedFilm } from "@/lib/films/types";
import { filmKeyOf } from "@/lib/logs/mine";
import { tmdbImageUrl } from "@/lib/tmdb/client";

// What "Seen any of these?" (#336) reads from the database. Every statement about a person carries their id, and
// it is the id the sign-in gave, never one the browser sent. These throw when the database cannot be reached.

/** What a person has logged, as far as the home page needs it. */
export type LoggedSoFar = {
  /** One key for each film they have a log of (filmKeyOf in lib/logs/mine.ts), finished or not. */
  keys: Set<string>;
  /** How many films they logged and finished, among films with a year: what their "You on film" card counts (lib/card/films.ts). */
  films: number;
  /** The TMDB ids of the films they logged, each once, the one logged last first. */
  newest: number[];
};

/** One read of the person's logs: which film each is of, and nothing they wrote. */
export async function readLoggedSoFar(userId: string): Promise<LoggedSoFar> {
  const rows = await getDatabase()
    .select({ filmRowId: films.id, tmdbId: films.tmdbId, year: films.year, didNotFinish: logs.didNotFinish })
    .from(logs)
    .innerJoin(films, eq(films.id, logs.filmId))
    .where(eq(logs.userId, userId))
    .orderBy(desc(logs.createdAt), desc(logs.id));

  const keys = new Set<string>();
  const finished = new Set<string>();
  const newest = new Set<number>();
  for (const row of rows) {
    keys.add(filmKeyOf({ filmId: row.filmRowId, tmdbId: row.tmdbId ?? undefined }));
    if (!row.didNotFinish && row.year !== null) finished.add(row.filmRowId);
    if (row.tmdbId !== null) newest.add(row.tmdbId);
  }
  return { keys, films: finished.size, newest: [...newest] };
}

/**
 * The films our database has among these TMDB ids, by TMDB id, as a row of posters shows them. A film somebody
 * opened or logged is saved (lib/films/database.ts), so it need not be asked of TMDB again.
 */
export async function savedFilmsByTmdbId(tmdbIds: readonly number[]): Promise<Map<number, ListedFilm>> {
  const found = new Map<number, ListedFilm>();
  if (tmdbIds.length === 0) return found;
  const rows = await getDatabase()
    .select(LISTED_COLUMNS)
    .from(films)
    .where(inArray(films.tmdbId, [...tmdbIds]));
  for (const row of rows) {
    const film = listedFromRow(row);
    if (film?.tmdbId !== undefined) found.set(film.tmdbId, film);
  }
  return found;
}

/** The columns of a film's row that a poster in a row is drawn from. */
export const LISTED_COLUMNS = { tmdbId: films.tmdbId, title: films.title, year: films.year, posterPath: films.posterPath, accentHex: films.accentHex };

/**
 * A film's row as a row of posters shows it, under "tmdb-" and its TMDB id. Null for a film TMDB does not know,
 * which has no page, and for a film with no year, which cannot be put in a row that is about when it came out
 * and has no place on a card. The row has no director: a poster does not name one.
 */
export function listedFromRow(row: { tmdbId: number | null; title: string; year: number | null; posterPath: string | null; accentHex: string | null }): ListedFilm | null {
  if (row.tmdbId === null || row.year === null) return null;
  return {
    id: `tmdb-${row.tmdbId}`,
    tmdbId: row.tmdbId,
    title: row.title,
    year: row.year,
    director: "",
    accent: row.accentHex && /^#[0-9a-fA-F]{6}$/.test(row.accentHex) ? row.accentHex : DEFAULT_ACCENT,
    ...(row.posterPath && { poster: tmdbImageUrl(row.posterPath, TMDB_POSTER_SIZE) }),
  };
}
