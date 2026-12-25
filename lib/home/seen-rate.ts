import type { ListedFilm } from "@/lib/films/types";
import { addLog, logsOfFilm, type LogFilm, type MyLog } from "@/lib/logs/mine";

// A rating given on "Seen any of these?" (#336). It is a log like any other, kept through the one seam for logs
// (lib/logs/store.ts) and checked on the server by the route every log without a watch date goes through
// (POST /api/v1/me/logs/batch). A plain function, so the rule is tested without a browser.

/** The little of a film a log carries (LogFilm in lib/logs/mine.ts), from a film as a row shows it. */
export function logFilmOf(film: ListedFilm): LogFilm {
  return {
    filmId: film.id,
    title: film.title,
    year: film.year,
    accent: film.accent,
    ...(film.tmdbId !== undefined && { tmdbId: film.tmdbId }),
    ...(film.director && { director: film.director }),
    ...(film.poster && { poster: film.poster }),
  };
}

export type Rated = {
  /** The logs with the rating in them. The very same list when nothing changed. */
  logs: MyLog[];
  /** The log that holds the rating now. Null when the log is full and the film had none. */
  log: MyLog | null;
  /** True when this made a log, and false when it changed the rating of one. */
  added: boolean;
};

/**
 * A person's logs with one film rated.
 *
 * A film they have no log of gets one: the rating, no words, and NO WATCH DATE. The page asks what they have
 * seen, not what they watched today, and a date they did not give would be made up. It is the same log a file
 * brings for a film with no date. A log with no date is nobody's news (latelyFor in lib/people/lately.ts).
 *
 * A film they already have a log of keeps that log, the newest one, with its rating changed. So a second
 * press on the stars corrects the first, and never logs the film twice.
 */
export function withRating(logs: MyLog[], film: ListedFilm, rating: number, made: { id: string; at: string }): Rated {
  const [newest] = logsOfFilm(logs, { filmId: film.id, tmdbId: film.tmdbId });
  if (newest) {
    if (newest.rating === rating) return { logs, log: newest, added: false };
    const log = { ...newest, rating };
    return { logs: logs.map((one) => (one === newest ? log : one)), log, added: false };
  }

  const log: MyLog = { id: made.id, film: logFilmOf(film), rating, text: "", loggedAt: made.at };
  const next = addLog(logs, log);
  return next === logs ? { logs, log: null, added: false } : { logs: next, log, added: true };
}
