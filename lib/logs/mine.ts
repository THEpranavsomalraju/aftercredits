import { z } from "zod";
import {
  IMPORT_TITLE_MAX_CHARS,
  LOG_DETAILS_LINE_MAX_CHARS,
  LOG_STORED_TEXT_MAX_CHARS,
  LOG_TAG_MAX_CHARS,
  LOG_TAGS_MAX,
  LOG_VERSION_NOTE_MAX_CHARS,
  LOG_WATCHED_WITH_MAX_CHARS,
  LOG_WHERE_MAX_CHARS,
  LOGS_MAX,
} from "@/lib/config";
import { canPublish, isValidRating } from "@/lib/reviews";
import { cutSchema, howWatchedSchema } from "./log";

// A person's own log: every film they logged, whatever made the log. The log window makes
// one at a time. A file they bring from another place makes many at once. Both end up as
// the same thing, in the same place (lib/logs/store.ts), and no screen tells them apart.
//
// Everything here is a plain function of what it is given. Nothing reads the clock, the
// browser or the network, and nothing makes an id: `now` and new ids are always passed in.

const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

// Posters are drawn by next/image, which refuses any address that is not on TMDB's image server.
const TMDB_IMAGES = "https://image.tmdb.org/t/p/";

/**
 * The little of a film a log carries, so its row can be drawn without looking anything up.
 * A film from a file has no page in our catalogue, so there may be nowhere to look.
 */
export const logFilmSchema = z.object({
  /** The film's id in our catalogue. A film we have no page for gets "tmdb-" and its TMDB id. */
  filmId: z.string().min(1).max(64),
  tmdbId: z.number().int().positive().optional(),
  title: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS),
  year: z.number().int().optional(),
  director: z.string().min(1).max(IMPORT_TITLE_MAX_CHARS).optional(),
  poster: z.string().startsWith(TMDB_IMAGES).max(300).optional(),
  /** The film's own color, for its stars and for a poster with no image. */
  accent: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});

export type LogFilm = z.infer<typeof logFilmSchema>;

/**
 * The details a person can give about one watch: how, which cut, the three written details,
 * and the three choices. Every part is optional, and a choice that is left out means no.
 */
export const logDetailsSchema = z.object({
  howWatched: howWatchedSchema.optional(),
  cut: cutSchema.optional(),
  versionNote: z.string().min(1).max(LOG_VERSION_NOTE_MAX_CHARS).optional(),
  where: z.string().min(1).max(LOG_WHERE_MAX_CHARS).optional(),
  /** Who they saw it with. Only the person themself ever sees this. */
  watchedWith: z.string().min(1).max(LOG_WATCHED_WITH_MAX_CHARS).optional(),
  /**
   * Where and how they watched it, exactly as they wrote it in the log window. The parts above are sorted from
   * it (lib/logs/details.ts). It can say who they were with, so only the person themself ever sees this either.
   * Missing on a log from a file, and on one made before the line existed.
   */
  detailsLine: z.string().min(1).max(LOG_DETAILS_LINE_MAX_CHARS).optional(),
  didNotFinish: z.literal(true).optional(),
  onlyMe: z.literal(true).optional(),
  spoilers: z.literal(true).optional(),
});

export type LogDetails = z.infer<typeof logDetailsSchema>;

const tagsSchema = z.array(z.string().min(1).max(LOG_TAG_MAX_CHARS)).max(LOG_TAGS_MAX);

/** What one log says, apart from which film it is about and how it is kept. */
const logWordsSchema = logDetailsSchema.extend({
  rating: z.number().refine(isValidRating).optional(),
  /** The day they watched it, as year-month-day. Missing when a file had a film with no date. */
  watchedOn: z.string().regex(DAY_SHAPE).optional(),
  /** What they wrote. "" when they wrote nothing. */
  text: z.string().max(LOG_STORED_TEXT_MAX_CHARS),
  /** True when a file said this watch was not their first. See isRewatch for the other way a log is one. */
  rewatch: z.literal(true).optional(),
  tags: tagsSchema.optional(),
  /**
   * True when the person keeps the words to themself. This is the one field that says so, for
   * words written here and words brought from another place alike. Words not marked this way
   * are published, unless the whole log is private (onlyMe). With the mark only the person can
   * read them, and the rating does not count toward the Everyone score.
   */
  unpublished: z.literal(true).optional(),
});

