import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseLists, type FilmList } from "./model";

/**
 * Where a person's own lists are kept: all of them together, in this browser,
 * on the same kind of store as "Want to watch". So for now a list is private
 * to the browser it was made in, and cannot be shared. See lib/browser-store.ts
 * for what changes with the database (#4).
 */
export type ListsStore = Store<FilmList[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const LISTS_KEY = "lists:v1";

/** The lists before anything is known: on the server, and in a browser that has made none. */
export const NO_LISTS: FilmList[] = [];

/** A store that keeps the lists in this browser. Everything read back is checked (see parseLists). */
export function createListsStore(): ListsStore {
  return createBrowserStore(LISTS_KEY, parseLists, NO_LISTS);
}

/** The store every screen uses. */
export const listsStore: ListsStore = createListsStore();
