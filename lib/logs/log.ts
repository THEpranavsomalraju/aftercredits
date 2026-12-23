import { z } from "zod";
import {
  FILM_CUTS,
  HOW_WATCHED,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  REVIEW_MAX_CHARS,
  type FilmCut,
  type HowWatched,
} from "@/lib/config";
import { canPublish, charsToPublish, isValidRating } from "@/lib/reviews";
import type { Film } from "@/lib/films/types";

/** The few film details the log window needs. It leaves the scores out, because they stay hidden until the person rates. */
export type PickedFilm = Pick<Film, "id" | "title" | "year" | "director" | "accent" | "poster" | "tmdbId">;

/** The ids a log may carry for each optional detail. */
export const howWatchedSchema = z.enum(HOW_WATCHED.map((option) => option.id));
export const cutSchema = z.enum(FILM_CUTS.map((option) => option.id));

export function toPickedFilm(film: Film): PickedFilm {
  const { id, title, year, director, accent, poster, tmdbId } = film;
  return { id, title, year, director, accent, poster, tmdbId };
}

/** One short written detail: trimmed, at most `max` characters, and left out when nothing is written. */
function shortDetail(name: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, `${name} can be at most ${max} characters.`)
    .optional()
    .transform((value) => value || undefined);
}

const RATING_NEEDED = "Pick a rating from half a star to five stars.";

/** What a person sends when they save a log. The server checks every part. */
export const logSchema = z
  .object({
    filmId: z.string().min(1).max(64),
    rating: z.number().refine(isValidRating, RATING_NEEDED).optional(),
    text: z.string().trim().max(REVIEW_MAX_CHARS, `A review can be at most ${REVIEW_MAX_CHARS} characters.`),
    howWatched: howWatchedSchema.optional(),
    cut: cutSchema.optional(),
    /** Three short details in the person's own words. Each is left out when empty. */
    versionNote: shortDetail("The version note", LOG_VERSION_NOTE_MAX_CHARS),
    where: shortDetail("Where you saw it", LOG_WHERE_MAX_CHARS),
    /** Kept to the person who wrote it. See detailsForOthers. */
    watchedWith: shortDetail("Who you saw it with", LOG_WATCHED_WITH_MAX_CHARS),
    /** They stopped watching before the end. */
    didNotFinish: z.boolean().default(false),
    /** The whole log is kept to the person who wrote it. */
    onlyMe: z.boolean().default(false),
    /** What they wrote gives away the plot, so readers see it covered until they ask. */
    spoilers: z.boolean().default(false),
  })
  // A rating may be left out only for a film they did not finish.
  .refine((log) => log.didNotFinish || log.rating !== undefined, { path: ["rating"], message: RATING_NEEDED })
  // With nothing written there is nothing to cover.
  .transform((log) => ({ ...log, spoilers: marksSpoilers(log) }));

export type LogInput = z.infer<typeof logSchema>;

/** Does this log carry the spoiler mark? Only when something was written, because the mark is about the words. */
export function marksSpoilers(log: { text: string; spoilers?: boolean }): boolean {
  return Boolean(log.spoilers) && log.text.trim() !== "";
}

/**
 * The choices a person can make about a log. Left out means no.
 * `unpublished` keeps what they wrote to themself, however long it is: see lib/logs/mine.ts.
 */
export type LogChoices = { didNotFinish?: boolean; onlyMe?: boolean; unpublished?: boolean };

/**
 * Does this log's rating count toward the Everyone score?
 * Only when the film was finished, the log is not private, and the review is full and published.
 */
export function countsTowardEveryone(log: LogChoices & { text: string }): boolean {
  return !log.didNotFinish && !log.onlyMe && !log.unpublished && canPublish(log.text);
}

/**
 * Does this log's rating count toward a Your taste score?
 * Only when the film was finished. A rating for half a film says too little about taste.
 */
export function countsTowardTaste(log: LogChoices): boolean {
  return !log.didNotFinish;
}

export type LogAudience = "only you" | "everyone";

/**
 * Who can see this log: the film, the date, the rating and what was written.
 * A private log is seen by its author alone. It never appears on the home page,
 * a film page, the People page, or anyone else's view of the profile.
 * (Text too short to be a review stays a private note either way.)
 */
export function whoCanSee(log: LogChoices): LogAudience {
  return log.onlyMe ? "only you" : "everyone";
}

/**
 * A log as anyone but its author may see it: the same log without who they saw it with.
 * Who someone was with is theirs alone, even on a log that is otherwise public.
 * Anything that shows a log to other people (a film page, the review screen,
 * the home page, the People page) must pass it through here first.
 */
