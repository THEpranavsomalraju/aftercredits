import { demoFollowing, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import type { Person } from "@/lib/films/types";
import { withSavedScore } from "@/lib/scores/saved";
import { buildHomeFeed, type HomeFeed } from "./feed";

/**
 * What the home page shows, plus the people it mentions.
 *
 * For now this is built from the demo's made-up data, on laptops and preview
 * links only. The live site gets an empty feed. The Home feed API (#33)
 * replaces the inside of this function.
 *
 * The carousel shows each film's Everyone score, so its films get the score worked out from the ratings in our
 * database, where there is one.
 */
export async function getHomeFeed(): Promise<HomeFeed & { people: Person[] }> {
  if (isLiveSite()) return { ...buildHomeFeed([], [], []), people: [] };
  const feed = buildHomeFeed(await getDevFilms(), demoReviews, demoFollowing);
  const loved = await Promise.all(feed.loved.map(async (entry) => ({ ...entry, film: await withSavedScore(entry.film) })));
  return { ...feed, loved, people: demoPeople };
}
