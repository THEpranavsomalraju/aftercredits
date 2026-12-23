import { RATING_MAX, RATING_MIN, TASTE_SCORE_DOUBT } from "@/lib/config";

/** One person's rating of one film. A list of these holds at most one per person and film. */
export type TasteRating = { userId: string; filmId: string; value: number };

/** What the first two layers of the Your taste score learned from a list of ratings. All of it is in stars. */
export type TasteLayers = {
  /** The average of every rating. */
  usual: number;
  /** How far each film sits above or below the usual rating. */
  filmLifts: Map<string, number>;
  /** How far each person's ratings sit above or below what those films usually get. A tough grader is below 0. */
  personLifts: Map<string, number>;
};

/**
 * Works out layers 1 and 2 of the Your taste score: the film's usual rating, and how tough a grader each person is.
 * The method is in docs/PROJECT.md, section 5, and the test behind it is in docs/MOVIELENS.md.
 * Null when there are no ratings, because then there is nothing to guess from.
 *
 * It reads every rating, so run it in a job and store the result. Never call it during a page load.
 */
export function buildTasteLayers(ratings: TasteRating[]): TasteLayers | null {
  if (ratings.length === 0) return null;

  const usual = ratings.reduce((total, rating) => total + rating.value, 0) / ratings.length;
  const filmLifts = averageLifts(ratings.map(({ filmId, value }) => [filmId, value - usual]));

  // What the film explains is taken out first, so a person who only watches great films does not look generous.
  const personLifts = averageLifts(
    ratings.map(({ userId, filmId, value }) => [userId, value - usual - (filmLifts.get(filmId) ?? 0)]),
  );

  return { usual, filmLifts, personLifts };
}

/**
 * How this person would probably rate this film, from RATING_MIN to RATING_MAX and not rounded to half stars.
 * A person or film with no ratings adds nothing, so the guess falls back to what is known.
 */
export function guessRating(layers: TasteLayers, userId: string, filmId: string): number {
  const guess = layers.usual + (layers.filmLifts.get(filmId) ?? 0) + (layers.personLifts.get(userId) ?? 0);
  return Math.min(Math.max(guess, RATING_MIN), RATING_MAX);
}

/**
 * The average difference for each id, pulled toward 0 when there are few behind it.
 * TASTE_SCORE_DOUBT acts like that many extra ratings that are exactly average.
 */
function averageLifts(differences: [id: string, difference: number][]): Map<string, number> {
  const groups = new Map<string, { total: number; count: number }>();
  for (const [id, difference] of differences) {
    const group = groups.get(id) ?? { total: 0, count: 0 };
    groups.set(id, { total: group.total + difference, count: group.count + 1 });
  }

  const lifts = new Map<string, number>();
  for (const [id, { total, count }] of groups) {
    lifts.set(id, total / (count + TASTE_SCORE_DOUBT));
  }
  return lifts;
}
