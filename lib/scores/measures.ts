import { usualRatingOf } from "@/lib/calls/guess";
import {
  BURST_MIN_RATINGS,
  BURST_NEW_AT_ONE_EXTREME_SHARE,
  BURST_TIMES_USUAL,
  BURST_USUAL_READ_FROM_DAYS,
  BURST_WINDOW_HOURS,
  EVERYONE_START_RATINGS,
  EVERYONE_TRIM_MIN_RATINGS,
  EVERYONE_TRIM_SHARE,
  RATER_FULL_WEIGHT_FILMS,
  RATER_HIGH_EXTREME_MIN,
  RATER_LOW_EXTREME_MAX,
  RATER_MIN_WEIGHT,
  RATER_ONE_EXTREME_SHARE,
  RATER_ONE_EXTREME_WEIGHT,
  RATER_SPREAD_MIN_FILMS,
  RATING_MAX,
  RATING_MIN,
  RATING_STEP,
} from "@/lib/config";
import type { TmdbRating } from "@/lib/films/types";
import type { RatingCount } from "./breakdown";

// THE EVERYONE SCORE, worked out from the ratings made here (#192). Everything in this file is a plain function of
// what it is given: no database, no clock. lib/scores/saved.ts reads the ratings and calls everyoneScoreOf.
//
// The measures judge patterns, never one rating: half a star from a person who uses the whole scale is an opinion.
// Nothing here reads a review, and nothing deletes a rating. A rating counts for less, or waits. The person who
// gave it sees it on their own pages exactly as they gave it, and is never told. Every number is in lib/config.ts.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** What a rater's other ratings look like, counted in films they finished and rated. */
export type RaterHistory = {
  /** How many films they have rated, this one included. */
  films: number;
  /** How many of those they rated RATER_LOW_EXTREME_MAX or lower, and RATER_HIGH_EXTREME_MIN or higher. */
  low: number;
  high: number;
};

/** One person's rating of the film: the one that counts for them (see countedRatings in lib/logs/saved.ts). */
export type CountedRating = {
  rating: number;
  /** When our server received it, in milliseconds. Never a time a file or a browser gave. */
  at: number;
  rater: RaterHistory;
};

export type EveryoneInput = {
  ratings: CountedRating[];
  /** TMDB's public average for the film, when it has one. */
  tmdbRating?: TmdbRating;
  /** The average of every rating on the site, in stars. Where the score starts when TMDB has too few votes. */
  siteMean: number;
  /** The day the film was first shown, as year-month-day. Null when no day is known. */
  firstShown: string | null;
  /** The moment the score is worked out for, in milliseconds. */
  now: number;
  /** A person looked at a held burst and let it through: ratings received up to this moment are never held. */
  burstReleasedAt?: number;
};

export type EveryoneScore = {
  /** The score, in stars. Where it starts (see startingPoint) when no rating counts yet. */
  score: number;
  /** Whose average it starts from: TMDB's, or the site's own when TMDB has too few votes. */
  startsFrom: "tmdb" | "site";
  /** How many ratings it is built from: one for each person whose rating is in it, whatever its weight. */
  ratings: number;
  /** Those ratings at each half star, lowest first: 0.5, 1, 1.5 ... 5. Each person is one, whatever their weight. */
  spread: RatingCount[];
  /** Ratings that are kept and not in the score yet, and which step is holding them. */
  waiting: { notScreened: number; burst: number };
};

/**
 * One film's Everyone score from its counted ratings. The steps, in order:
 * 1. Not before it has screened: no rating counts until the film's first day has come.
 * 2. Burst hold: a sudden pile of ratings from new accounts at one end of the scale waits for a day.
 * 3. Rater weight: a rating from a thin or one-note history counts for less.
 * 4. Trim: the few ratings at each end of the scale are left out of the average.
 * 5. Pull toward the middle: the average starts at TMDB's and each rating moves it.
 */
export function everyoneScoreOf(input: EveryoneInput): EveryoneScore {
  const start = startingPoint(input);
  const startsFrom = tmdbStart(input.tmdbRating) === null ? "site" : "tmdb";

  if (!hasScreened(input.firstShown, input.now)) {
    return { score: start, startsFrom, ratings: 0, spread: spreadOf([]), waiting: { notScreened: input.ratings.length, burst: 0 } };
  }

  const { counted, held } = holdBurst(input.ratings, input.now, input.burstReleasedAt);
  const weighted = counted.map(({ rating, rater }) => ({ rating, weight: raterWeight(rater) }));

  return {
    score: pulledToStart(trim(weighted), start),
    startsFrom,
    ratings: counted.length,
    spread: spreadOf(counted),
    waiting: { notScreened: 0, burst: held.length },
  };
}

/**
 * Where a score starts: TMDB's average in stars when enough people voted there, and the site's own average when
 * not. It asks usualRatingOf, so it is the very number the film page shows as TMDB's while the film has too few
 * ratings here, and the score moves away from that number one rating at a time.
 */
export function startingPoint({ tmdbRating, siteMean }: Pick<EveryoneInput, "tmdbRating" | "siteMean">): number {
  return tmdbStart(tmdbRating) ?? siteMean;
}

/** TMDB's average in stars, or null when too few people voted there for a score to start from it. */
export function tmdbStart(tmdbRating: TmdbRating | undefined): number | null {
  return usualRatingOf({ everyoneScore: 0, ratingCount: 0, ...(tmdbRating && { tmdbRating }) })?.value ?? null;
}

/**
 * STEP 1. Has the film been shown yet? A rating given before anybody could have seen the film is a rating of its
 * trailer or its reputation. Such ratings are kept, and count from the film's first day. A film with no day at all
 * counts none until it has one. The day begins at midnight UTC.
 */
