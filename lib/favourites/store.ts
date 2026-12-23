import { createBrowserStore, type Store } from "@/lib/browser-store";
import type { FilmToSave } from "@/lib/saved/model";
import { parseFavourites } from "./model";

/**
 * Where a person's favourites are kept: all of them together, in this browser,
 * on the same kind of store as their double bills. So for now they are only on
 * the device they were picked on, and nobody else sees them. See
 * lib/browser-store.ts for what changes with the database (#4).
 */
export type FavouritesStore = Store<FilmToSave[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const FAVOURITES_KEY = "favourites:v1";

/** The favourites before anything is known: on the server, and in a browser that has picked none. */
export const NO_FAVOURITES: FilmToSave[] = [];

/** A store that keeps the favourites in this browser. Everything read back is checked (see parseFavourites). */
export function createFavouritesStore(): FavouritesStore {
  return createBrowserStore(FAVOURITES_KEY, parseFavourites, NO_FAVOURITES);
}

/** The store every screen uses. */
export const favouritesStore: FavouritesStore = createFavouritesStore();