/** One log as the browser keeps it. */
export const myLogSchema = logWordsSchema.extend({
  id: z.string().min(1).max(64),
  film: logFilmSchema,
  /** When it was put in the log, as a full date and time: "2026-12-22T19:30:00.000Z". */
  loggedAt: z.iso.datetime(),
  /**
   * Which import added it, when one did. It is here for two reasons. Undoing an import removes
   * exactly what it added. And a log with an import is not news: a feed, "Friends just watched"
   * or anything like a notification must leave it out, because a person who brings ten years of
   * films did not watch them all today. It is never shown, and nothing else may read it.
   */
  importId: z.string().min(1).max(64).optional(),
  /**
   * True when the account says this log was changed after it was first saved (toMyLog in lib/logs/saved.ts).
   * Undoing an import leaves such a log alone: what it says now is the person's. Only the account sets it, it is
   * never sent back, and a log the browser keeps never has it.
   */
  edited: z.literal(true).optional(),
});

export type MyLog = z.infer<typeof myLogSchema>;

/** A checked log in the shape the person's own log keeps it: a choice that is "no" is left out. */
export type CheckedLog = Pick<
  MyLog,
  "rating" | "text" | "howWatched" | "cut" | "versionNote" | "where" | "watchedWith" | "detailsLine" | "didNotFinish" | "onlyMe" | "spoilers" | "rewatch"
>;

/** What the rules in lib/logs/log.ts give back for a log that passed them: every choice is a plain yes or no. */
type RuledWords = Omit<CheckedLog, "didNotFinish" | "onlyMe" | "spoilers" | "rewatch"> & {
  didNotFinish: boolean;
  onlyMe: boolean;
  spoilers: boolean;
  /** True when the details line says so. Left out by a log that has no line. */
  rewatch?: boolean;
};

/** A log that passed the rules, in the shape the person's own log keeps it. Anything else it carried is dropped. */
export function toCheckedLog(log: RuledWords): CheckedLog {
  const { rating, text, howWatched, cut, versionNote, where, watchedWith, detailsLine, didNotFinish, onlyMe, spoilers, rewatch } = log;
  const words = { rating, text, howWatched, cut, versionNote, where, watchedWith, detailsLine };
  // Left out, not set to undefined, so the log reads the same before and after it is kept.
  const kept = Object.fromEntries(Object.entries(words).filter(([, value]) => value !== undefined)) as typeof words;
  return {
    ...kept,
    ...(didNotFinish && { didNotFinish: true as const }),
    ...(onlyMe && { onlyMe: true as const }),
    ...(spoilers && { spoilers: true as const }),
    ...(rewatch && { rewatch: true as const }),
  };
}

/**
 * A log on its way in from a file. It has no import yet. Only a log from our own download
 * comes with its id and the moment it was first made, so it can come back as what it was.
 */
export const logToAddSchema = logWordsSchema.extend({
  film: logFilmSchema,
  id: z.string().min(1).max(64).optional(),
  loggedAt: z.iso.datetime().optional(),
});

export type LogToAdd = z.infer<typeof logToAddSchema>;

/** The log before anything is known: on the server, and in a browser that has logged nothing. */
export const NO_LOGS: MyLog[] = [];

/** What is needed to tell which film a log is about. */
export type FilmRef = Pick<LogFilm, "filmId" | "tmdbId">;

/**
 * One name for a film, however it was reached. The same film can be logged from its own page
 * (by our id) and brought in a file (by TMDB's id), so TMDB's id is used whenever there is one.
 */
export function filmKeyOf(film: FilmRef): string {
  return film.tmdbId === undefined ? `id:${film.filmId}` : `tmdb:${film.tmdbId}`;
}

/** The id a film gets when we have no page for it. The same rule as Want to watch (lib/saved/model.ts). */
export function filmIdForTmdb(tmdbId: number): string {
  return `tmdb-${tmdbId}`;
}

/**
 * Reads the log as the browser kept it. Never throws: anything that is not a list gives no
 * logs, an entry that is not a log is dropped on its own, and no id is there twice.
 */
export function parseLogs(stored: unknown): MyLog[] {
  if (!Array.isArray(stored)) return NO_LOGS;
  const logs: MyLog[] = [];
  const ids = new Set<string>();
  for (const entry of stored) {
    const parsed = myLogSchema.safeParse(entry);
    if (!parsed.success || ids.has(parsed.data.id)) continue;
    ids.add(parsed.data.id);
    logs.push(parsed.data);
  }
  return logs.length === 0 ? NO_LOGS : logs.slice(0, LOGS_MAX);
}

