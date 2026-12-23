import { cacheLife } from "next/cache";
import { DEMO_STILL_SIZE, FILM_STILL_CACHE, TMDB_BACKDROP_SIZE, TMDB_STILL_SIZE } from "@/lib/config";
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
  // The Godfather: the Don and his three sons at the wedding. Their faces are high in the frame, clear of the fade.
  238: "/3WjQdqvqFkn4BBNwr63SoPrKx8Q.jpg",
};

/**
 * The still for a film, or null when it has none worth showing. The page then has a plain top.
 *
 * A real film's still is chosen from all of TMDB's pictures for it (see pickStill), each time the kept choice
 * runs out. It does not come from the film's saved copy, so a film saved long ago gets the same still as a new one.
 * When TMDB cannot be asked there is no still: the small picture the film already has would be a blur across a screen.
 * A made-up demo film shows the picture it has.
 */
export async function getFilmStill(film: Pick<Film, "tmdbId" | "backdrop">): Promise<FilmStill | null> {
  if (film.tmdbId === undefined) return film.backdrop ? { src: film.backdrop, ...DEMO_STILL_SIZE } : null;
  if (tmdbToken() === "") return null;

  try {
    const still = await cachedStill(film.tmdbId, defaultPathOf(film.backdrop));
    return still ? { src: tmdbImageUrl(still.path, TMDB_STILL_SIZE), width: still.width, height: still.height } : null;
  } catch (error) {
    console.warn(`Could not load the stills of film ${film.tmdbId} from TMDB.`, error);
    return null;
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
