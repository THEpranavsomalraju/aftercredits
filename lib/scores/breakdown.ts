import {
  EVERYONE_AGREED_MAX_SPREAD,
  EVERYONE_DIVIDED_MIN_SPREAD,
  EVERYONE_HIGH_MIN_RATING,
  EVERYONE_LOW_MAX_RATING,
  EVERYONE_MIN_RATINGS,
} from "@/lib/config";

/** How many people gave a film one rating: 1,204 people gave it 4.5. */
export type RatingCount = { rating: number; count: number };

/** A person the viewer follows, and what they rated the film. */
export type FollowedRating = { name: string; color: string; rating: number };

/** The ratings behind one film's Everyone score, as the panel on the film page shows them. */
export type ScoreBreakdown = {
  /** The reviewed ratings at each half star, lowest first: 0.5, 1, 1.5 ... 5. A rating nobody gave has a count of 0. */
  ratings: RatingCount[];
  /** How many people stopped before the end. They are in no count above. */
  didNotFinish: number;
  /** How many people logged the film more than once. */
  watchedAgain: number;
  /** The viewer's own rating, when they gave one. */
  yours?: number;
  /** The people the viewer follows who rated it. */
  following: FollowedRating[];
};

/** One word for how far apart people's ratings are. */
export type SplitWord = "Agreed" | "Mixed" | "Divided";

/** The figures the panel shows under the chart. */
export type ScoreFigures = {
  total: number;
  median: number;
  /** How far a rating sits from the average rating, on average, in stars. */
  spread: number;
  split: SplitWord;
  /** The part of all ratings at EVERYONE_HIGH_MIN_RATING or higher, from 0 to 1. */
  highShare: number;
  /** The part of all ratings at EVERYONE_LOW_MAX_RATING or lower, from 0 to 1. */
  lowShare: number;
};

/** How many ratings there are in all. */
export function totalRatings(ratings: RatingCount[]): number {
  return ratings.reduce((sum, { count }) => sum + count, 0);
}

/** Are there enough ratings to show a score and a chart? */
export function hasEnoughRatings(ratings: RatingCount[]): boolean {
  return totalRatings(ratings) >= EVERYONE_MIN_RATINGS;
}

/** The average rating. 0 when there are no ratings. */
export function averageRating(ratings: RatingCount[]): number {
  const total = totalRatings(ratings);
  if (total === 0) return 0;
  return ratings.reduce((sum, { rating, count }) => sum + rating * count, 0) / total;
}

/**
 * The middle rating: line every rating up from lowest to highest and take the one in the middle.
 * With an even number there are two in the middle, and the answer is halfway between them,
 * so it can land on a quarter star: 3.5 and 4 give 3.75. 0 when there are no ratings.
 */
export function medianRating(ratings: RatingCount[]): number {
  const total = totalRatings(ratings);
  if (total === 0) return 0;
  const lowestFirst = [...ratings].sort((a, b) => a.rating - b.rating);
  const lowerMiddle = ratingAt(lowestFirst, Math.floor((total - 1) / 2));
  const upperMiddle = ratingAt(lowestFirst, Math.floor(total / 2));
  return (lowerMiddle + upperMiddle) / 2;
}

/** The rating at one place in the line, counting from 0 at the lowest. */
function ratingAt(lowestFirst: RatingCount[], place: number): number {
  let passed = 0;
  for (const { rating, count } of lowestFirst) {
    passed += count;
    if (place < passed) return rating;
  }
  return 0;
}

/**
 * How split people are, as one number: how far a rating sits from the average rating, on average, in stars.
 * 0 when everyone gave the same rating, and when there are no ratings.
 */
export function ratingSpread(ratings: RatingCount[]): number {
  const total = totalRatings(ratings);
  if (total === 0) return 0;
  const average = averageRating(ratings);
  return ratings.reduce((sum, { rating, count }) => sum + Math.abs(rating - average) * count, 0) / total;
}

/** The word for a spread. The two limits are in lib/config.ts. */
export function splitWord(spread: number): SplitWord {
  if (spread <= EVERYONE_AGREED_MAX_SPREAD) return "Agreed";
  if (spread >= EVERYONE_DIVIDED_MIN_SPREAD) return "Divided";
  return "Mixed";
}

/** The part of all ratings that pass a test, from 0 to 1. 0 when there are no ratings. */
export function shareOfRatings(ratings: RatingCount[], test: (rating: number) => boolean): number {
  const total = totalRatings(ratings);
  if (total === 0) return 0;
  return totalRatings(ratings.filter(({ rating }) => test(rating))) / total;
}

/** Every figure the panel shows, worked out from the counts. */
export function scoreFigures(ratings: RatingCount[]): ScoreFigures {
  const spread = ratingSpread(ratings);
  return {
    total: totalRatings(ratings),
    median: medianRating(ratings),
    spread,
    split: splitWord(spread),
    highShare: shareOfRatings(ratings, (rating) => rating >= EVERYONE_HIGH_MIN_RATING),
    lowShare: shareOfRatings(ratings, (rating) => rating <= EVERYONE_LOW_MAX_RATING),
  };
}

/**
 * A share as a whole percent: 0.314 becomes "31%".
 * A share too small to round to 1 still says there is something: "<1%". Only nothing at all is "0%".
 */
export function formatShare(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}
