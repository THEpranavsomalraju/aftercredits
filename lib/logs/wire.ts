import { z } from "zod";
import {
  LOG_BATCH_IMPORTS_MAX,
  LOG_BATCH_MAX,
  LOG_BATCH_MAX_CHARS,
  LOGGED_AT_EARLIEST,
  LOG_STORED_TEXT_MAX_CHARS,
  LOG_TAG_MAX_CHARS,
  LOG_TAGS_MAX,
  TMDB_ID_MAX,
  WATCHED_ON_MAX_DAYS_AHEAD,
} from "@/lib/config";
import { sortDetails } from "./details";
import {
  cutSchema,
  DETAILS_NOT_SAVED,
  detailsFields,
  detailsFixSchema,
  detailsLineText,
  fixFitsLine,
  howWatchedSchema,
  logFields,
  logText,
  marksSpoilers,
  SHORT_DETAILS,
  shortText,
  withLogRules,
} from "./log";
import { myLogSchema, tidyTags } from "./mine";

// What travels between the browser and the routes under /api/v1/me/logs: the bodies a request may carry, and the
// answers. The routes check with these, and the browser can check with the same ones before it sends anything.
//
// A log comes back as a MyLog (lib/logs/mine.ts), the shape every screen already draws.
//
// Who the log belongs to is in none of these. The server takes that from the sign-in and from nowhere else,
// and a body that names a person has the name dropped (or, where a body is strict, is refused).

// The guard against a changed account is the same for everything a person keeps, so it lives in lib/api.
export { SIGNED_IN_AS_HEADER, SIGNED_IN_AS_SOMEONE_ELSE } from "@/lib/api/signed-in-as";

const MS_IN_A_DAY = 24 * 60 * 60 * 1000;

/** A day as year-month-day. Postgres has no year 0, so neither do we. */
const DAY_SHAPE = /^(?!0000)\d{4}-\d{2}-\d{2}$/;