/** True when the log holds as many logs as it may. */
export function isLogFull(logs: MyLog[]): boolean {
  return logs.length >= LOGS_MAX;
}

/** The log with one more log in it. The same list comes back when it is full or the id is taken. */
export function addLog(logs: MyLog[], log: MyLog): MyLog[] {
  if (isLogFull(logs) || logs.some((one) => one.id === log.id)) return logs;
  return [...logs, log];
}

export type AddResult = {
  /** The log afterwards. The very same list as before when nothing changed. */
  logs: MyLog[];
  /** The logs this added. */
  added: MyLog[];
  /** How many logs were here already, and so were left exactly as they are. */
  alreadyHere: number;
  /** How many logs did not fit, because the log is full. */
  noRoom: number;
  /** The logs that had no watch date and were given one, as they were before, so that can be taken back. */
  before: MyLog[];
  /** Those same logs as this left them, in the same order, so a later change to one can be told from this. */
  filled: MyLog[];
};

/** A log with nothing in it yet that a newer file can fill in: no date, and put here by a file. */
function canFill(log: MyLog): boolean {
  return log.watchedOn === undefined && log.importId !== undefined;
}

/** An undated log given the day of `from`, and anything else it was missing. What it already says is kept. */
function fill(log: MyLog, from: LogToAdd): MyLog {
  const { id, loggedAt, film, ...words } = from;
  void id;
  void loggedAt;
  void film;
  const mine = Object.fromEntries(Object.entries(log).filter(([, value]) => value !== undefined)) as MyLog;
  // The words and their two marks travel together: taking the file's words takes whether they are
  // published and whether they are marked as a spoiler. Words already here keep their own marks.
  const { unpublished, spoilers, text, ...rest } = words;
  if (log.text !== "") return { ...rest, ...mine };
  return { ...rest, ...mine, text, ...(unpublished && { unpublished }), ...(spoilers && { spoilers }) };
}

/**
 * Puts the logs from a file into the log, under one import.
 *
 * AN IMPORT ONLY ADDS. A log that is here already is never changed, so nothing a person did
 * here can be overwritten by a file, and bringing the same file twice changes nothing.
 *
 * A log from the file is here already when:
 * - it carries an id (our own download) and a log with that id is here, or
 * - it has a watch date, and the same film has a log on that day that no other log of this file stands for, or
 * - it has no watch date, and the same film has any log at all.
 *
 * A log here stands for one log of the file, not for all of them: two logs of one film on one day in the file
 * need two here. So when only one of the two was kept the first time, bringing the file again adds the other.
 *
 * One exception, which is not a change to anything the person wrote: a log that an earlier
 * file left without a watch date takes the date, and whatever else it lacks, from the first
 * log of the same film in this file. That is how ratings from one place and dates from another
 * end up as one log and not two. The log as it was is handed back in `before`.
 *
 * Only what was here before counts as "here already". Two logs from one file never crowd each
 * other out: lib/import/model.ts decides what a file's logs are.
 */
