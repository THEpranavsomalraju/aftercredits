import { databaseConfigured } from "@/lib/db";
import { demoLogs } from "@/lib/demo/logs";
import { demoFollowing } from "@/lib/demo/people";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import { supabaseConfigured } from "@/lib/supabase/env";
import { tmdbToken } from "@/lib/tmdb/client";
import type { MyLog } from "./mine";
import { toCatalogueFilm, type CatalogueFilm } from "./view";

// What the server hands the screens that show a person's own logs.
//
// The logs themselves are not here. The browser reads them through the one seam in lib/logs/store.ts, from the
// person's account or from the browser itself. This file only gives what the browser cannot know: the films we
// have pages for, and the made-up log that stands in on laptops and preview links.

/**
 * True on a copy of the site where a person's logs are kept in their account: it has sign-in and a database.
 * It is the same test GET /api/v1/me/logs answers by, for a page that is drawn before anybody has signed in.
 */
export function logsKeptInAccount(): boolean {
  return supabaseConfigured && databaseConfigured();
}

/** The moment every stand-in log says it was made. A fixed one, so the page is the same on every draw. */
const STAND_IN_MADE = "2025-12-20T12:00:00.000Z";

/**
 * The made-up log from design/demo.html, in the shape a person's own logs have.
 *
 * WHEN IT SHOWS: only on laptops and preview links (the live site gets none), and only while
 * the person has no log of their own in this browser. It is never mixed with their own logs:
 * the first film they log or bring over replaces all of it (see useMyLogs in lib/logs/use-my-logs.ts).
 */
export async function getStandInLogs(): Promise<MyLog[]> {
  if (isLiveSite()) return [];
  const films = await getDevFilms();
  return demoLogs.flatMap((log) => {
    const film = films.find((one) => one.id === log.filmId);
    if (!film) return [];
    const { filmId, didNotFinish, onlyMe, ...rest } = log;
    return [
      {
        ...rest,
        ...(didNotFinish && { didNotFinish: true as const }),
        ...(onlyMe && { onlyMe: true as const }),
        film: {
          filmId,
          title: film.title,
          year: film.year,
          ...(film.tmdbId !== undefined && { tmdbId: film.tmdbId }),
          ...(film.director && { director: film.director }),
          ...(film.poster && { poster: film.poster }),
          accent: film.accent,
        },
        loggedAt: STAND_IN_MADE,
      },
    ];
  });
}

/** What the screens need to draw a person's logs, besides the logs. */
export type LogSurroundings = {
  /** The stand-in log. See getStandInLogs for when it shows. */
  standIn: MyLog[];
  /** The films we have pages for. Empty on the live site, which has none yet. */
  films: CatalogueFilm[];
  /** True when any film TMDB knows has a page here (see getFilm in lib/films/source.ts). It takes the TMDB token. */
  everyFilmHasPage: boolean;
};

export async function getLogSurroundings(): Promise<LogSurroundings> {
  const films = isLiveSite() ? [] : (await getDevFilms()).map(toCatalogueFilm);
  return { standIn: await getStandInLogs(), films, everyFilmHasPage: tmdbToken() !== "" };
}

/** How many people the signed-in person follows. The demo's number for now, and none on the live site. */
export async function getMyFollowingCount(): Promise<number> {
  return isLiveSite() ? 0 : demoFollowing.length;
}
