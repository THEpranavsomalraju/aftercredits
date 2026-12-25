import { z } from "zod";
import {
  FILM_CUTS,
  HOW_WATCHED,
  LOG_DETAILS_LINE_MAX_CHARS,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  REVIEW_MAX_CHARS,
  type FilmCut,
  type HowWatched,
} from "@/lib/config";
import { canPublish, isValidRating } from "@/lib/reviews";
import type { Film, ListedFilm } from "@/lib/films/types";
import { DETAIL_SLOTS, readDetails, type DetailsFix } from "./details";

/** The few film details the log window needs. It leaves the scores out, because they stay hidden until the person rates. */
export type PickedFilm = ListedFilm;

/** The ids a log may carry for each optional detail. */
export const howWatchedSchema = z.enum(HOW_WATCHED.map((option) => option.id));
export const cutSchema = z.enum(FILM_CUTS.map((option) => option.id));

export function toPickedFilm(film: Film): PickedFilm {
  const { id, title, year, director, accent, poster, tmdbId } = film;
  return { id, title, year, director, accent, poster, tmdbId };
}

/**
 * Text without the character U+0000. Postgres cannot keep that character in any text, nobody types it, and it
 * shows as nothing, so a line asking a person to remove it would ask for something they cannot see. It is taken
 * out before anything else is checked, wherever a log's text is read: the log window and every route.
 */
export function withoutNul(text: string): string {
  return text.replaceAll("\u0000", "");
}

/** The start of every rule for text a log keeps: the character above taken out, then trimmed. */
export function logText() {
  return z.string().overwrite(withoutNul).trim();
}

/** The words of one short written detail: trimmed, and at most `max` characters. */
export function shortText(name: string, max: number) {
  return logText().max(max, `${name} can be at most ${max} characters.`);
}

/** One short written detail, left out when nothing is written. */
function shortDetail(name: string, max: number) {
  return shortText(name, max)
    .optional()
    .transform((value) => value || undefined);
}

/** The three short details by the names a person reads, each with its longest length. */
export const SHORT_DETAILS = {
  versionNote: ["The version note", LOG_VERSION_NOTE_MAX_CHARS],
  where: ["Where you saw it", LOG_WHERE_MAX_CHARS],
  watchedWith: ["Who you saw it with", LOG_WATCHED_WITH_MAX_CHARS],
} as const;

/** A newline in the details line becomes a space. The log window's line cannot hold one, but a paste can. */
function onOneLine(line: string): string {
  return line.replace(/\s*[\r\n]+\s*/g, " ");
}

/** The words of a details line: where and how they watched it, as they wrote it. See lib/logs/details.ts. */
export function detailsLineText() {
  return shortText("The details", LOG_DETAILS_LINE_MAX_CHARS).overwrite(onOneLine);
}

/**
 * What a person corrected by hand in what the log window understood of their details line (DetailsFix).
 * Strict, so a key that is not one of these is refused. Whether it fits the line is checked with the line.
 */
export const detailsFixSchema = z.strictObject({
  howWatched: howWatchedSchema.nullable().optional(),
  cut: cutSchema.nullable().optional(),
  rewatch: z.literal(false).optional(),
  // A line has at most a few written parts, and each can be moved once.
  moved: z
    .array(z.strictObject({ text: logText().min(1).max(LOG_DETAILS_LINE_MAX_CHARS), to: z.enum(DETAIL_SLOTS) }))
    .max(LOG_DETAILS_LINE_MAX_CHARS)
    .optional(),
});

/** The line a person reads when a correction does not fit the line it came with. The log window never sends one. */
export const DETAILS_NOT_SAVED = "The details didn’t save. Check them and try again.";

/**
 * The details line and its corrections, as a new log carries them. When a log has a line, the server sorts it
 * into how, cut, version note, where, who with and rewatch, and whatever was sent for those is not used.
 */
export const detailsFields = {
  detailsLine: detailsLineText()
    .optional()
    .transform((value) => value || undefined),
  detailsFix: detailsFixSchema.optional(),
};

