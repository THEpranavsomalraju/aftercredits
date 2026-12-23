import { z } from "zod";
import { LOG_VERSION_NOTE_MAX_CHARS, LOG_WATCHED_WITH_MAX_CHARS, LOG_WHERE_MAX_CHARS, REVIEW_MAX_CHARS } from "@/lib/config";
import type { FilmCut, HowWatched } from "@/lib/config";
import { cutSchema, howWatchedSchema, type PickedFilm } from "./log";

// An unfinished log is kept in the browser, so a reload or a closed window does not lose it.
const KEY = "log-draft";

const draftSchema = z.object({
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
  // A draft saved before these two existed has neither, and reads as not chosen.
  howWatched: howWatchedSchema.nullable().default(null),
  cut: cutSchema.nullable().default(null),
  // Nor does it have the three written details, which read as left empty.
  versionNote: z.string().max(LOG_VERSION_NOTE_MAX_CHARS).default(""),
  where: z.string().max(LOG_WHERE_MAX_CHARS).default(""),
  watchedWith: z.string().max(LOG_WATCHED_WITH_MAX_CHARS).default(""),
  // The same goes for these two: an older draft reads as a finished film that is not private.
  didNotFinish: z.boolean().default(false),
  onlyMe: z.boolean().default(false),
  // And for this one: an older draft reads as a review that gives nothing away.
  spoilers: z.boolean().default(false),
});

export type LogDraft = {
  film: PickedFilm;
  rating: number | null;
  text: string;
  /** Null until the person picks one. */
  howWatched: HowWatched | null;
  cut: FilmCut | null;
  /** The three written details, as typed so far. Empty when left alone. */
  versionNote: string;
  where: string;
  watchedWith: string;
  /** They stopped watching before the end. */
  didNotFinish: boolean;
  /** The whole log is kept to them. */
  onlyMe: boolean;
  /** What they wrote gives away the plot. */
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
