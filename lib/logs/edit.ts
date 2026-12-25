import type { z } from "zod";
import { detailsLineOf, type DetailsFix } from "./details";
import { DATE_NEEDED, marksSpoilers, RATING_NEEDED } from "./log";
import type { MyLog } from "./mine";
import type { LogChange, logChangeSchema } from "./wire";

// Editing one saved log in the log window (#364): what the window starts from, what is sent when it is saved,
// and the log as it then reads. All plain functions. The log store sends the change (lib/logs/store.ts), and
// PATCH /api/v1/me/logs/:id checks it again and saves it.

/** A log as the log window holds it while it is edited. */
export type LogEdit = {
  rating: number | null;
  /** The day it was watched, as year-month-day, or null for a log a file brought with no date. */
  watchedOn: string | null;
  text: string;
  detailsLine: string;
  detailsFix: DetailsFix;
  didNotFinish: boolean;
  onlyMe: boolean;
  spoilers: boolean;
};

/** The body of PATCH /me/logs/:id as it is sent, before the server's rules have tidied it. */
export type LogChangeToSend = z.input<typeof logChangeSchema>;

/** What the window shows when it opens on a saved log. The details line is the log's own, or one built from its columns. */
export function editOf(log: MyLog): LogEdit {
  return {
    rating: log.rating ?? null,
    watchedOn: log.watchedOn ?? null,
    text: log.text,
    detailsLine: detailsLineOf(log),
    detailsFix: {},
    didNotFinish: Boolean(log.didNotFinish),
    onlyMe: Boolean(log.onlyMe),
    spoilers: Boolean(log.spoilers),
  };
}

/**
 * What must change in a saved log so that it says what the window says now: only the parts that differ. Null
 * when none does, and then nothing is sent.
 *
 * The words go only when they changed, so the review check is not asked about words it has read (#44), and a
 * review from a file that is longer than one written here may be can still have its rating or date fixed.
 *
 * The details go as the line they were written in, and the server sorts it. An emptied line takes every detail
 * with it. A line that was not touched sends nothing, so a log with no line of its own keeps its columns as they are.
 */
export function changeFor(log: MyLog, edit: LogEdit): LogChangeToSend | null {
  const change: LogChangeToSend = {};
  if ((log.rating ?? null) !== edit.rating) change.rating = edit.rating;
  if ((log.watchedOn ?? null) !== edit.watchedOn) change.watchedOn = edit.watchedOn;
  if (log.text.trim() !== edit.text.trim()) change.text = edit.text;
  if (Boolean(log.didNotFinish) !== edit.didNotFinish) change.didNotFinish = edit.didNotFinish;
  if (Boolean(log.onlyMe) !== edit.onlyMe) change.onlyMe = edit.onlyMe;
  const spoilers = marksSpoilers(edit);
  if (Boolean(log.spoilers) !== spoilers) change.spoilers = spoilers;

  const line = edit.detailsLine.trim();
  const corrected = Object.keys(edit.detailsFix).length > 0;
  if (line !== detailsLineOf(log) || corrected) {
    if (line) {
      change.detailsLine = line;
      if (corrected) change.detailsFix = edit.detailsFix;
    } else {
      Object.assign(change, { detailsLine: null, howWatched: null, cut: null, versionNote: null, where: null, watchedWith: null, rewatch: false });
    }
  }
  return Object.keys(change).length === 0 ? null : change;
}

/**
 * A log with a checked change laid over it, in the shape the person's own log keeps it: an empty part and a
 * choice that is "no" are left out. It is what PATCH /me/logs/:id would save (withChange in lib/logs/saved.ts),
 * for a copy of the site where the browser keeps the log, and for asking the two rules below before anything is sent.
 */
export function withChangeLaid(log: MyLog, change: LogChange): MyLog {
  const next: Record<string, unknown> = { ...log };
  const lay = (part: keyof MyLog, value: unknown) => {
    if (value === undefined) return;
    if (value === null || value === false || value === "") delete next[part];
    else next[part] = value;
  };
  lay("rating", change.rating);
  lay("watchedOn", change.watchedOn);
  lay("howWatched", change.howWatched);
  lay("cut", change.cut);
  lay("versionNote", change.versionNote);
  lay("where", change.where);
  lay("watchedWith", change.watchedWith);
  lay("detailsLine", change.detailsLine);
  lay("didNotFinish", change.didNotFinish);
  lay("onlyMe", change.onlyMe);
  lay("unpublished", change.unpublished);
  lay("rewatch", change.rewatch);
  if (change.text !== undefined) next.text = change.text;
  // With nothing written there is nothing to cover.
  lay("spoilers", marksSpoilers({ text: next.text as string, spoilers: change.spoilers ?? Boolean(log.spoilers) }));
  return next as MyLog;
}

/** True for a finished film with no rating, which the log window never lets a person save. */
const lacksRating = (log: MyLog) => !log.didNotFinish && log.rating === undefined;

/**
 * The line for the log window's rule a change would break, or null: the same two rules PATCH /me/logs/:id
 * refuses by (brokenWindowRule in lib/logs/saved.ts). A change is refused only when it is what breaks the rule,
 * so a log a file brought with no rating or no date can still be changed in every other way.
 */
export function brokenRule(stored: MyLog, next: MyLog): string | null {
  if (lacksRating(next) && !lacksRating(stored)) return RATING_NEEDED;
  if (next.watchedOn === undefined && stored.watchedOn !== undefined && stored.importId === undefined) return DATE_NEEDED;
  return null;
}
