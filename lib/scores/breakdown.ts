import {
  EVERYONE_AGREED_MIN_SHARE,
  EVERYONE_AGREED_WITHIN_HALF_STARS,
  EVERYONE_CAMP_MIN_SHARE,
  EVERYONE_CAMPS_MAX_DIP,
  EVERYONE_CAMPS_MIN_HALF_STARS_APART,
  EVERYONE_HIGH_MIN_RATING,
  EVERYONE_LOW_MAX_RATING,
  EVERYONE_MIN_RATINGS,
  EVERYONE_SHAPE_MIN_RATINGS,
  RATING_STEP,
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
  /** Whose average the score starts from before any rating moves it (lib/scores/measures.ts). Left out for demo numbers. */
  startsFrom?: "tmdb" | "site";
};

/**
 * How people's ratings sit, as one word and what was found behind it.
 * - Agreed: `share` of all ratings (0 to 1) are within a narrow band around `around`, the rating most people gave.
 * - Divided: two camps, one around the rating `high` and one around `low`, with fewer ratings between them.
 * - Mixed: neither. The ratings are spread out, in no two camps.
 */
export type RatingShape =
  | { word: "Agreed"; around: number; share: number }
  | { word: "Mixed" }
  | { word: "Divided"; high: number; low: number };

/** The figures the panel shows under the chart. */
export type ScoreFigures = {
  total: number;
  median: number;
  /** How the ratings sit. Null when there are too few ratings to say. */
  shape: RatingShape | null;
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

/** The counts as shares of all ratings, lowest rating first. Empty when there are no ratings. */
function sharesLowestFirst(ratings: RatingCount[]): { rating: number; share: number }[] {
  const total = totalRatings(ratings);
  if (total === 0) return [];
  return [...ratings].sort((a, b) => a.rating - b.rating).map(({ rating, count }) => ({ rating, share: count / total }));
}

/**
 * Evens out single bars: each bar becomes half itself and a quarter of each neighbor.
 * People pick whole stars more often than halves, which makes a zigzag of small false peaks. This flattens it.
 * The bar at either end has one neighbor, and counts itself in place of the missing one.
 */
function smooth(bars: number[]): number[] {
  return bars.map((bar, index) => {
    const before = bars[index - 1] ?? bar;
    const after = bars[index + 1] ?? bar;
    return (before + 2 * bar + after) / 4;
  });
}

/**
 * Two camps, when the chart has them: two peaks far enough apart, with a dip between them that is
 * well below the smaller peak, and enough of all ratings on each side of the dip. The numbers are in lib/config.ts.
 * Gives the rating at each peak, or null when there are not two camps.
 */
export function twoCamps(ratings: RatingCount[]): { high: number; low: number } | null {
  const bars = sharesLowestFirst(ratings);
  const smoothed = smooth(bars.map(({ share }) => share));

  // A peak is a bar higher than the one before it and at least as high as the one after it.
  const isPeak = (index: number) =>
    smoothed[index] > (smoothed[index - 1] ?? 0) && smoothed[index] >= (smoothed[index + 1] ?? 0);
  const peaks = smoothed.map((_, index) => index).filter(isPeak);

  let best: { high: number; low: number; smallerPeak: number } | null = null;
  for (const low of peaks) {
    for (const high of peaks) {
      if (high - low < EVERYONE_CAMPS_MIN_HALF_STARS_APART) continue;

      // The lowest bar between the two peaks.
      let dip = low + 1;
      for (let index = low + 1; index < high; index += 1) {
        if (smoothed[index] < smoothed[dip]) dip = index;
      }
      const smallerPeak = Math.min(smoothed[low], smoothed[high]);
      if (smoothed[dip] > EVERYONE_CAMPS_MAX_DIP * smallerPeak) continue;

      // A camp is everyone on one side of the dip. The dip itself belongs to neither.
      const shareOf = (from: number, to: number) => bars.slice(from, to).reduce((sum, { share }) => sum + share, 0);
      const lowCamp = shareOf(0, dip);
      const highCamp = shareOf(dip + 1, bars.length);
      if (lowCamp < EVERYONE_CAMP_MIN_SHARE || highCamp < EVERYONE_CAMP_MIN_SHARE) continue;

      // Of several pairs, keep the one whose smaller peak is tallest.
      if (!best || smallerPeak > best.smallerPeak) best = { high, low, smallerPeak };
    }
  }

  return best && { high: bars[best.high].rating, low: bars[best.low].rating };
}

/**
 * The rating most people gave, and the share of all ratings within a narrow band around it.
 * The band's width is in lib/config.ts. When two ratings tie for the most, the higher one is used.
 */
export function shareNearMostGiven(ratings: RatingCount[]): { around: number; share: number } {
  const mostGiven = ratings.reduce(
    (most, one) => (one.count > most.count || (one.count === most.count && one.rating > most.rating) ? one : most),
    { rating: 0, count: 0 },
  );
  const reach = EVERYONE_AGREED_WITHIN_HALF_STARS * RATING_STEP;
  return {
    around: mostGiven.rating,
    share: shareOfRatings(ratings, (rating) => Math.abs(rating - mostGiven.rating) <= reach),
  };
}

/**
 * How the ratings sit: in two camps ("Divided"), close around one rating ("Agreed"), or neither ("Mixed").
 * Null when there are too few ratings for the chart to have a shape.
 */
export function ratingShape(ratings: RatingCount[]): RatingShape | null {
  if (totalRatings(ratings) < EVERYONE_SHAPE_MIN_RATINGS) return null;

  const camps = twoCamps(ratings);
  if (camps) return { word: "Divided", ...camps };

  const near = shareNearMostGiven(ratings);
  if (near.share >= EVERYONE_AGREED_MIN_SHARE) return { word: "Agreed", ...near };

  return { word: "Mixed" };
}

/** A stretch of the rating scale in words: 0.5 is "half a star", 1 is "1 star", 1.5 is "1.5 stars". */
function inStars(stars: number): string {
  if (stars === 0.5) return "half a star";
  return stars === 1 ? "1 star" : `${stars} stars`;
}

/** One plain line on what a shape's word means for this film. */
export function shapeMeaning(shape: RatingShape): string {
  switch (shape.word) {
    case "Agreed":
      return `${formatShare(shape.share)} of ratings are within ${inStars(EVERYONE_AGREED_WITHIN_HALF_STARS * RATING_STEP)} of ${shape.around}.`;
    case "Divided":
      return `Two camps: one around ${shape.high}, one around ${shape.low}.`;
    case "Mixed":
      return "Spread along the scale, with no clear centre and no two camps.";
  }
}

/** The average rating of the people the viewer follows who rated the film. Null when none have. */
export function followedAverage(following: FollowedRating[]): number | null {
  if (following.length === 0) return null;
  return following.reduce((sum, { rating }) => sum + rating, 0) / following.length;
}

/** The part of all ratings that pass a test, from 0 to 1. 0 when there are no ratings. */
export function shareOfRatings(ratings: RatingCount[], test: (rating: number) => boolean): number {
  const total = totalRatings(ratings);
  if (total === 0) return 0;
  return totalRatings(ratings.filter(({ rating }) => test(rating))) / total;
}

/** Every figure the panel shows, worked out from the counts. */
export function scoreFigures(ratings: RatingCount[]): ScoreFigures {
  return {
    total: totalRatings(ratings),
    median: medianRating(ratings),
    shape: ratingShape(ratings),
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
