import "server-only";
import { inArray } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { films } from "@/lib/db/schema";
import { saveFilmsQuickly } from "@/lib/films/quick";
import { tmdbIdSchema } from "./wire";

// Which row of our films table a TMDB film is. A log points at the row, and the browser only knows TMDB's id.

export type FilmRowIds = {
  /** The row id of each film we have, by its TMDB id. */
  rows: Map<number, string>;
  /**
   * The films that could not be loaded just now, because TMDB did not answer in time. Trying again may work.
   * A film in neither is not a film: TMDB does not have it.
   */
  unavailable: Set<number>;
};

/**
 * The row of each of these films. A film we do not have yet is fetched from TMDB and saved first, so call this
 * only for a signed-in person, and before any transaction starts: it can wait for TMDB for FILMS_FOR_LOGS_BUDGET_MS.
 *
 * A film it saves stays saved even when the log that named it is then refused. It is the same row that opening
 * the film's page would have made.
 */
export async function filmRowsFor(tmdbIds: number[]): Promise<FilmRowIds> {
  // Only what is shaped like a TMDB id is looked up, or put in an address that TMDB is asked for.
  const ids = [...new Set(tmdbIds)].filter((id) => tmdbIdSchema.safeParse(id).success);
  const rows = new Map<number, string>();
  if (ids.length === 0) return { rows, unavailable: new Set() };

  const found = await getDatabase().select({ id: films.id, tmdbId: films.tmdbId }).from(films).where(inArray(films.tmdbId, ids));
  for (const film of found) {
    if (film.tmdbId !== null) rows.set(film.tmdbId, film.id);
  }

  const missing = ids.filter((id) => !rows.has(id));
  if (missing.length === 0) return { rows, unavailable: new Set() };

  const saved = await saveFilmsQuickly(missing);
  for (const [tmdbId, rowId] of saved.rows) rows.set(tmdbId, rowId);
  return { rows, unavailable: saved.unavailable };
}
