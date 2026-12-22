import { cacheLife } from "next/cache";
import { z } from "zod";
import type { TmdbCandidate } from "@/lib/import/match";
import { toCandidates } from "@/lib/import/tmdb";
import { tmdbGet, tmdbToken } from "@/lib/tmdb/client";

// Asking TMDB which film an IMDb id is. Server only: it uses the secret token.
// TMDB documents this as "Find by ID": GET /find/{external_id}?external_source=imdb_id.

// The answer has a list per kind of thing. Films are in movie_results. The other lists are ignored.
const findSchema = z.object({ movie_results: z.array(z.unknown()) });

/** The address of a lookup, after "https://api.themoviedb.org/3". */
export function findPath(imdbId: string): string {
  return `/find/${encodeURIComponent(imdbId)}?external_source=imdb_id`;
}

/** Checks a TMDB find answer and picks out its film, or null when the id is not a film TMDB has. Throws on an answer of the wrong shape. */
export function toFoundFilm(answer: unknown): TmdbCandidate | null {
  const films = findSchema.parse(answer).movie_results;
  return toCandidates({ results: films })[0] ?? null;
}

/** Kept by Next.js like a title search (see lib/import/tmdb.ts), so one film is asked about once. Throws when TMDB fails. */
async function cachedFind(imdbId: string): Promise<TmdbCandidate | null> {
  "use cache";
  cacheLife("weeks");
  return toFoundFilm(await tmdbGet(findPath(imdbId), tmdbToken(), "a film by its IMDb id"));
}

/** What a lookup by IMDb id can say. */
export type FindOutcome = { status: "found"; film: TmdbCandidate } | { status: "none" } | { status: "failed" };

/** The TMDB film for an IMDb id. "none" means TMDB answered and has no film under it. "failed" means it could not be asked. */
export async function findByImdbId(imdbId: string): Promise<FindOutcome> {
  try {
    const film = await cachedFind(imdbId);
    return film ? { status: "found", film } : { status: "none" };
  } catch (error) {
    console.warn("A TMDB lookup by IMDb id failed.", error);
    return { status: "failed" };
  }
}
