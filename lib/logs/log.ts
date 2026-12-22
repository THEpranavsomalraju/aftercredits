import { z } from "zod";
import { REVIEW_MAX_CHARS } from "@/lib/config";
import { canPublish, charsToPublish, isValidRating } from "@/lib/reviews";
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
  rating: z.number().refine(isValidRating, "Pick a rating from half a star to five stars."),
  text: z.string().trim().max(REVIEW_MAX_CHARS, `A review can be at most ${REVIEW_MAX_CHARS} characters.`),
});

export type LogInput = z.infer<typeof logSchema>;

/** The line under the review box. It tells the person what happens to what they have typed so far. */
export function reviewHint(text: string): string {
  if (canPublish(text)) return "Ready to publish. Your rating counts toward the Everyone score.";
  if (text.trim() === "") return "Optional. Only full reviews are published and count toward the Everyone score.";
  const left = charsToPublish(text);
  return `${left} more ${left === 1 ? "character" : "characters"} to publish. Until then this is a private note.`;
}

export type LogStatus = "Reviewed" | "Private note" | "No review yet";

/** What a row on the profile says about the writing on a log. */
export function logStatus(text: string): LogStatus {
  if (canPublish(text)) return "Reviewed";
  return text.trim() === "" ? "No review yet" : "Private note";
}
