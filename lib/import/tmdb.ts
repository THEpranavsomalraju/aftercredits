import { cacheLife } from "next/cache";
import { z } from "zod";
import { TMDB_POSTER_SIZE } from "@/lib/config";
import { tmdbGet, tmdbImageUrl, tmdbToken } from "@/lib/tmdb/client";
import type { TmdbCandidate } from "./match";

// Searching TMDB for a film by its title. Server only: it uses the secret token.

// The parts of TMDB's search answer that we use. Anything else it sends is ignored.
const searchSchema = z.object({
  results: z.array(
    z.object({
      id: z.number().int().positive(),
      title: z.string(),
      original_title: z.string().nullish(),
      // "1982-06-25", or "" when TMDB has no date.
      release_date: z.string().nullish(),
      poster_path: z.string().nullish(),
      // The public rating out of ten, and how many votes it is the average of. 0 and 0 for a film nobody rated.
      vote_average: z.number().nullish(),
      vote_count: z.number().nullish(),
    }),
  ),
});

/** Checks a TMDB search answer and picks out what we use. Throws when the answer is not the shape we expect. */
export function toCandidates(answer: unknown): TmdbCandidate[] {
  return searchSchema.parse(answer).results.map((film) => {
    const year = /^\d{4}-/.test(film.release_date ?? "") ? Number(film.release_date?.slice(0, 4)) : null;
    const posterPath = film.poster_path?.startsWith("/") ? film.poster_path : null;
    return {
      tmdbId: film.id,
      title: film.title,
      originalTitle: film.original_title ?? "",
      year,
      ...(posterPath && { poster: tmdbImageUrl(posterPath, TMDB_POSTER_SIZE) }),
      // Left out together unless TMDB sent both, so an average never stands without its vote count.
      ...(typeof film.vote_average === "number" &&
        typeof film.vote_count === "number" && { voteAverage: film.vote_average, voteCount: film.vote_count }),
    };
  });
}

/** The address of a search, after "https://api.themoviedb.org/3". */
export function searchPath(title: string, year: number | null): string {
  const query = new URLSearchParams({ query: title, include_adult: "false" });
  if (year !== null) query.set("year", String(year));
  return `/search/movie?${query}`;
}

/**
 * TMDB's films for a title, and a year when one is given. Throws when TMDB fails.
 *
 * "use cache" makes Next.js keep the answer, so the same film is asked about once
 * and not once per person or per try. A failure throws, and is not kept, so the next try asks again.
 */
async function cachedSearch(title: string, year: number | null): Promise<TmdbCandidate[]> {
  "use cache";
  cacheLife("weeks");
  return toCandidates(await tmdbGet(searchPath(title, year), tmdbToken(), "a film search"));
}

/** The same search, with a failure as null. This is the FilmSearch that lib/import/match.ts asks for. */
export async function searchTmdb(title: string, year: number | null): Promise<TmdbCandidate[] | null> {
  try {
    return await cachedSearch(title, year);
  } catch (error) {
    console.warn("A TMDB film search failed.", error);
    return null;
  }
}
