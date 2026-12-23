import { cacheLife } from "next/cache";
import { MORE_LIKE_THIS_CACHE, MORE_LIKE_THIS_COUNT } from "@/lib/config";
import { tmdbGet, tmdbToken } from "@/lib/tmdb/client";
import { recommendedPath, similarPath, toFilmPage, type TmdbListedFilm } from "@/lib/tmdb/lists";
import { fromTmdb, ourFilmsByTmdbId } from "./search";
import type { Film, ListedFilm } from "./types";

// The "More like this" row on a film page. Server only: it uses the secret token.

/**
 * Films that go with one film: the ones TMDB recommends beside it, or the ones it calls similar when it
 * recommends none. They are in TMDB's order, at most MORE_LIKE_THIS_COUNT of them, each with a poster, and
 * never the film itself.
 *
 * Empty when there is nothing to show: TMDB has none, it could not be asked, there is no token, or the film
 * is a made-up demo film with no TMDB id. The page then leaves the row out, heading and all.
 *
 * A film that is also one of the development films keeps that film's id, so it has one page. Every other
 * film goes by "tmdb-" and its TMDB id, which getFilm in lib/films/source.ts opens whether or not the site
 * has saved it.
 */
export async function getMoreLikeThis(film: Pick<Film, "tmdbId">): Promise<ListedFilm[]> {
  const { tmdbId } = film;
  if (tmdbId === undefined || tmdbToken() === "") return [];

  try {
    const usable = (films: TmdbListedFilm[]) => films.filter((other) => other.tmdbId !== tmdbId && other.posterPath !== null);
    let found = usable(await cachedFilmsBeside(recommendedPath(tmdbId)));
    if (found.length === 0) found = usable(await cachedFilmsBeside(similarPath(tmdbId)));

    const ours = await ourFilmsByTmdbId();
    return found.slice(0, MORE_LIKE_THIS_COUNT).map((other) => ours.get(other.tmdbId) ?? fromTmdb(other));
  } catch (error) {
    console.warn(`Could not load the films like film ${tmdbId} from TMDB.`, error);
    return [];
  }
}

/**
 * The first page of one of TMDB's two lists for a film. Throws when TMDB fails.
 *
 * "use cache" makes Next.js keep the answer, so a busy film page is not many requests to TMDB.
 * A failure throws, and is not kept.
 */
async function cachedFilmsBeside(path: string): Promise<TmdbListedFilm[]> {
  "use cache";
  cacheLife(MORE_LIKE_THIS_CACHE);
  return toFilmPage(await tmdbGet(path, tmdbToken(), "the films like a film")).films;
}
