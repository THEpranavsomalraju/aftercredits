import { cacheLife } from "next/cache";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import type { TmdbRating } from "@/lib/films/types";
import { filmKeyOf, type FilmRef } from "@/lib/logs/mine";
import { fetchTmdbRating, tmdbToken } from "@/lib/tmdb/client";
import { usualRatingOf, type UsualRating } from "./guess";

// What films usually get, for the films a person has rated. The site's guess reads how tough
// a grader they are from these. Server only: it uses the secret TMDB token.

/**
 * TMDB's public average for one film, or null when TMDB has no such film or cannot be reached.
 *
 * "use cache" keeps the answer, so TMDB is asked once per film and not once per person.
 * A failure is kept only for minutes, so a film that could not be reached is tried again soon.
 */
async function cachedTmdbRating(tmdbId: number): Promise<TmdbRating | null> {
  "use cache";
  try {
    const rating = await fetchTmdbRating(tmdbId, tmdbToken());
    cacheLife("weeks");
    return rating;
  } catch {
    cacheLife("minutes");
    return null;
  }
}

/** One film's usual rating, by the key that names the film (see filmKeyOf). */
export type FoundUsual = { key: string; usual: UsualRating };

/**
 * The usual rating of each of these films that has one. A film in our catalogue answers with
 * its Everyone score, or TMDB's average where it has too few ratings here. Any other film is
 * known by its TMDB id alone and answers with TMDB's average. A film with neither is left out.
 */
export async function usualRatingsOf(films: FilmRef[]): Promise<FoundUsual[]> {
  // The live site has no catalogue yet, so every film there is asked of TMDB.
  const catalogue = isLiveSite() ? [] : await getDevFilms();
  const canAskTmdb = tmdbToken() !== "";

  const found = await Promise.all(
    films.map(async (film) => {
      const ours = catalogue.find((one) => one.id === film.filmId || (film.tmdbId !== undefined && one.tmdbId === film.tmdbId));
      const tmdbRating = ours ? ours.tmdbRating : film.tmdbId !== undefined && canAskTmdb ? await cachedTmdbRating(film.tmdbId) : null;
      const usual = usualRatingOf({
        everyoneScore: ours?.everyoneScore ?? 0,
        ratingCount: ours?.ratingCount ?? 0,
        ...(tmdbRating && { tmdbRating }),
      });
      return usual ? [{ key: filmKeyOf(film), usual }] : [];
    }),
  );
  return found.flat();
}
