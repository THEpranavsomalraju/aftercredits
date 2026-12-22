import { z } from "zod";
import { REVIEW_MAX_CHARS, REVIEW_MIN_CHARS } from "@/lib/config";
import { ratingValues } from "@/lib/ratings";
import type { Film } from "@/lib/films/types";

/** The few film details the log window needs. It leaves the scores out, because they stay hidden until the person rates. */
export type PickedFilm = Pick<Film, "id" | "title" | "year" | "director" | "accent" | "poster">;

export function toPickedFilm(film: Film): PickedFilm {
  const { id, title, year, director, accent, poster } = film;
  return { id, title, year, director, accent, poster };
}

/** What a person sends when they save a log. The server checks every part. */
export const logSchema = z.object({
  filmId: z.string().min(1).max(64),
  rating: z.number().refine((value) => ratingValues().includes(value), "Pick a rating from half a star to five stars."),
  text: z.string().trim().max(REVIEW_MAX_CHARS, `A review can be at most ${REVIEW_MAX_CHARS} characters.`),
});

export type LogInput = z.infer<typeof logSchema>;

/** A review is published, and its rating counted, only when it is long enough. */
export function isFullReview(text: string): boolean {
  return text.trim().length >= REVIEW_MIN_CHARS;
}

/** The line under the review box. It tells the person what happens to what they have typed so far. */
export function reviewHint(text: string): string {
  const length = text.trim().length;
  if (length >= REVIEW_MIN_CHARS) return "Ready to publish. Your rating counts toward the Everyone score.";
  if (length === 0) return "Optional. Only full reviews are published and count toward the Everyone score.";
  const left = REVIEW_MIN_CHARS - length;
  return `${left} more ${left === 1 ? "character" : "characters"} to publish. Until then this is a private note.`;
}