/** True when the corrections fit the line they came with. Corrections with no line fit nothing. */
export function fixFitsLine(line: string | null | undefined, fix: DetailsFix | undefined): boolean {
  if (fix === undefined) return true;
  return typeof line === "string" && line !== "" && !readDetails(line, fix).stale;
}

/** The line a person reads when a finished film has no rating. */
export const RATING_NEEDED = "Pick a rating.";

/** A log made in the log window always has the day it was watched. */
export const DATE_NEEDED = "Pick a date.";

/**
 * The fields of a log that a person fills in, apart from which film it is and when they saw it.
 * A plain object, so the log window's action and the API routes (lib/logs/wire.ts) build on one set of rules.
 */
export const logFields = {
  rating: z.number().refine(isValidRating, RATING_NEEDED).optional(),
  text: logText().max(REVIEW_MAX_CHARS, `A review can be at most ${REVIEW_MAX_CHARS} characters.`),
  howWatched: howWatchedSchema.optional(),
  cut: cutSchema.optional(),
  /** Three short details in the person's own words. Each is left out when empty. */
  versionNote: shortDetail(...SHORT_DETAILS.versionNote),
  where: shortDetail(...SHORT_DETAILS.where),
  /** Kept to the person who wrote it. See detailsForOthers. */
  watchedWith: shortDetail(...SHORT_DETAILS.watchedWith),
  /** They stopped watching before the end. */
  didNotFinish: z.boolean().default(false),
  /** The whole log is kept to the person who wrote it. */
  onlyMe: z.boolean().default(false),
  /** What they wrote is marked as a spoiler, so readers see it covered until they ask. */
  spoilers: z.boolean().default(false),
};

/** What the closing rules read. */
type RuledLog = {
  rating?: number;
  text: string;
  didNotFinish: boolean;
  spoilers: boolean;
  howWatched?: HowWatched;
  cut?: FilmCut;
  versionNote?: string;
  where?: string;
  watchedWith?: string;
  detailsLine?: string;
  detailsFix?: DetailsFix;
};

/**
 * The details of a log as they are saved. With a details line, they are sorted from the line here, on the server,
 * and what the browser showed as understood was only a preview. Without one, they are whatever was sent, and
 * the log is not marked a rewatch.
 */
function sortedFromLine(log: RuledLog): Pick<RuledLog, "howWatched" | "cut" | "versionNote" | "where" | "watchedWith"> & { rewatch?: boolean } {
  if (log.detailsLine === undefined) return {};
  const sorted = readDetails(log.detailsLine, log.detailsFix).sorted;
  return {
    howWatched: sorted.howWatched ?? undefined,
    cut: sorted.cut ?? undefined,
    versionNote: sorted.versionNote || undefined,
    where: sorted.where || undefined,
    watchedWith: sorted.watchedWith || undefined,
    rewatch: sorted.rewatch,
  };
}

/**
 * Adds the rules that look at more than one field, to any schema that has the fields above:
 * a rating unless they did not finish, corrections that fit the details line, the details sorted from
 * that line, and the spoiler mark only with words.
 */
export function withLogRules<Schema extends z.ZodType<RuledLog>>(fields: Schema) {
  return (
    fields
      // A rating may be left out only for a film they did not finish.
      .refine((log) => log.didNotFinish || log.rating !== undefined, { path: ["rating"], message: RATING_NEEDED })
      .refine((log) => fixFitsLine(log.detailsLine, log.detailsFix), { path: ["detailsFix"], message: DETAILS_NOT_SAVED })
      // With nothing written there is nothing to cover.
      .transform((log) => ({ ...log, ...sortedFromLine(log), spoilers: marksSpoilers(log) }))
  );
}

/** What a person sends when they save a log in the log window. The server checks every part. */
export const logSchema = withLogRules(z.object({ filmId: z.string().min(1).max(64), ...logFields, ...detailsFields }));

export type LogInput = z.infer<typeof logSchema>;

