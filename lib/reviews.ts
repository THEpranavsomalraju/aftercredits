import { RATING_MAX, RATING_MIN, RATING_STEP, REVIEW_LONGER_CHARS, REVIEW_MIN_CHARS } from "./config";

/** True when the text is long enough to be published as a review. */
export function canPublish(text: string): boolean {
  return text.trim().length >= REVIEW_MIN_CHARS;
}

/** How many more characters the text needs before it can be published. */
export function charsToPublish(text: string): number {
  return Math.max(0, REVIEW_MIN_CHARS - text.trim().length);
}

/** True when the text is long enough to count as a longer review on a film page. */
export function isLongerReview(text: string): boolean {
  return text.trim().length >= REVIEW_LONGER_CHARS;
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

/** True for 0.5, 1, 1.5 ... 5. */
export function isValidRating(value: number): boolean {
  if (!Number.isFinite(value)) return false;
  if (value < RATING_MIN || value > RATING_MAX) return false;
  return Number.isInteger(value / RATING_STEP);
}
