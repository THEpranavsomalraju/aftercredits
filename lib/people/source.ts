import { demoFollowing, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import { buildReviewers, type Reviewer } from "./reviewers";

export type PeoplePage = {
  /** People worth following, the most helpful reviewers first. */
  reviewers: Reviewer[];
  /** The usernames the viewer already follows. */
  following: string[];
};

/**
 * What the People page shows.
 *
 * For now this is built from the demo's made-up data, on laptops and preview
 * links only. The live site gets an empty list. The People API replaces the
 * inside of this function, and taste matching (#51) later changes the ranking.
 */
export async function getPeoplePage(): Promise<PeoplePage> {
  if (isLiveSite()) return { reviewers: [], following: [] };
  return { reviewers: buildReviewers(demoPeople, await getDevFilms(), demoReviews), following: demoFollowing };
}
