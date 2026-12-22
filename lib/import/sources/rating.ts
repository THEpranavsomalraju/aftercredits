import { IMPORT_RATING_SCALES, RATING_MAX, RATING_MIN, RATING_STEP, type ImportRatingScale } from "@/lib/config";

// Turning a rating from another place into our stars. One rule, used by every source.

/**
 * A rating out of `scale` as stars, or null when it is not a rating.
 *
 * THE RULE: the rating keeps its share of the scale, so out of ten it is halved: 7 becomes 3.5
 * and 10 becomes 5. A result between two half stars goes to the nearer one, and one exactly
 * in the middle goes up: 7.5 out of 10 is 3.75, which becomes 4. The lowest real rating is never
 * rounded away: 1 out of 10 becomes half a star, and so does 3 out of 100. Zero, anything
 * below it and anything above the scale is not a rating.
 */
export function toHalfStars(value: number, scale: ImportRatingScale): number | null {
  if (!Number.isFinite(value) || value <= 0 || value > scale) return null;
  const stars = Math.round(((value / scale) * RATING_MAX) / RATING_STEP) * RATING_STEP;
  return Math.max(RATING_MIN, stars);
}

/**
 * The scale a file's ratings are on, guessed from the largest one: the smallest scale that holds it.
 * Null when there is no rating above zero, or the largest fits no scale we know.
 */
export function guessRatingScale(values: number[]): ImportRatingScale | null {
  const largest = Math.max(...values.filter((value) => Number.isFinite(value) && value > 0), 0);
  if (largest === 0) return null;
  return IMPORT_RATING_SCALES.find((scale) => largest <= scale) ?? null;
}
