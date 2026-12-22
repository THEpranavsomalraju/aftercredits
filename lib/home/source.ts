import { demoFollowing, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import type { Person } from "@/lib/films/types";
import { buildHomeFeed, type HomeFeed } from "./feed";

/**
 * What the home page shows, plus the people it mentions.
 *
 * For now this is built from the demo's made-up data, on laptops and preview
 * links only. The live site gets an empty feed. The Home feed API (#33)
 * replaces the inside of this function.
 */
export async function getHomeFeed(): Promise<HomeFeed & { people: Person[] }> {
  if (isLiveSite()) return { ...buildHomeFeed([], [], []), people: [] };
  return { ...buildHomeFeed(await getDevFilms(), demoReviews, demoFollowing), people: demoPeople };
}
