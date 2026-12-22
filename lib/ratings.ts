import { RATING_MAX, RATING_MIN, RATING_STEP } from "@/lib/config";

/** Every rating a person can give, lowest first: 0.5, 1, 1.5 ... 5. */
export function ratingValues(): number[] {
  const values: number[] = [];
  for (let value = RATING_MIN; value <= RATING_MAX; value += RATING_STEP) {
    values.push(value);
  }
  return values;
}

/** How much of the star row to fill for a rating, from 0 to 100. */
export function starFillPercent(rating: number): number {
  const clamped = Math.min(Math.max(rating, 0), RATING_MAX);
  return (clamped / RATING_MAX) * 100;
}
