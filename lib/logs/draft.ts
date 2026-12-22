import { z } from "zod";
import { REVIEW_MAX_CHARS } from "@/lib/config";
import type { PickedFilm } from "./log";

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
  }),
  rating: z.number().nullable(),
  text: z.string().max(REVIEW_MAX_CHARS),
});

export type LogDraft = { film: PickedFilm; rating: number | null; text: string };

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
