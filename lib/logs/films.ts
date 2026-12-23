import "server-only";
import { inArray } from "drizzle-orm";
import { getDatabase } from "@/lib/db";
import { films } from "@/lib/db/schema";

// Which row of our films table a TMDB film is. A log points at the row, and the browser only knows TMDB's id.

/**
 * The row id of each film we already have, by its TMDB id. A film that is missing from the answer is not in our
 * database. Nothing here asks TMDB or saves a film yet: that comes with #198, on top of lib/films/database.ts.
 */
export async function filmRowsFor(tmdbIds: number[]): Promise<Map<number, string>> {
  const rows = new Map<number, string>();
  if (tmdbIds.length === 0) return rows;

  const found = await getDatabase()
    .select({ id: films.id, tmdbId: films.tmdbId })
    .from(films)
    .where(inArray(films.tmdbId, [...new Set(tmdbIds)]));
  for (const film of found) {
    if (film.tmdbId !== null) rows.set(film.tmdbId, film.id);
  }
  return rows;
}
