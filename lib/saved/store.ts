import { parseSaved, removeSaved, type SavedFilm } from "./model";

/**
 * Where the "Want to watch" list is kept.
 *
 * THIS IS THE SEAM. The screens only ever talk to a SavedStore, through the
 * hook in use-saved.ts. Today the one store keeps the list in the browser.
 * When the database exists (#4), write a second store that talks to the API,
 * make `savedStore` at the bottom of this file point to it, and no screen
 * changes. User-made lists can reuse the same three functions, one store per list.
 */
export type SavedStore = {
  /**
   * The whole list. It must hand back the very same array until the list
   * changes, because React compares the two to decide whether to draw again.
   */
  read: () => SavedFilm[];
  /** Replaces the whole list, and tells everyone who subscribed. */
  write: (films: SavedFilm[]) => void;
  /** Calls `onChange` after every change, from this page or another tab. Returns a function that stops the calls. */
  subscribe: (onChange: () => void) => () => void;
};

/** The key carries a version. If the saved shape ever changes in a way old data cannot be read as, raise it. */
export const SAVED_KEY = "want-to-watch:v1";

/** The list before anything is known: on the server, and in a browser that has saved nothing. */
export const NOTHING_SAVED: SavedFilm[] = [];

/**
 * Keeps the list in the browser's localStorage, so it is on this device only.
 *
 * Everything read back is checked (see parseSaved). When storage is turned off
 * or full, the list still works for as long as the page is open.
 */
export function createBrowserStore(): SavedStore {
  const listeners = new Set<() => void>();
  // The last text read from storage and the list it gave, so `read` returns the same array until the text changes.
  let lastText: string | null = null;
  let lastList = NOTHING_SAVED;
  // Set only when storage refused a write. The list then lives here until the page closes.
  let unkept: SavedFilm[] | null = null;

  function read(): SavedFilm[] {
    if (unkept) return unkept;
    let text: string | null;
    try {
      text = localStorage.getItem(SAVED_KEY);
    } catch {
      return lastList;
    }
    if (text !== lastText) {
      lastText = text;
      lastList = text === null ? NOTHING_SAVED : parseSaved(text);
    }
    return lastList;
  }

  function write(films: SavedFilm[]): void {
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(films));
      unkept = null;
    } catch {
      unkept = films;
    }
    for (const listener of listeners) listener();
  }

  // Another tab changed the list. The browser only sends this to the tabs that did not make the change.
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== SAVED_KEY) return;
    for (const listener of listeners) listener();
  }

  function subscribe(onChange: () => void): () => void {
    if (listeners.size === 0) window.addEventListener("storage", onStorage);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
      if (listeners.size === 0) window.removeEventListener("storage", onStorage);
    };
  }

  return { read, write, subscribe };
}

/** The store every screen uses. */
export const savedStore: SavedStore = createBrowserStore();

/** Takes a film off the list, if it is there. The log window calls this once a film is logged. */
export function forgetSavedFilm(filmId: string, store: SavedStore = savedStore): void {
  const list = store.read();
  const kept = removeSaved(list, { filmId });
  if (kept !== list) store.write(kept);
}