/** Does this log carry the spoiler mark? Only when something was written, because the mark is about the words. */
export function marksSpoilers(log: { text: string; spoilers?: boolean }): boolean {
  return Boolean(log.spoilers) && log.text.trim() !== "";
}

/**
 * The choices a person can make about a log. Left out means no.
 * `unpublished` keeps what they wrote to themself: see lib/logs/mine.ts.
 */
export type LogChoices = { didNotFinish?: boolean; onlyMe?: boolean; unpublished?: boolean };

/**
 * Does this log's rating count toward the Everyone score?
 * Only when the film was finished, the log is not private, and it has a published review.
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
 */
export function whoCanSee(log: LogChoices): LogAudience {
  return log.onlyMe ? "only you" : "everyone";
}

/**
 * A log as anyone but its author may see it: the same log without who they saw it with, and without the
 * details line, which can say who that was.
 * Who someone was with is theirs alone, even on a log that is otherwise public.
 * Anything that shows a log to other people (a film page, the review screen,
 * the home page, the People page) must pass it through here first.
 */
export function detailsForOthers<T extends { watchedWith?: string | null; detailsLine?: string | null }>(log: T): Omit<T, "watchedWith" | "detailsLine"> {
  const { watchedWith, detailsLine, ...rest } = log;
  void watchedWith;
  void detailsLine;
  return rest;
}

/**
 * The line shown once a log is saved: whether the rating is in the Everyone score, and what would put it there.
 * `counted` is the server's answer to "does the rating count toward the Everyone score?".
 * Empty for a private log and for a film they did not finish. Each of those ticks already says it counts toward nothing.
 */
export function savedLine(choices: LogChoices, counted: boolean): string {
  if (choices.didNotFinish || whoCanSee(choices) === "only you") return "";
  return counted
    ? "Your rating counts toward the Everyone score."
    : "Your rating counts toward the Everyone score once it has a published review.";
}

export type LogStatus =
  | "Reviewed"
  | "Private review"
  | "No review yet"
  | "Did not finish"
  | "Private"
  | "Private, did not finish";

/**
 * What a row on the profile says about a log, in one short status.
 *
 * - A private log says "Private", whatever was written.
 * - A review the person keeps to themself says "Private review". The log itself is not private.
 * - A film they did not finish says so here when it has a rating. Without a
 *   rating the row says it where the stars would be, and this goes back to
 *   describing the writing.
 */
export function logStatus(log: LogChoices & { text: string; rating?: number }): LogStatus {
  const saysDidNotFinish = Boolean(log.didNotFinish) && log.rating !== undefined;

  if (log.onlyMe) return saysDidNotFinish ? "Private, did not finish" : "Private";
  if (saysDidNotFinish) return "Did not finish";
  if (!canPublish(log.text)) return "No review yet";
  return log.unpublished ? "Private review" : "Reviewed";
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
 * How a film was seen, as anyone but the log's author may read it, for the line beside a review:
 * "On 70mm, director’s cut; Prism Cinema; Rewatch". Who they saw it with is never in it, whatever is passed.
 * A film the writer did not finish says so at the end.
 */
export function seenLine(log: WatchDetails & { rewatch?: boolean; didNotFinish?: boolean }): string {
  return [watchDetailsLine(detailsForOthers(log)), log.rewatch ? "Rewatch" : "", log.didNotFinish ? "Did not finish" : ""].filter(Boolean).join("; ");
}

/**
 * A log the person just saved, as one quiet line for them alone, under the film in the log window:
 * "On 35mm, director’s cut; the Prism; With Maya; Rewatch; Only you can see this".
 */
export function savedDetailsLine(log: LogChoices & WatchDetails & { rewatch?: boolean }): string {
  const parts = [
    watchDetailsLine(log),
    log.rewatch ? "Rewatch" : "",
    log.didNotFinish ? "Did not finish" : "",
    log.onlyMe ? "Only you can see this" : "",
  ];
  return parts.filter(Boolean).join("; ");
}
