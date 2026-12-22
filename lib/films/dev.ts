import { cacheLife } from "next/cache";
import { demoFilms } from "@/lib/demo/films";
import { tmdbToken } from "@/lib/tmdb/client";
import { loadStarterFilms } from "@/lib/tmdb/starter";
import type { Film } from "./types";

/**
 * The films that laptops and preview links show. Never call this on the live site.
 *
 * With a TMDB token in .env.local these are real films with real posters.
 * Without one (teammates who have not added it, and the automated checks), or
 * when TMDB cannot be reached, they are the made-up demo films.
 *
 * Every page reads films through this one function, so a film id means the
 * same film everywhere. The database (#4) replaces it.
 */
export async function getDevFilms(): Promise<Film[]> {
  if (tmdbToken() === "") return demoFilms;
  return (await cachedStarterFilms()) ?? demoFilms;
}

/**
 * The starter set from TMDB, or null when TMDB failed.
 *
 * "use cache" makes Next.js keep the answer, so TMDB is asked once and not on
 * every page view. A good answer is kept for weeks, because film details
 * rarely change. A failure is kept only for minutes, so we try again soon.
 * Films that are missing only Wikidata's facts are kept for hours.
 */
async function cachedStarterFilms(): Promise<Film[] | null> {
  "use cache";
  try {
    const { films, complete } = await loadStarterFilms(tmdbToken());
    if (complete) cacheLife("weeks");
    else cacheLife("hours");
    return films;
  } catch (error) {
    cacheLife("minutes");
    console.warn("Could not load films from TMDB, showing the demo films instead.", error);
    return null;
  }
}
