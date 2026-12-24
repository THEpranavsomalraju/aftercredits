import type { Reader } from "@/lib/logs/reader";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { parseFavourites, type Favourite } from "./model";

/**
 * Where a person's favourites are kept: all of them together, in order, in this
 * browser, under the id of the person who is signed in, as their double bills
 * are. So for now they are only in the browser they were chosen in, and the next
 * person to sign in on it never sees them (lib/person-store.ts). See
 * lib/browser-store.ts for what changes with the database (#4).
 */
export type FavouritesStore = PersonStore<Favourite[]>;

/** The key carries a version, and the person's id after it. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const FAVOURITES_KEY = "favourites:v1";

/** The favourites before anything is known: on the server, and in a browser that has chosen none. */
export const NO_FAVOURITES: Favourite[] = [];

/** A store that keeps the favourites in this browser. Everything read back is checked (see parseFavourites). `hasSignIn` and `reader` are passed in by tests. */
export function createFavouritesStore(hasSignIn?: boolean, reader?: Reader | null): FavouritesStore {
  return createPersonStore(FAVOURITES_KEY, parseFavourites, NO_FAVOURITES, hasSignIn, reader);
}

/** The store every screen uses. */
export const favouritesStore: FavouritesStore = createFavouritesStore();