export function hasScreened(firstShown: string | null, now: number): boolean {
  if (firstShown === null) return false;
  const day = Date.parse(`${firstShown}T00:00:00Z`);
  return !Number.isNaN(day) && day <= now;
}

/**
 * STEP 2. The burst hold. When a film gets far more ratings in a day than it usually does, and most of them are from
 * new accounts at the same end of the scale, that day's ratings wait outside the score. All of that day's, the
 * honest ones too, so no single rating is ever picked out. They are held only for as long as they are less than a
 * window old, so each one joins the score by itself, and nothing is deleted.
 *
 * A film with a real rush (it opened, it won something, it reached a streaming service) is not held: its new
 * ratings come from people with a history, or are spread along the scale.
 */
export function holdBurst<Rating extends CountedRating>(
  ratings: Rating[],
  now: number,
  releasedAt?: number,
): { counted: Rating[]; held: Rating[] } {
  const windowStart = now - BURST_WINDOW_HOURS * HOUR_MS;
  const isRecent = (one: Rating) => one.at > windowStart && (releasedAt === undefined || one.at > releasedAt);
  const recent = ratings.filter(isRecent);
  if (recent.length < BURST_MIN_RATINGS) return { counted: ratings, held: [] };

  // What the film usually gets in one window, read from the weeks before this one.
  const usualFrom = windowStart - BURST_USUAL_READ_FROM_DAYS * DAY_MS;
  const before = ratings.filter((one) => one.at > usualFrom && one.at <= windowStart).length;
  const usual = (before * BURST_WINDOW_HOURS) / (BURST_USUAL_READ_FROM_DAYS * 24);
  if (recent.length <= BURST_TIMES_USUAL * usual) return { counted: ratings, held: [] };

  // New accounts at the low end, and at the high end. A pile-on is at one of them.
  const fromNew = recent.filter((one) => one.rater.films < RATER_FULL_WEIGHT_FILMS);
  const low = fromNew.filter((one) => one.rating <= RATER_LOW_EXTREME_MAX).length;
  const high = fromNew.filter((one) => one.rating >= RATER_HIGH_EXTREME_MIN).length;
  if (Math.max(low, high) / recent.length < BURST_NEW_AT_ONE_EXTREME_SHARE) return { counted: ratings, held: [] };

  return { counted: ratings.filter((one) => !isRecent(one)), held: recent };
}

/**
 * STEP 3. How much one person's rating counts, from RATER_MIN_WEIGHT to 1. Two things lower it, and both mend
 * themselves with ordinary use:
 * - Few rated films. Their rating counts as their rated films over RATER_FULL_WEIGHT_FILMS.
 * - Nearly every rating at one end of the scale, across enough films to tell.
 *
 * It never looks at this film, at what anyone else gave it, or at how low or high the person rates on average.
 * A tough rater who uses the scale has full weight, and so does a person who loves most of what they watch
 * and says so with fours as well as fives.
 */
export function raterWeight({ films, low, high }: RaterHistory): number {
  const fromHistory = Math.min(1, films / RATER_FULL_WEIGHT_FILMS);
  const atOneExtreme = films >= RATER_SPREAD_MIN_FILMS && Math.max(low, high) / films >= RATER_ONE_EXTREME_SHARE;
  return Math.max(RATER_MIN_WEIGHT, fromHistory * (atOneExtreme ? RATER_ONE_EXTREME_WEIGHT : 1));
}

/** A rating and how much it counts. */
export type WeightedRating = { rating: number; weight: number };

/**
 * STEP 4. The trim. Line the ratings up from lowest to highest and leave out EVERYONE_TRIM_SHARE of the weight at
 * each end. A rating that straddles the cut keeps the part of its weight inside it. Both ends are trimmed alike, so
 * a film people honestly disagree about loses as much at the top as at the bottom. Too few ratings are not trimmed.
 */
export function trim(ratings: WeightedRating[]): WeightedRating[] {
  if (ratings.length < EVERYONE_TRIM_MIN_RATINGS) return ratings;

  const lowestFirst = [...ratings].sort((a, b) => a.rating - b.rating);
  const total = lowestFirst.reduce((sum, { weight }) => sum + weight, 0);
  const from = total * EVERYONE_TRIM_SHARE;
  const to = total - from;

  let passed = 0;
  return lowestFirst.map(({ rating, weight }) => {
    const kept = Math.max(0, Math.min(passed + weight, to) - Math.max(passed, from));
    passed += weight;
    return { rating, weight: kept };
  });
}

/**
 * STEP 5. The pull toward the middle. The average of the ratings, with `start` counted in as EVERYONE_START_RATINGS
 * ratings of its own. With no ratings it is `start`, and the more ratings there are the less it matters.
 */
export function pulledToStart(ratings: WeightedRating[], start: number): number {
  const weight = ratings.reduce((sum, one) => sum + one.weight, 0);
  const stars = ratings.reduce((sum, one) => sum + one.weight * one.rating, 0);
  return (EVERYONE_START_RATINGS * start + stars) / (EVERYONE_START_RATINGS + weight);
}

/** How many ratings sit at each half star, lowest first. Every half star is there, with 0 where nobody gave it. */
export function spreadOf(ratings: { rating: number }[]): RatingCount[] {
  const spread: RatingCount[] = [];
  for (let rating = RATING_MIN; rating <= RATING_MAX; rating += RATING_STEP) {
    spread.push({ rating, count: ratings.filter((one) => one.rating === rating).length });
  }
  return spread;
}
