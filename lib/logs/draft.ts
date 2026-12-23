import { z } from "zod";
import { LOG_DETAILS_LINE_MAX_CHARS, LOG_VERSION_NOTE_MAX_CHARS, LOG_WATCHED_WITH_MAX_CHARS, LOG_WHERE_MAX_CHARS, REVIEW_MAX_CHARS } from "@/lib/config";
import { detailsLineFrom, fittingFix, type DetailsFix } from "./details";
import { cutSchema, detailsFixSchema, howWatchedSchema, type PickedFilm } from "./log";

// An unfinished log is kept in the browser, so a reload or a closed window does not lose it.
const KEY = "log-draft";

const draftSchema = z
  .object({
    film: z.object({
      id: z.string(),
      title: z.string(),
      year: z.number(),
      director: z.string(),
      accent: z.string(),
      poster: z.string().optional(),
      tmdbId: z.number().int().positive().optional(),
    }),
    rating: z.number().nullable(),
    text: z.string().max(REVIEW_MAX_CHARS),
    // A draft saved before the details line existed has none. It has the five details below, each on its own.
    detailsLine: z.string().max(LOG_DETAILS_LINE_MAX_CHARS).optional(),
    detailsFix: detailsFixSchema.optional(),
    howWatched: howWatchedSchema.nullable().default(null),
    cut: cutSchema.nullable().default(null),
    versionNote: z.string().max(LOG_VERSION_NOTE_MAX_CHARS).default(""),
    where: z.string().max(LOG_WHERE_MAX_CHARS).default(""),
    watchedWith: z.string().max(LOG_WATCHED_WITH_MAX_CHARS).default(""),
    // An older draft reads as a finished film that is not private.
    didNotFinish: z.boolean().default(false),
    onlyMe: z.boolean().default(false),
    // And as a review that is not marked as a spoiler.
    spoilers: z.boolean().default(false),
  })
  .transform(({ howWatched, cut, versionNote, where, watchedWith, detailsLine, detailsFix, ...draft }): LogDraft => {
    // The older draft's details become the line a person would have written for them.
    const line = detailsLine ?? detailsLineFrom({ howWatched, cut, versionNote, where, watchedWith });
    return { ...draft, detailsLine: line, detailsFix: fittingFix(line, detailsFix ?? {}) };
  });

export type LogDraft = {
  film: PickedFilm;
  rating: number | null;
  text: string;
  /** Where and how they watched it, as typed so far. Empty when left alone. */
  detailsLine: string;
  /** What they corrected by hand in what was understood of that line. */
  detailsFix: DetailsFix;
  /** They stopped watching before the end. */
  didNotFinish: boolean;
  /** The whole log is kept to them. */
  onlyMe: boolean;
  /** They marked what they wrote as a spoiler. */
  spoilers: boolean;
};

/** The saved draft, or null when there is none or it cannot be read. */
export function readDraft(): LogDraft | null {
  try {
    const parsed = draftSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function writeDraft(draft: LogDraft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(draft));
  } catch {
    // Storage can be full or turned off. The log still works, it just will not survive a reload.
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
