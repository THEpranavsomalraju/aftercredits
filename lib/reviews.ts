import { RATING_MAX, RATING_MIN, RATING_STEP, REVIEW_OPENING_CHARS } from "./config";

/**
 * True when the text is a review that can be published: something was written.
 * Length plays no part. A review of three words is a review.
 */
export function canPublish(text: string): boolean {
  return text.trim() !== "";
}

/** The line shown in place of a review whose writer said it gives away the plot. */
export const SPOILER_NOTICE = "This review gives away the plot.";

/**
 * The words to show where only the start of a review fits.
 * A review that gives away the plot shows the short line instead of its own words.
 */
export function openingWords(review: { text: string; spoilers?: boolean }): string {
  return review.spoilers ? SPOILER_NOTICE : review.text;
}

/**
 * The first paragraph of those words, cut short, for a place that shows a line or two of a
 * review it does not hold. Cut by whole characters, so no letter is split.
 */
export function openingLine(review: { text: string; spoilers?: boolean }): string {
  const first = openingWords(review).trim().split("\n")[0];
  return [...first].slice(0, REVIEW_OPENING_CHARS).join("");
}

/** True for 0.5, 1, 1.5 ... 5. */
export function isValidRating(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  if (value < RATING_MIN || value > RATING_MAX) return false;
  return Number.isInteger(value / RATING_STEP);
}