export function addLogs(logs: MyLog[], incoming: LogToAdd[], importId: string, now: string, newId: () => string): AddResult {
  const ids = new Set(logs.map((log) => log.id));
  const here = new Map<string, MyLog[]>();
  for (const log of logs) {
    const key = filmKeyOf(log.film);
    const mine = here.get(key);
    if (mine) mine.push(log);
    else here.set(key, [log]);
  }

  const added: MyLog[] = [];
  const before: MyLog[] = [];
  const filled = new Map<string, MyLog>();
  let alreadyHere = 0;
  let noRoom = 0;
  // The logs here that a log of the file already stands for. Those found by their own id are taken first, so a log
  // of the file without one can never take the place of the very log another was matched to.
  const taken = new Set(incoming.flatMap((log) => (log.id !== undefined && ids.has(log.id) ? [log.id] : [])));

  for (const log of incoming) {
    const mine = here.get(filmKeyOf(log.film)) ?? [];
    if (log.id !== undefined && ids.has(log.id)) {
      alreadyHere++;
      continue;
    }
    if (log.watchedOn === undefined) {
      if (mine.length > 0) {
        alreadyHere++;
        continue;
      }
    } else {
      const same = mine.find((one) => !taken.has(one.id) && (filled.get(one.id) ?? one).watchedOn === log.watchedOn);
      if (same) {
        taken.add(same.id);
        alreadyHere++;
        continue;
      }
    }
    const empty = log.watchedOn === undefined ? undefined : mine.find((one) => canFill(one) && !filled.has(one.id) && !taken.has(one.id));
    if (empty) {
      before.push(empty);
      filled.set(empty.id, fill(empty, log));
      continue;
    }
    if (logs.length + added.length >= LOGS_MAX) {
      noRoom++;
      continue;
    }
    const { id, loggedAt, ...rest } = log;
    const made: MyLog = { ...rest, id: id ?? newId(), loggedAt: loggedAt ?? now, importId };
    ids.add(made.id);
    added.push(made);
  }

  const filledLogs = before.flatMap((log) => filled.get(log.id) ?? []);
  if (added.length === 0 && filled.size === 0) return { logs, added, alreadyHere, noRoom, before, filled: filledLogs };
  const merged = filled.size === 0 ? [...logs, ...added] : [...logs.map((log) => filled.get(log.id) ?? log), ...added];
  return { logs: merged, added, alreadyHere, noRoom, before, filled: filledLogs };
}

/** Everything a log says. The film, the id and how the log is kept are not what it says. */
const WORDS = [
  "rating",
  "watchedOn",
  "text",
  "rewatch",
  "tags",
  "unpublished",
  "howWatched",
  "cut",
  "versionNote",
  "where",
  "watchedWith",
  "didNotFinish",
  "onlyMe",
  "spoilers",
] as const;

/** True when two logs say the same thing. A part that is left out, and a log with no tags, are the same as one that is empty. */
function saysTheSame(a: MyLog, b: MyLog): boolean {
  const said = (log: MyLog) => JSON.stringify(WORDS.map((part) => (Array.isArray(log[part]) && log[part].length === 0 ? null : (log[part] ?? null))));
  return said(a) === said(b);
}

/** True when undoing `importId` removes this log: the import added it, and it has not been changed since. */
export function isRemovedByUndo(log: MyLog, importId: string): boolean {
  return log.importId === importId && !log.edited;
}

/**
 * The logs an import filled in, sorted by what undo does with each. `before` is how they were and `filled` is how
 * the import left them.
 * - `putBack`: still says what the import left, so undo puts it back as it was. A log with no entry in `filled`
 *   is from a record made before that was noted, and is put back too.
 * - `changedSince`: says something else now, so it is the person's and undo leaves it as it is.
 * A log that is gone, or is already as it was, is in neither.
 */
export function filledByImport(logs: MyLog[], before: MyLog[], filled: MyLog[] = []): { putBack: MyLog[]; changedSince: MyLog[] } {
  const left = new Map(filled.map((log) => [log.id, log]));
  const here = new Map(logs.map((log) => [log.id, log]));
  const sorted = { putBack: [] as MyLog[], changedSince: [] as MyLog[] };
  for (const was of before) {
    const now = here.get(was.id);
    if (now === undefined || saysTheSame(now, was)) continue;
    const asLeft = left.get(was.id);
    if (asLeft === undefined || saysTheSame(now, asLeft)) sorted.putBack.push(was);
    else sorted.changedSince.push(now);
  }
  return sorted;
}

/**
 * The log without what one import added, and with the logs it filled in put back as they were.
 *
 * WHAT THE PERSON CHANGED STAYS. A log the import added that was changed since (`edited`) is left where it is,
 * and a log the import filled in that says something else now is left as it is (see filledByImport).
 * A log made in the log window never carries an import, so it always stays. The same list comes back when nothing changes.
 */
export function undoLogs(logs: MyLog[], importId: string, before: MyLog[] = [], filled: MyLog[] = []): MyLog[] {
  const old = new Map(filledByImport(logs, before, filled).putBack.map((log) => [log.id, log]));
  let changed = false;
  const rest: MyLog[] = [];
  for (const log of logs) {
    if (isRemovedByUndo(log, importId)) {
      changed = true;
      continue;
    }
    const was = old.get(log.id);
    if (was) changed = true;
    rest.push(was ?? log);
  }
  return changed ? (rest.length === 0 ? NO_LOGS : rest) : logs;
}

