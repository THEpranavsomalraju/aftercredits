import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseSaved, removeSaved, type SavedFilm } from "./model";

/** Where the "Want to watch" list is kept. See lib/browser-store.ts for how, and for what changes with the database. */
export type SavedStore = Store<SavedFilm[]>;

/** The key carries a version. If the saved shape ever changes in a way old data cannot be read as, raise it. */
export const SAVED_KEY = "want-to-watch:v1";

/** The list before anything is known: on the server, and in a browser that has saved nothing. */
export const NOTHING_SAVED: SavedFilm[] = [];

/** A store that keeps the list in this browser. Everything read back is checked (see parseSaved). */
export function createSavedStore(): SavedStore {
  return createBrowserStore(SAVED_KEY, parseSaved, NOTHING_SAVED);
}

/** The store every screen uses. */
export const savedStore: SavedStore = createSavedStore();

/** Takes a film off the list, if it is there. The log window calls this once a film is logged. */
export function forgetSavedFilm(filmId: string, store: SavedStore = savedStore): void {
  const list = store.read();
  const kept = removeSaved(list, { filmId });
  if (kept !== list) store.write(kept);
}
