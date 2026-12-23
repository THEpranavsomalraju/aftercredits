import { cacheLife } from "next/cache";
import { FILM_STILL_CACHE, TMDB_BACKDROP_SIZE, TMDB_STILL_SIZE } from "@/lib/config";
import { tmdbGet, tmdbImageUrl, tmdbToken } from "@/lib/tmdb/client";
import { pickStill, stillsPath, type TmdbStill } from "@/lib/tmdb/stills";
import type { Film } from "./types";

// The still at the top of a film page. Server only: it uses the secret token.

/** A still as a page draws it: its address at full size, and its size in pixels. */
export type FilmStill = { src: string; width: number; height: number };

/**
 * Films whose best voted picture on TMDB is a collage and not a frame of the film, with the frame we show instead.
 * By TMDB id. TMDB lists both kinds the same way, so only a person can tell them apart.
 */
const HAND_PICKED_STILLS: Record<number, string> = {
  // The Godfather: the Don listening at his desk.
  238: "/rSPw7tgCH9c6NqICZef4kZjFOQ5.jpg",
};

/**
 * The still for a film, or null when it has none worth showing.
 *
 * A real film's still is chosen from all of TMDB's pictures for it (see pickStill). When TMDB cannot be asked,
 * and for a made-up demo film, it is the picture the film already has.
 */
export async function getFilmStill(film: Pick<Film, "tmdbId" | "backdrop">): Promise<FilmStill | null> {
  // The picture a film already has is TMDB_BACKDROP_SIZE wide at most, and TMDB's wide pictures are 16:9.
  const kept = film.backdrop ? { src: film.backdrop, width: 1280, height: 720 } : null;
  if (film.tmdbId === undefined || tmdbToken() === "") return kept;

  try {
    const still = await cachedStill(film.tmdbId, defaultPathOf(film.backdrop));
    return still ? { src: tmdbImageUrl(still.path, TMDB_STILL_SIZE), width: still.width, height: still.height } : null;
  } catch (error) {
    console.warn(`Could not load the stills of film ${film.tmdbId} from TMDB.`, error);
    return kept;
  }
}

/** The path of a film's default picture on TMDB, taken back out of its address. Null when it has none. */
function defaultPathOf(backdrop: string | undefined): string | null {
  const marker = `/${TMDB_BACKDROP_SIZE}/`;
  const at = backdrop?.indexOf(marker) ?? -1;
  return backdrop && at >= 0 ? backdrop.slice(at + marker.length - 1) : null;
}

/**
 * The chosen still of one film. Throws when TMDB fails.
 *
 * "use cache" makes Next.js keep the answer, so a busy film page is not many requests to TMDB.
 * A failure throws, and is not kept.
 */
async function cachedStill(tmdbId: number, defaultPath: string | null): Promise<TmdbStill | null> {
  "use cache";
  cacheLife(FILM_STILL_CACHE);
  const answer = await tmdbGet(stillsPath(tmdbId), tmdbToken(), `the stills of film ${tmdbId}`);
  return pickStill(answer, defaultPath, HAND_PICKED_STILLS[tmdbId]);
}
