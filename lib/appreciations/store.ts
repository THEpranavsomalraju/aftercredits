import { createBrowserStore, type Store } from "@/lib/browser-store";
import { NOTHING_SAID, parseAppreciated, type Appreciated } from "./model";

/**
 * Where a reader's appreciations are kept: all of them together, in this browser, on the same
 * kind of store as favourites. So for now they reach nobody: the writer of a review is not
 * told. See lib/browser-store.ts for what changes with the database (#4), and docs/LATER.md
 * for the table that takes these.
 */
export type AppreciationsStore = Store<Appreciated[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const APPRECIATIONS_KEY = "appreciations:v1";

/** A store that keeps them in this browser. Everything read back is checked (see parseAppreciated). */
export function createAppreciationsStore(): AppreciationsStore {
  return createBrowserStore(APPRECIATIONS_KEY, parseAppreciated, NOTHING_SAID);
}

/** The store every screen uses. */
export const appreciationsStore: AppreciationsStore = createAppreciationsStore();