/** True for a day that is on the calendar: "2026-02-28" and not "2026-02-30". */
export function isRealDay(day: string): boolean {
  if (!DAY_SHAPE.test(day)) return false;
  const date = new Date(`${day}T00:00:00.000Z`);
  // JavaScript turns the 30th of February into the 2nd of March. A real day comes back as itself.
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** The latest day a film can have been watched, as the server's clock sees it. See WATCHED_ON_MAX_DAYS_AHEAD. */
export function latestWatchDay(now: Date): string {
  return new Date(now.getTime() + WATCHED_ON_MAX_DAYS_AHEAD * MS_IN_A_DAY).toISOString().slice(0, 10);
}

/** The day they watched it. Two days are compared as text, which for year-month-day is the same as comparing days. */
const watchedOnSchema = z
  .string()
  .refine(isRealDay)
  .refine((day) => day <= latestWatchDay(new Date()), "Pick a date that isn’t in the future.");

/** An id the browser made. Lower case, because that is how the database gives it back. */
export const idSchema = z.uuid().toLowerCase();

/** What GET /me/logs reads from its address: the id the last page gave as `next`. Left out for the first page. */
export const logsPageSchema = z.object({ after: idSchema.optional() });

/** A film's id on TMDB, as a log names it. Checked before anything is looked up or TMDB is asked. */
export const tmdbIdSchema = z.number().int().positive().max(TMDB_ID_MAX);

/** What a log may hold when it came from a file: longer than a review written here may be. */
const storedTextSchema = logText().max(LOG_STORED_TEXT_MAX_CHARS);

/** Tags as a log keeps them. Only a file brings tags. */
const tagsSchema = z.array(logText().max(LOG_TAG_MAX_CHARS)).max(LOG_TAGS_MAX).transform(tidyTags);

/** What every new log says, whichever route it comes through. */
const newLogFields = {
  id: idSchema,
  tmdbId: tmdbIdSchema,
  ...logFields,
  /** True when the person keeps the words to themself. */
  unpublished: z.boolean().default(false),
};

/**
 * The body of POST /me/logs: one log from the log window. It may carry the details line, and then how, cut,
 * version note, where, who with and rewatch are sorted from the line here (withLogRules in lib/logs/log.ts).
 */
export const newLogSchema = withLogRules(z.object({ ...newLogFields, ...detailsFields, watchedOn: watchedOnSchema }));

export type NewLog = z.infer<typeof newLogSchema>;

/**
 * One log to add in a batch. These come from a file or from a browser that kept them, so they differ from a log
 * made in the log window: the words may be as long as a stored log allows, a file may give no rating and no
 * watch date, and the log may carry a rewatch mark, tags, its import and the moment it was first made.
 * It never carries a details line: a file has none, and one that is sent is dropped.
 */
export const batchAddSchema = z
  .object({
    ...newLogFields,
    text: storedTextSchema,
    watchedOn: watchedOnSchema.optional(),
    rewatch: z.boolean().default(false),
    tags: tagsSchema.default([]),
    importId: idSchema.optional(),
    /**
     * When the log was first made. Not before LOGGED_AT_EARLIEST. The server never keeps a moment later than its
     * own clock: a later one is kept as that clock, because a browser's clock that runs fast is not an error.
     */
    loggedAt: z.iso
      .datetime()
      .refine((moment) => Date.parse(moment) >= Date.parse(LOGGED_AT_EARLIEST))
      .optional(),
  })
  // With nothing written there is nothing to cover.
  .transform((log) => ({ ...log, spoilers: marksSpoilers(log) }));

export type BatchAdd = z.infer<typeof batchAddSchema>;

/**
 * The moment a log says it was made, but never later than the clock it is kept by. The server keeps a batch's
 * logs this way (lib/logs/saved.ts), and the move asks the same to tell what the account would hold (lib/logs/move.ts).
 */
export function notInTheFuture(loggedAt: string, now: Date): string {
  return Date.parse(loggedAt) > now.getTime() ? now.toISOString() : loggedAt;
}

/** One short written detail in a change: words set it, and null or nothing but spaces takes it away. */
function changedDetail([name, max]: readonly [string, number]) {
  return shortText(name, max)
    .nullable()
    .transform((value) => value || null)
    .optional();
}

/**
 * The fields a change may carry. In every one: left out means "leave it as it is", and null takes it away.
 * The rules that need the whole log are checked after the change is laid over the stored row (lib/logs/saved.ts).
 */
const changeFields = {
  rating: logFields.rating.nullable(),
  text: logFields.text.optional(),
  watchedOn: watchedOnSchema.nullable().optional(),
  howWatched: howWatchedSchema.nullable().optional(),
  cut: cutSchema.nullable().optional(),
  versionNote: changedDetail(SHORT_DETAILS.versionNote),
  where: changedDetail(SHORT_DETAILS.where),
  watchedWith: changedDetail(SHORT_DETAILS.watchedWith),
  didNotFinish: z.boolean().optional(),
  onlyMe: z.boolean().optional(),
  spoilers: z.boolean().optional(),
  unpublished: z.boolean().optional(),
  rewatch: z.boolean().optional(),
};

/**
 * The body of PATCH /me/logs/:id. Strict, so a key that is not one of these is refused and not quietly dropped.
 *
 * `detailsLine` is the details line. Words replace it, and how, cut, version note, where, who with and rewatch
 * are then sorted from them here, whatever else was sent for those. `detailsFix` is what the person corrected
 * by hand, and it must fit the line it comes with. Null takes the line away and leaves the rest as it is.
 */
export const logChangeSchema = z
  .strictObject({
    ...changeFields,
    detailsLine: detailsLineText()
      .nullable()
      .transform((value) => value || null)
      .optional(),
    detailsFix: detailsFixSchema.optional(),
  })
  .refine((change) => fixFitsLine(change.detailsLine, change.detailsFix), { path: ["detailsFix"], message: DETAILS_NOT_SAVED })
  .transform(({ detailsFix, ...change }) => {
    if (typeof change.detailsLine !== "string") return change;
    const sorted = sortDetails(change.detailsLine, detailsFix);
    return {
      ...change,
      howWatched: sorted.howWatched,
      cut: sorted.cut,
      versionNote: sorted.versionNote || null,
      where: sorted.where || null,
      watchedWith: sorted.watchedWith || null,
      rewatch: sorted.rewatch,
    };
  });

export type LogChange = z.infer<typeof logChangeSchema>;

/**
 * One change in a batch: the log's id and what changes. A file can fill in a log an earlier file left without a
 * date, and undoing an import puts such a log back, so here the words may be as long as a stored log allows, and
 * the tags may change too. It never carries a details line.
 */
export const batchChangeSchema = z.strictObject({
  id: idSchema,
  ...changeFields,
  text: storedTextSchema.optional(),
  tags: tagsSchema.optional(),
});

export type BatchChange = z.infer<typeof batchChangeSchema>;

/**
 * The body of POST /me/logs/batch: logs to add, to change and to remove, in one request that is saved together.
 * It is held to LOG_BATCH_MAX logs and LOG_BATCH_MAX_CHARS of words in all, no log may be named twice, and its
 * logs may name at most LOG_BATCH_IMPORTS_MAX imports.
 */
export const logBatchSchema = z
  .object({
    add: z.array(batchAddSchema).max(LOG_BATCH_MAX).default([]),
    change: z.array(batchChangeSchema).max(LOG_BATCH_MAX).default([]),
    remove: z.array(idSchema).max(LOG_BATCH_MAX).default([]),
  })
  .refine(({ add, change, remove }) => add.length + change.length + remove.length <= LOG_BATCH_MAX)
  .refine(({ add, change }) => {
    const chars = [...add, ...change].reduce((sum, log) => sum + (log.text?.length ?? 0), 0);
    return chars <= LOG_BATCH_MAX_CHARS;
  })
  .refine(({ add, change, remove }) => {
    const ids = [...add.map((log) => log.id), ...change.map((log) => log.id), ...remove];
    return new Set(ids).size === ids.length;
  })
  .refine(({ add }) => new Set(add.flatMap((log) => (log.importId === undefined ? [] : [log.importId]))).size <= LOG_BATCH_IMPORTS_MAX);

export type LogBatch = z.infer<typeof logBatchSchema>;

/**
 * What GET /me/logs answers with. "browser" is a copy of the site with no database, where this browser keeps the log.
 * `person` is who the server says is asking. `next` goes back as `?after=` for the next page, and is null on the last.
 * `total` is how many logs the person has in all.
 */
export const logsAnswerSchema = z.discriminatedUnion("keptIn", [
  z.object({
    keptIn: z.literal("account"),
    person: z.string(),
    logs: z.array(myLogSchema),
    next: z.string().nullable(),
    total: z.number().int().nonnegative(),
  }),
  z.object({ keptIn: z.literal("browser") }),
]);

export type LogsAnswer = z.infer<typeof logsAnswerSchema>;

/** What POST /me/logs and PATCH /me/logs/:id answer with: the log as the database now holds it. */
export const logAnswerSchema = z.object({ log: myLogSchema });

export type LogAnswer = z.infer<typeof logAnswerSchema>;

/** What DELETE /me/logs/:id answers with. */
export const removedAnswerSchema = z.object({ removed: z.string() });

export type RemovedAnswer = z.infer<typeof removedAnswerSchema>;

/**
 * Why one log of a batch was not saved, while the rest was.
 * - "not-found": there is no such log, or it is someone else's, or it names someone else's log or import. These are never told apart.
 * - "film-not-found": TMDB has no such film, so sending the log again will not help.
 * - "film-unavailable": we do not have the film yet and TMDB did not give it in time. Sending the log again may work.
 * - "full": the person's log holds as many logs as it may (LOGS_MAX).
 * - "too-much-text": the person's reviews hold as many characters as they may in all (LOGS_TOTAL_CHARS_MAX).
 */
export const notSavedReasonSchema = z.enum(["not-found", "film-not-found", "film-unavailable", "full", "too-much-text"]);

export type NotSavedReason = z.infer<typeof notSavedReasonSchema>;

/** What POST /me/logs/batch answers with: the logs as saved, the ids removed, and each log that was not saved. */
export const batchAnswerSchema = z.object({
  saved: z.array(myLogSchema),
  removed: z.array(z.string()),
  notSaved: z.array(z.object({ id: z.string(), reason: notSavedReasonSchema })),
});

export type BatchAnswer = z.infer<typeof batchAnswerSchema>;
