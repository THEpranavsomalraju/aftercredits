import { ratingValues } from "@/lib/ratings";
import type { RatingCount } from "./breakdown";

// DEMO DATA. Everything in this file is made up, for laptops and preview links only.
// The demo films have an Everyone score and a number of ratings, and nothing about each rating.
// So the chart is invented here from those two numbers. It is the same every time for the same film,
// and it is never shown on the live site. Real counts come from the database (#23), and this file goes away.

/** How the made-up ratings of a film are shaped. */
export type DemoShape = "agreed" | "mixed" | "divided";

/** The shape each demo film gets. A film that is not listed is "mixed". */
export const demoShapes: Record<string, DemoShape> = {
  orbit: "divided",
  creek: "divided",
  static: "divided",
  halogen: "agreed",
  kite: "agreed",
  bus: "agreed",
  violin: "agreed",
};

// A shape is one or two humps of ratings. The width is how far a hump reaches, in stars.
// The gap is how far each of two humps sits from the centre. With no gap there is one hump.
const humps: Record<DemoShape, { width: number; gap: number }> = {
  agreed: { width: 0.65, gap: 0 },
  mixed: { width: 1.05, gap: 0 },
  divided: { width: 0.6, gap: 1.15 },
};

/** People pick a whole star more often than a half, so whole stars get this much more. */
const WHOLE_STAR_PULL = 1.3;

/** Each bar is nudged up or down by up to this part of itself, so no two films look alike. */
const NUDGE = 0.12;

/** A number from 0 to 1 that is always the same for the same text. */
export function stableFraction(text: string): number {
  let hash = 0;
  for (const letter of text) {
    hash = (hash * 31 + letter.charCodeAt(0)) % 1_000_003;
  }
  return hash / 1_000_003;
}

/** How much of a film's ratings each half star gets, before they are scaled to its number of ratings. */
function weights(filmId: string, shape: DemoShape, centre: number): number[] {
  const { width, gap } = humps[shape];
  const hump = (rating: number, middle: number) => Math.exp(-((rating - middle) ** 2) / (2 * width ** 2));

  return ratingValues().map((rating) => {
    const pull = Number.isInteger(rating) ? WHOLE_STAR_PULL : 1;
    const nudge = 1 - NUDGE + 2 * NUDGE * stableFraction(`${filmId}:${rating}`);
    return (hump(rating, centre - gap) + hump(rating, centre + gap)) * pull * nudge;
  });
}

function averageOf(ratingWeights: number[]): number {
  const values = ratingValues();
  const total = ratingWeights.reduce((sum, weight) => sum + weight, 0);
  return ratingWeights.reduce((sum, weight, index) => sum + weight * values[index], 0) / total;
}

/** Shares `count` out by the weights in whole numbers that add up to exactly `count`. */
function shareOut(count: number, ratingWeights: number[]): number[] {
  const total = ratingWeights.reduce((sum, weight) => sum + weight, 0);
  const exact = ratingWeights.map((weight) => (weight / total) * count);
  const whole = exact.map(Math.floor);

  // Rounding down leaves a few over. They go to the bars that lost the most.
  const left = count - whole.reduce((sum, one) => sum + one, 0);
  const mostLostFirst = exact.map((value, index) => ({ index, lost: value - whole[index] })).sort((a, b) => b.lost - a.lost);
  for (const { index } of mostLostFirst.slice(0, left)) whole[index] += 1;

  return whole;
}

/**
 * Made-up counts for one demo film: `ratingCount` ratings in all, averaging close to `everyoneScore`.
 * `known` are the ratings the demo really has (its reviews, and the viewer's own log). They are counted first,
 * so a person marked on the chart is always on a bar that has them in it.
 */
export function demoRatingCounts(
  film: { id: string; everyoneScore: number; ratingCount: number },
  known: number[] = [],
): RatingCount[] {
  const values = ratingValues();
  const shape = demoShapes[film.id] ?? "mixed";

  // Slide the centre along the scale and keep the place where the average lands nearest the film's score.
  let best = weights(film.id, shape, film.everyoneScore);
  for (let centre = -2; centre <= 8; centre += 0.05) {
    const tried = weights(film.id, shape, centre);
    if (Math.abs(averageOf(tried) - film.everyoneScore) < Math.abs(averageOf(best) - film.everyoneScore)) best = tried;
  }

  const counted = known.slice(0, film.ratingCount);
  const madeUp = shareOut(film.ratingCount - counted.length, best);

  return values.map((rating, index) => ({
    rating,
    count: madeUp[index] + counted.filter((one) => one === rating).length,
  }));
}

/** A made-up number of people, as a part of the film's ratings between the two shares. The same every time. */
export function demoPartOf(film: { id: string; ratingCount: number }, what: string, minShare: number, maxShare: number): number {
  const share = minShare + (maxShare - minShare) * stableFraction(`${film.id}:${what}`);
  return Math.round(film.ratingCount * share);
}
