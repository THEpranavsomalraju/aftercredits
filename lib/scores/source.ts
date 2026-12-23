import { demoLogs } from "@/lib/demo/logs";
import { demoFollowing, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import type { Film } from "@/lib/films/types";
import { countsTowardEveryone } from "@/lib/logs/log";
import type { FollowedRating, ScoreBreakdown } from "./breakdown";
import { demoPartOf, demoRatingCounts } from "./demo";

/**
 * The ratings behind one film's Everyone score, for the panel the film page opens.
 *
 * This is the one place those numbers come from. For now they are DEMO DATA, on laptops and preview links only:
 * the demo's own reviews and the viewer's demo log are real entries, and the rest of each chart is made up
 * from the film's score and its number of ratings (see ./demo.ts). The live site gets null, and the score
 * there is not a button. The Everyone score work (#23) stores the real chart and fills this function in.
 */
export async function getScoreBreakdown(film: Film): Promise<ScoreBreakdown | null> {
  if (isLiveSite()) return null;
  // Nobody has rated the film here, so there is no spread of ratings to look at, and none is made up.
  if (film.ratingCount === 0) return null;

  const reviews = demoReviews.filter((review) => review.filmId === film.id);
  const myLogs = demoLogs
    .filter((log) => log.filmId === film.id)
    .sort((a, b) => b.watchedOn.localeCompare(a.watchedOn));

  // The viewer's newest rating of the film. It is marked on the chart even when it does not count toward the score.
  const myRatedLog = myLogs.find((log) => log.rating !== undefined);
  const myCountedRating = myRatedLog && countsTowardEveryone(myRatedLog) ? [myRatedLog.rating!] : [];

  const following: FollowedRating[] = reviews
    .filter((review) => demoFollowing.includes(review.author))
    .map((review) => ({
      name: review.author,
      color: demoPeople.find((person) => person.name === review.author)?.color ?? "var(--ink)",
      rating: review.rating,
    }));

  const iStopped = myLogs.some((log) => log.didNotFinish);
  const iWatchedAgain = myLogs.length > 1;

  return {
    ratings: demoRatingCounts(film, [...reviews.map((review) => review.rating), ...myCountedRating]),
    // Made-up shares of the film's ratings, never fewer than the viewer's own log shows.
    didNotFinish: Math.max(demoPartOf(film, "did not finish", 0.01, 0.05), iStopped ? 1 : 0),
    watchedAgain: Math.max(demoPartOf(film, "watched again", 0.03, 0.12), iWatchedAgain ? 1 : 0),
    yours: myRatedLog?.rating,
    following,
  };
}
