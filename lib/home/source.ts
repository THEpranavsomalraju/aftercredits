import { demoFollowing, demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import { databaseConfigured } from "@/lib/db";
import { isLiveSite } from "@/lib/env";
import { getDevFilms } from "@/lib/films/dev";
import type { Person } from "@/lib/films/types";
import type { Watch } from "@/lib/people/shown";
import { getFriendsWatches } from "@/lib/people/source";
import { withSavedScore } from "@/lib/scores/saved";
import { buildHomeFeed, type HomeFeed } from "./feed";

/** What the home page shows, plus the people it mentions. */
export type HomePage = HomeFeed & {
  people: Person[];
  /** The newest watches of the people the reader follows. Empty for a reader who follows nobody. */
  friends: Watch[];
  /** True when those people have pages to open. */
  friendsReal: boolean;
};

/**
 * What the home page shows.
 *
 * "Friends just watched" is real where there is a database: the newest watches of the people the signed-in
 * person follows (getFriendsWatches in lib/people/source.ts), and nothing for a person who follows nobody. A
 * made-up person is never in it there.
 *
 * The carousel and the reviews are still built from the demo's made-up data, only on a laptop or a preview link
 * with no database, where nobody has an account. A copy with a database gets neither, and so the live site gets
 * neither: nothing made up is shown to a person who is signed in to a real account (#336). The Home feed API
 * (#33) replaces them.
 *
 * The carousel shows each film's Everyone score, so its films get the score worked out from the ratings in our
 * database, where there is one.
 */
export async function getHomeFeed(): Promise<HomePage> {
  const { watches: friends, real: friendsReal } = await getFriendsWatches();
  if (isLiveSite() || databaseConfigured()) return { followsAnyone: friends.length > 0, loved: [], reviews: [], people: [], friends, friendsReal };
  const feed = buildHomeFeed(await getDevFilms(), demoReviews, demoFollowing);
  const loved = await Promise.all(feed.loved.map(async (entry) => ({ ...entry, film: await withSavedScore(entry.film) })));
  return { ...feed, loved, people: demoPeople, friends, friendsReal };
}
