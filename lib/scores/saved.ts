import "server-only";
import { and, count, eq, inArray, isNotNull, not, sql } from "drizzle-orm";
import { cacheLife } from "next/cache";
import {
  EVERYONE_FALLBACK_MEAN,
  EVERYONE_SCORE_CACHE,
  EVERYONE_SITE_MEAN_MIN_RATINGS,
  RATER_HIGH_EXTREME_MIN,
  RATER_LOW_EXTREME_MAX,
} from "@/lib/config";
import { databaseConfigured, getDatabase, logDatabaseFailure } from "@/lib/db";
import { films, logs } from "@/lib/db/schema";
import { scoreFactsOf } from "@/lib/films/rows";
import type { Film } from "@/lib/films/types";
import { countedRatings } from "@/lib/logs/saved";
import { everyoneScoreOf, tmdbStart, type EveryoneScore, type RaterHistory } from "./measures";

// The Everyone score of a film in our database, worked out from the ratings in the logs table each time it is asked
// for, and kept for a minute. Nothing is stored: no column and no table holds a score, so there is nothing to keep
// in step with the logs, and a rater's weight follows their history as it grows. A film page costs at most four
// small queries a minute, however many people open it. The sums are in lib/scores/measures.ts.

/** A film's score with the two counts of viewings the closer look shows beside it. */
export type SavedEveryone = EveryoneScore & {
  /** How many people stopped before the end and have no rating in the score. */
  didNotFinish: number;
  /** How many people logged the film more than once, or logged it once as a rewatch. */
  watchedAgain: number;
};

/**
 * The Everyone score of the film TMDB knows by this id, or null: where there is no database, for a film we have
 * not saved, and when the database did not answer. Null reads as "no ratings here", so the page still shows.
 */
export async function savedEveryone(tmdbId: number): Promise<SavedEveryone | null> {
  if (!databaseConfigured()) return null;
  try {
    return await cachedEveryone(tmdbId);
  } catch (error) {
    logDatabaseFailure(error);
    return null;
  }
}

/**
 * The film with its Everyone score and number of ratings from our database, where it has them.
 * Without a database, and for a film we have not saved, the film comes back as it was given.
 */
export async function withSavedScore(film: Film): Promise<Film> {
  if (film.tmdbId === undefined) return film;
  const saved = await savedEveryone(film.tmdbId);
  return saved ? { ...film, everyoneScore: saved.score, ratingCount: saved.ratings } : film;
}

/**
 * "use cache" keeps the answer, so the ratings are read once a minute for each film and not on every view.
 * A failure throws, and is never kept. The time is read in here, so the kept answer is at most that old.
 */
async function cachedEveryone(tmdbId: number): Promise<SavedEveryone | null> {
  "use cache";
  cacheLife(EVERYONE_SCORE_CACHE);
  return readEveryone(tmdbId, Date.now(), cachedSiteMean);
}

/** The site's average changes slowly, and reading it looks at every rating there is, so it is kept for a day. */
async function cachedSiteMean(): Promise<number> {
  "use cache";
  cacheLife("days");
  return readSiteMean();
}

/**
 * Reads one film's ratings and works out its score for the moment `now`. Null for a film we have not saved.
 * `siteMean` is only asked when TMDB has too few votes for the score to start from its average.
 */
export async function readEveryone(tmdbId: number, now: number, siteMean: () => Promise<number> = readSiteMean): Promise<SavedEveryone | null> {
  const [film] = await getDatabase()
    .select({ id: films.id, releaseDate: films.releaseDate, facts: films.facts })
    .from(films)
    .where(eq(films.tmdbId, tmdbId));
  if (!film) return null;

  const { tmdbRating, firstShown } = scoreFactsOf(film);
  const counted = await countedRatings(film.id);
  const histories = counted.length > 0 ? await raterHistories(film.id) : new Map<string, RaterHistory>();
  const viewings = await viewingCounts(film.id);

  const score = everyoneScoreOf({
    ratings: counted.map(({ userId, rating, receivedAt }) => ({
      rating,
      at: receivedAt,
      // Everyone with a counted rating has a history: this film is in it.
      rater: histories.get(userId) ?? { films: 1, low: 0, high: 0 },
    })),
    ...(tmdbRating && { tmdbRating }),
    siteMean: tmdbStart(tmdbRating) === null ? await siteMean() : EVERYONE_FALLBACK_MEAN,
    firstShown,
    now,
  });
  return { ...score, ...viewings };
}

/**
 * For each person with a counted rating of this film: how many films they have finished and rated, and how many of
 * those sit at each end of the scale. A film counts once at an end if any of their ratings of it is there.
 */
async function raterHistories(filmRowId: string): Promise<Map<string, RaterHistory>> {
  const database = getDatabase();
  const isCounted = and(isNotNull(logs.rating), not(logs.didNotFinish));
  const raters = database.select({ userId: logs.userId }).from(logs).where(and(eq(logs.filmId, filmRowId), isCounted));
  const rows = await database
    .select({
      userId: logs.userId,
      films: sql`count(distinct ${logs.filmId})`.mapWith(Number),
      low: sql`count(distinct ${logs.filmId}) filter (where ${logs.rating} <= ${RATER_LOW_EXTREME_MAX}::numeric)`.mapWith(Number),
      high: sql`count(distinct ${logs.filmId}) filter (where ${logs.rating} >= ${RATER_HIGH_EXTREME_MIN}::numeric)`.mapWith(Number),
    })
    .from(logs)
    .where(and(inArray(logs.userId, raters), isCounted))
    .groupBy(logs.userId);
  return new Map(rows.map(({ userId, ...history }) => [userId, history]));
}

/** How many people did not finish the film and gave no rating that counts, and how many watched it again. */
async function viewingCounts(filmRowId: string): Promise<Pick<SavedEveryone, "didNotFinish" | "watchedAgain">> {
  const database = getDatabase();
  const perPerson = database
    .select({
      viewings: count().as("viewings"),
      rewatched: sql<boolean>`bool_or(${logs.rewatch})`.as("rewatched"),
      stopped: sql<boolean>`bool_or(${logs.didNotFinish})`.as("stopped"),
      rated: sql<boolean>`bool_or(${logs.rating} is not null and not ${logs.didNotFinish})`.as("rated"),
    })
    .from(logs)
    .where(eq(logs.filmId, filmRowId))
    .groupBy(logs.userId)
    .as("per_person");
  const [counts] = await database
    .select({
      didNotFinish: sql`count(*) filter (where ${perPerson.stopped} and not ${perPerson.rated})`.mapWith(Number),
      watchedAgain: sql`count(*) filter (where ${perPerson.viewings} > 1 or ${perPerson.rewatched})`.mapWith(Number),
    })
    .from(perPerson);
  return counts;
}

/**
 * The average of every finished, rated viewing on the site, in stars. The fallback while the site has too few
 * ratings for its own average to mean much.
 */
export async function readSiteMean(): Promise<number> {
  const [all] = await getDatabase()
    .select({ mean: sql`avg(${logs.rating})`.mapWith(Number), ratings: count() })
    .from(logs)
    .where(and(isNotNull(logs.rating), not(logs.didNotFinish)));
  return all.ratings >= EVERYONE_SITE_MEAN_MIN_RATINGS ? all.mean : EVERYONE_FALLBACK_MEAN;
}
