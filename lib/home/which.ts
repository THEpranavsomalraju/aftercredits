import { CARD_MIN_FILMS, HOME_ORDINARY_FROM_FOLLOWS } from "@/lib/config";

// Which home page a person gets at "/" (#336). One plain function, so the decision is in one place and tested.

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
   * "Seen any of these?": films to rate, for a person who follows nobody yet. `stage` is "starting" until they
   * have the films for their "You on film" card, and "printed" from then on.
   */
  | { page: "seen"; stage: SeenStage }
  /** What the people they follow watched. */
  | { page: "ordinary" }
  /** The demo's made-up feed. Only on a laptop or a preview link with no database, where nobody has an account. */
  | { page: "demo" };

export type SeenStage = "starting" | "printed";

/** "printed" once a person has logged the films their "You on film" card needs. */
export function seenStage(films: number): SeenStage {
  return films >= CARD_MIN_FILMS ? "printed" : "starting";
}

/**
 * The home page for one person.
 *
 * - With a database, a person who follows fewer than HOME_ORDINARY_FROM_FOLLOWS people gets "Seen any of these?",
 *   however many films they have logged: an import does not give them anyone to read. From the first follow it
 *   is the ordinary home. Nothing made up is ever shown to them.
 * - With no database there are no accounts. The live site then has nothing to show, and a laptop or a preview
 *   link shows the demo's made-up feed.
 */
export function whichHome(reader: HomeReader): WhichHome {
  if (!reader.database) return reader.liveSite ? { page: "ordinary" } : { page: "demo" };
  if (reader.following < HOME_ORDINARY_FROM_FOLLOWS) return { page: "seen", stage: seenStage(reader.films) };
  return { page: "ordinary" };
}