export function detailsForOthers<T extends { watchedWith?: string | null }>(log: T): Omit<T, "watchedWith"> {
  const { watchedWith, ...rest } = log;
  void watchedWith;
  return rest;
}

/** The line under the review box. It tells the person what happens to what they have typed so far. */
export function reviewHint(text: string, choices: LogChoices = {}): string {
  const empty = text.trim() === "";

  if (whoCanSee(choices) === "only you") {
    return empty ? "Optional. Only you will see what you write here." : "Only you can see this. It will not be published.";
  }

  if (canPublish(text)) {
    return countsTowardEveryone({ ...choices, text })
      ? "Ready to publish. Your rating counts toward the Everyone score."
      : "Ready to publish. A film you did not finish does not count toward any score.";
  }
  if (empty) {
    return choices.didNotFinish
      ? "Optional. Only full reviews are published."
      : "Optional. Only full reviews are published and count toward the Everyone score.";
  }
  const left = charsToPublish(text);
  return `${left} more ${left === 1 ? "character" : "characters"} to publish. Until then this is a private note.`;
}

/**
 * The line shown once a log is saved. It says what the log counts toward and who can see it.
 * `counted` is the server's answer to "does the rating count toward the Everyone score?".
 */
export function savedLine(choices: LogChoices, counted: boolean): string {
  const onlyYou = whoCanSee(choices) === "only you";

  if (choices.didNotFinish) {
    const line = "A film you did not finish does not count toward any score.";
    return onlyYou ? `${line} Only you can see this log.` : line;
  }
  if (onlyYou) return "Only you can see this log. It does not count toward the Everyone score.";
  return counted
    ? "Your rating counts toward the Everyone score."
    : "Write a full review any time and your rating joins the Everyone score.";
}

export type LogStatus =
  | "Reviewed"
  | "Private review"
  | "Private note"
  | "No review yet"
  | "Did not finish"
  | "Private"
  | "Private, did not finish";

/**
 * What a row on the profile says about a log, in one short status.
 *
 * - A private log says "Private", whatever was written. It never says "Private note" as well.
 * - A full review the person keeps to themself says "Private review". The log itself is not private.
 * - A film they did not finish says so here when it has a rating. Without a
 *   rating the row says it where the stars would be, and this goes back to
 *   describing the writing.
 */
export function logStatus(log: LogChoices & { text: string; rating?: number }): LogStatus {
  const saysDidNotFinish = Boolean(log.didNotFinish) && log.rating !== undefined;

  if (log.onlyMe) return saysDidNotFinish ? "Private, did not finish" : "Private";
  if (saysDidNotFinish) return "Did not finish";
  if (canPublish(log.text)) return log.unpublished ? "Private review" : "Reviewed";
  return log.text.trim() === "" ? "No review yet" : "Private note";
}

/** The details a person can give about how they watched a film. All optional. */
export type WatchDetails = {
  howWatched?: HowWatched | null;
  cut?: FilmCut | null;
  versionNote?: string | null;
  where?: string | null;
  watchedWith?: string | null;
};

/**
 * The optional details of a log as one quiet line, for its author:
 * "On 70mm, director’s cut; 4K restoration; Prism Cinema; With Maya".
 * Empty when the person gave none. What they typed is used as they typed it.
 * For anyone else, pass the log through detailsForOthers first.
 */
export function watchDetailsLine(details: WatchDetails): string {
  const how = HOW_WATCHED.find((option) => option.id === details.howWatched)?.label;
  const cut = FILM_CUTS.find((option) => option.id === details.cut)?.label;
  const watchedWith = details.watchedWith?.trim();
  const parts = [
    how && cut ? `${how}, ${cut.charAt(0).toLowerCase()}${cut.slice(1)}` : (how ?? cut),
    details.versionNote?.trim(),
    details.where?.trim(),
    watchedWith ? `With ${watchedWith}` : "",
  ];
  return parts.filter(Boolean).join("; ");
}

/**
 * Everything chosen behind "Add details" as one quiet line, shown while it is folded shut:
 * "On 70mm, director’s cut; Prism Cinema; Did not finish; Only you can see this; Gives away the plot".
 */
export function chosenDetailsLine(log: LogChoices & WatchDetails & { spoilers?: boolean }): string {
  const parts = [
    watchDetailsLine(log),
    log.didNotFinish ? "Did not finish" : "",
    log.onlyMe ? "Only you can see this" : "",
    log.spoilers ? "Gives away the plot" : "",
  ];
  return parts.filter(Boolean).join("; ");
}
