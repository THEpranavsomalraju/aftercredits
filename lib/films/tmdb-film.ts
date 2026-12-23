import { cacheLife } from "next/cache";
import { z } from "zod";
import { DEFAULT_ACCENT, TMDB_BACKDROP_SIZE, TMDB_POSTER_SIZE } from "@/lib/config";
import { fetchTmdbFilm, tmdbImageUrl, tmdbToken } from "@/lib/tmdb/client";
import { posterAccent } from "@/lib/tmdb/poster-color";
import type { Film } from "./types";

// The addresses of films that are not in the development catalogue, and their pages where there is no database.
// A film a person brought from another place is only known by its TMDB id, and its log links here.
// With a database these films are saved: see lib/films/database.ts. Server only: it uses the secret token.

/** "tmdb-" and a TMDB id, the id such a film goes by. At most nine digits, like TMDB's own. */
const tmdbFilmIdSchema = z
  .string()
  .regex(/^tmdb-[1-9]\d{0,8}$/)
  .transform((id) => Number(id.slice("tmdb-".length)));

/** The TMDB id inside "tmdb-27205", or null when the id is not one of those. */
export function tmdbIdOf(filmId: string): number | null {
  return tmdbFilmIdSchema.safeParse(filmId).data ?? null;
}

/**
 * One film straight from TMDB, as the pages show a film, or null when TMDB has no such film
 * or cannot be reached.
 *
 * Nobody has reviewed it here, so it has no Everyone score: a rating count of 0 makes every
 * page say "Not enough reviews yet". Nothing about it is made up. It has no facts from
 * Wikidata (aspect ratio, awards), which the catalogue's films get in one shared request.
 *
 * "use cache" keeps the answer, so TMDB is asked once per film and not on every view.
 * A failure is kept only for minutes, so a film that could not be reached is tried again soon.
 */
async function cachedTmdbFilm(tmdbId: number): Promise<Film | null> {
  "use cache";
  try {
    const real = await fetchTmdbFilm(tmdbId, tmdbToken());
    const accent = real.posterPath ? await posterAccent(real.posterPath) : null;
    cacheLife("weeks");
    return {
      id: `tmdb-${tmdbId}`,
      tmdbId: real.tmdbId,
      title: real.title,
      year: real.year,
      director: real.director,
      directors: real.directors,
      runtime: real.runtime,
      genre: real.genre,
      synopsis: real.synopsis,
      poster: real.posterPath ? tmdbImageUrl(real.posterPath, TMDB_POSTER_SIZE) : undefined,
      backdrop: real.backdropPath ? tmdbImageUrl(real.backdropPath, TMDB_BACKDROP_SIZE) : undefined,
      accent: accent ?? DEFAULT_ACCENT,
      everyoneScore: 0,
      ratingCount: 0,
      ...(real.rating && { tmdbRating: real.rating }),
      details: real.details,
    };
  } catch {
    cacheLife("minutes");
    return null;
  }
}

/** The film a "tmdb-" id names, or null: for any other id, on a machine with no TMDB token, or when TMDB has no such film. */
export async function getTmdbFilm(filmId: string): Promise<Film | null> {
  const tmdbId = tmdbIdOf(filmId);
  if (tmdbId === null || tmdbToken() === "") return null;
  return cachedTmdbFilm(tmdbId);
}
