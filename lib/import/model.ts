import type { ImportedDiaryEntry } from "@/lib/letterboxd/parse";
import { filmIdForTmdb, filmKeyOf, tidyTags, type LogFilm, type LogToAdd } from "@/lib/logs/mine";
import { LOG_STORED_TEXT_MAX_CHARS } from "@/lib/config";
import type { MatchedFilm } from "./match";
import type { SourceFilm } from "./sources/types";

// Turning what a file says into logs. A file names films and, when it has them, the days
// each was watched. Here every viewing becomes one log, and a film with no dated viewing
// becomes one log without a date. Everything is a plain function of what it is given.

/** One viewing as a file tells it: a log that does not yet know which TMDB film it is about. */
export type FileEntry = Omit<LogToAdd, "film">;

/** What the person chose for the reviews in a file. */
export type ReviewChoice = "private" | "publish";

// The parsers tell films apart by title and year, so the diary is looked up the same way.
const key = (film: { title: string; year: number | null }) => `${film.title.toLowerCase()}|${film.year ?? ""}`;

/** The dated viewings of one film, out of what diaryByFilm made. */
export function viewingsOf(byFilm: Map<string, ImportedDiaryEntry[]>, film: { title: string; year: number | null }): ImportedDiaryEntry[] {
  return byFilm.get(key(film)) ?? [];
}

/** Every film's dated viewings, by the film's title and year, in the diary's own order (oldest first). */
export function diaryByFilm(diary: ImportedDiaryEntry[]): Map<string, ImportedDiaryEntry[]> {
  const byFilm = new Map<string, ImportedDiaryEntry[]>();
  for (const entry of diary) {
    const mine = byFilm.get(key(entry));
    if (mine) mine.push(entry);
    else byFilm.set(key(entry), [entry]);
  }
  return byFilm;
}

const words = (text: string | null | undefined) => (text ?? "").slice(0, LOG_STORED_TEXT_MAX_CHARS);

/**
 * The logs one film of a file becomes, newest first, and whether its rating was left out.
 *
 * - A film from our own download comes with its logs as they were (`film.entries`), and they are used as they are.
 * - A film with no dated viewing becomes ONE log without a date, with the film's rating and its writing.
 *   So a film that is only in a ratings file or a watched file is never dropped.
 * - Otherwise each dated viewing becomes one log, with the rating, the writing, the rewatch mark
 *   and the tags that viewing had. A VIEWING'S OWN RATING BELONGS TO THAT VIEWING and is never replaced.
 * - The film's own rating (a Letterboxd export keeps it in ratings.csv) goes on the newest viewing
 *   when that viewing has none. When the newest viewing has a different rating of its own, the
 *   viewing's rating stays and `ratingLeftOut` is true, so the person can be told.
 * - Writing with no watch date goes on the newest viewing that has no writing. When every
 *   viewing has its own, it becomes one more log without a date, so no review is lost.
 */
export function entriesOf(film: SourceFilm, viewings: ImportedDiaryEntry[] = []): { entries: FileEntry[]; ratingLeftOut: boolean } {
  if (film.entries) return { entries: film.entries, ratingLeftOut: false };

  if (viewings.length === 0) {
    const text = words(film.undatedReview ?? film.review);
    return { entries: [{ ...(film.rating !== null && { rating: film.rating }), text }], ratingLeftOut: false };
  }

  const entries: FileEntry[] = [...viewings]
    .sort((a, b) => b.watchedOn.localeCompare(a.watchedOn))
    .map((viewing) => {
      const tags = tidyTags(viewing.tags ?? []);
      return {
        watchedOn: viewing.watchedOn,
        ...(viewing.rating !== null && { rating: viewing.rating }),
        text: words(viewing.review),
        ...(viewing.rewatch && { rewatch: true as const }),
        ...(tags.length > 0 && { tags }),
      };
    });

  let ratingLeftOut = false;
  if (film.rating !== null) {
    if (entries[0].rating === undefined) entries[0] = { ...entries[0], rating: film.rating };
    else ratingLeftOut = entries[0].rating !== film.rating;
  }

  // A reader that does not tell dated writing from undated gives only `review`. It is then
  // undated when no viewing carries the same words.
  const loose =
    film.undatedReview !== undefined
      ? words(film.undatedReview)
      : film.review !== null && !viewings.some((viewing) => viewing.review === film.review)
        ? words(film.review)
        : "";
  if (loose !== "") {
    const empty = entries.findIndex((entry) => entry.text === "");
    if (empty === -1) entries.push({ text: loose });
    else entries[empty] = { ...entries[empty], text: loose };
  }
  return { entries, ratingLeftOut };
}

