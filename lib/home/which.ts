import { CARD_MIN_FILMS, HOME_FOLLOWS_LAYERS_FROM } from "@/lib/config";

// Which home page a person gets at "/" (#336, #345). One plain function, so the decision is in one place and tested.

/** What is known about whoever opened "/". A visitor who is not signed in never gets here: proxy.ts hands them another page. */
export type HomeReader = {
  /** True on a copy of the site with a database, where accounts are real. */
  database: boolean;
  /** True on the live site (isLiveSite in lib/env.ts). */
  liveSite: boolean;
  /** How many people they follow. */
  following: number;
  /** How many films they have logged and finished: what "You on film" counts (lib/card/films.ts). */
  films: number;
};

export type WhichHome =
  /**
   * "Seen any of these?": films to rate, for a person with fewer than CARD_MIN_FILMS films. `follows` is true
   * when they follow someone, and the page then links to what those people watched.
   */
  | { page: "seen"; stage: SeenStage; follows: boolean }
  /**
   * Their own page (#345): the carousel and layers drawn from their log. With `follows`, what the people they
   * follow watched and wrote is on it too.
   */
  | { page: "personal"; follows: boolean }
  /** Nothing to show: the live site with no database, where nobody has an account, and a session that just ended. */
  | { page: "ordinary" }
  /** The demo's made-up feed. Only on a laptop or a preview link with no database, where nobody has an account. */
  | { page: "demo" };

export type SeenStage = "starting" | "printed";

/** "printed" once a person has logged the films their "You on film" card needs. Only /seen is ever opened at that stage. */
export function seenStage(films: number): SeenStage {
  return films >= CARD_MIN_FILMS ? "printed" : "starting";
}

/**
 * The home page for one person.
 *
 * - With a database, a person with CARD_MIN_FILMS films or more gets their own page, whether they rated the
 *   films on "Seen any of these?" or imported them. It does not wait for a follow.
 * - With fewer, they get "Seen any of these?", whoever they follow: there is too little to draw a page from.
 * - Following HOME_FOLLOWS_LAYERS_FROM people or more never changes which page it is, only what is on it.
 * - Nothing made up is ever shown to them. With no database there are no accounts: the live site then has
 *   nothing to show, and a laptop or a preview link shows the demo's made-up feed.
 */
export function whichHome(reader: HomeReader): WhichHome {
  if (!reader.database) return reader.liveSite ? { page: "ordinary" } : { page: "demo" };
  const follows = reader.following >= HOME_FOLLOWS_LAYERS_FROM;
  if (reader.films >= CARD_MIN_FILMS) return { page: "personal", follows };
  return { page: "seen", stage: "starting", follows };
}