/** How many different films these logs are of. A film logged twice counts once. */
export function countFilms(logs: MyLog[]): number {
  return new Set(logs.map((log) => filmKeyOf(log.film))).size;
}

/** How many different films one import still has logs of that undoing it would remove. */
export function filmsFromImport(logs: MyLog[], importId: string): number {
  return countFilms(logs.filter((log) => isRemovedByUndo(log, importId)));
}

/**
 * Newest first: by watch date, then by when the log was made, then by title, so the order
 * never shifts between draws. A log with no watch date goes last.
 */
export function newestFirst(a: MyLog, b: MyLog): number {
  // Watch dates are "YYYY-MM-DD", so comparing them as text compares them as days.
  return (
    (b.watchedOn ?? "").localeCompare(a.watchedOn ?? "") ||
    b.loggedAt.localeCompare(a.loggedAt) ||
    a.film.title.localeCompare(b.film.title) ||
    a.id.localeCompare(b.id)
  );
}

/** Every log of one film, newest first. */
export function logsOfFilm(logs: MyLog[], film: FilmRef): MyLog[] {
  const key = filmKeyOf(film);
  return logs.filter((log) => filmKeyOf(log.film) === key || log.film.filmId === film.filmId).sort(newestFirst);
}

/**
 * The person's rating of a film, from their logs of it (newest first, as logsOfFilm gives them).
 *
 * THE MERGE RULE: a rating made on this site always beats one that came in a file. So the
 * newest rated log made in the log window wins, and only when there is none does the newest
 * rated log from a file show. Null when no log of the film has a rating.
 */
export function yourRating(ofFilm: MyLog[]): number | null {
  const rated = ofFilm.filter((log) => log.rating !== undefined);
  return (rated.find((log) => log.importId === undefined) ?? rated[0])?.rating ?? null;
}

/**
 * The ids of the logs that are rewatches. A log is one when its file said so, or when the
 * same film has an earlier log. A log with no date counts as earlier than any day, and two
 * logs with no date are not rewatches of each other.
 */
export function rewatchIds(logs: MyLog[]): Set<string> {
  const earliest = new Map<string, string>();
  for (const log of logs) {
    const key = filmKeyOf(log.film);
    const day = log.watchedOn ?? "";
    const known = earliest.get(key);
    if (known === undefined || day < known) earliest.set(key, day);
  }
  const ids = new Set<string>();
  for (const log of logs) {
    if (log.rewatch || (log.watchedOn ?? "") > (earliest.get(filmKeyOf(log.film)) ?? "")) ids.add(log.id);
  }
  return ids;
}

/** A tag as a log keeps it: trimmed, cut to its limit, or null when nothing is left. */
function tidyTag(tag: string): string | null {
  return tag.trim().slice(0, LOG_TAG_MAX_CHARS).trim() || null;
}

/** Tags as a log keeps them: each one tidied, none twice, and no more than a log may have. */
export function tidyTags(tags: readonly string[]): string[] {
  const tidy: string[] = [];
  for (const tag of tags) {
    const one = tidyTag(tag);
    if (one && !tidy.some((other) => other.toLowerCase() === one.toLowerCase())) tidy.push(one);
  }
  return tidy.slice(0, LOG_TAGS_MAX);
}

/** True when a log's words could be published and are being kept private: there are words, on a log others can see. */
export function canBePublished(log: Pick<MyLog, "text" | "unpublished" | "onlyMe">): boolean {
  return Boolean(log.unpublished) && !log.onlyMe && canPublish(log.text);
}

/** The log with one log's words published (`publish` true) or kept private again. The same list when nothing changes. */
export function setPublished(logs: MyLog[], id: string, publish: boolean): MyLog[] {
  const log = logs.find((one) => one.id === id);
  if (!log || Boolean(log.unpublished) === !publish) return logs;
  const { unpublished, ...rest } = log;
  void unpublished;
  return logs.map((one) => (one === log ? (publish ? rest : { ...rest, unpublished: true as const }) : one));
}

/** The log with every review that can be published, published. The same list when there is none. */
export function publishAll(logs: MyLog[]): MyLog[] {
  if (!logs.some(canBePublished)) return logs;
  return logs.map((log) => {
    if (!canBePublished(log)) return log;
    const { unpublished, ...rest } = log;
    void unpublished;
    return rest;
  });
}
