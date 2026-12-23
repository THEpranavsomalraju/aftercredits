import { demoFollowing, demoMatches, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import type { Reader } from "./reader";
import { buildPeople, type PersonRow } from "./reviewers";

/**
 * Who the signed-in person follows and whose taste is close to theirs. Reviews and people are
 * put in order by this and by nothing else.
 *
 * For now it is the demo's made-up follows and matches, on laptops and preview links only.
 * The live site has no reader yet, so everything there is newest first. The Follow API (#31)
 * and stored matches (#51) replace the inside of this function.
 */
export async function getReader(): Promise<Reader | null> {
  if (isLiveSite()) return null;
  return { following: demoFollowing, matches: demoMatches };
}

export type PeoplePage = {
  /** Everyone the page could show. See peopleSections for who is listed where. */
  people: PersonRow[];
  /** The usernames the viewer already follows. */
  following: string[];
};

/**
 * What the People page shows.
 *
 * For now this is built from the demo's made-up data, on laptops and preview
 * links only. The live site gets nobody. The People API replaces the inside of this function.
 */
export async function getPeoplePage(): Promise<PeoplePage> {
  const reader = await getReader();
  if (!reader) return { people: [], following: [] };
  return { people: buildPeople(demoPeople, await getDevFilms(), demoReviews, reader), following: reader.following };
}