/** The film a log is about, from the TMDB film it was matched to. We look for no page of our own for it. */
export function toLogFilm(match: MatchedFilm): LogFilm {
  return {
    filmId: filmIdForTmdb(match.tmdbId),
    tmdbId: match.tmdbId,
    title: match.title,
    ...(match.year !== undefined && { year: match.year }),
    ...(match.poster && { poster: match.poster }),
  };
}

/**
 * A file's entries with the person's choice for the writing put on them: kept private, or published.
 * Writing too short to publish is a private note either way (see canPublish), so the choice only
 * matters for the long ones. A log from our own download says for itself, and is left as it is.
 */
export function withChoice(entries: FileEntry[], reviews: ReviewChoice, asTheyWere = false): FileEntry[] {
  if (asTheyWere) return entries;
  return entries.map((entry) => {
    const { unpublished, ...rest } = entry;
    void unpublished;
    return entry.text.trim() !== "" && reviews === "private" ? { ...rest, unpublished: true as const } : rest;
  });
}

/** A file's entries for one film as logs of the TMDB film it turned out to be. */
export function toLogs(entries: FileEntry[], match: MatchedFilm): LogToAdd[] {
  const film = toLogFilm(match);
  return entries.map((entry) => ({ ...entry, film }));
}

export type LogsToKeep = {
  /** Every log the file's found films become. */
  logs: LogToAdd[];
  /** How many different films those logs are of. */
  films: number;
  /** How many films have a rating of their own that differs from the rating on their newest viewing, and so was left out. */
  ratingsLeftOut: number;
};

/**
 * The logs to keep from a file. `chosen` has one entry per film in the file, in the same
 * order: the TMDB film it was matched to, or null for a film to leave out.
 *
 * Two films in the file can turn out to be the same TMDB film. Their logs are then logs of
 * one film: two on the same day become one, and so do two without a date. The first one
 * stays, and takes the rating and the writing of the second only where it has none.
 * Logs from our own download carry their own ids and are never folded into each other.
 */
export function logsToKeep(
  whole: { films: SourceFilm[]; diary: ImportedDiaryEntry[] },
  chosen: (MatchedFilm | null)[],
  reviews: ReviewChoice = "private",
): LogsToKeep {
  const diary = diaryByFilm(whole.diary);
  const logs: LogToAdd[] = [];
  // Where each film's log for each day is in `logs`. "" is the day of a log without a date.
  const placed = new Map<string, number>();
  const films = new Set<string>();
  let ratingsLeftOut = 0;

  whole.films.forEach((film, index) => {
    const match = chosen[index];
    if (!match) return;
    const { entries, ratingLeftOut } = entriesOf(film, diary.get(key(film)));
    if (ratingLeftOut) ratingsLeftOut++;

    for (const log of toLogs(withChoice(entries, reviews, film.entries !== undefined), match)) {
      films.add(filmKeyOf(log.film));
      const place = `${filmKeyOf(log.film)}|${log.watchedOn ?? ""}`;
      const at = log.id === undefined ? placed.get(place) : undefined;
      if (at === undefined) {
        if (log.id === undefined) placed.set(place, logs.length);
        logs.push(log);
        continue;
      }
      const first = logs[at];
      logs[at] = {
        ...first,
        ...(first.rating === undefined && log.rating !== undefined && { rating: log.rating }),
        ...(first.text === "" && log.text !== "" && { text: log.text, ...(log.unpublished && { unpublished: true as const }) }),
      };
    }
  });
  return { logs, films: films.size, ratingsLeftOut };
}
