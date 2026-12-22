import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseKept, type KeptFilm } from "./model";
import { parseTrail, type ImportTrail } from "./trail";

/**
 * Where the films kept from an import live.
 *
 * THIS IS THE SEAM for the import. Today it is the same kind of store as "Want to
 * watch": the browser, on this device only. When the database exists (#4), point
 * `importStore` at a store that talks to the API. The screens and lib/import/model.ts stay as they are.
 */
export type ImportStore = Store<KeptFilm[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const IMPORT_KEY = "imported-films:v1";

/** The kept films before anything is known: on the server, and in a browser that has imported nothing. */
export const NOTHING_KEPT: KeptFilm[] = [];

/** A store that keeps the films in this browser. Everything read back is checked (see parseKept). */
export function createImportStore(): ImportStore {
  return createBrowserStore(IMPORT_KEY, parseKept, NOTHING_KEPT);
}

/** The store every screen uses. */
export const importStore: ImportStore = createImportStore();

/**
 * True when the browser really holds the kept films. A browser with storage turned off
 * or full keeps them only while the page is open, and the person should be told.
 */
export function isKeptOnDevice(): boolean {
  try {
    return localStorage.getItem(IMPORT_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Where an import's trail lives: the films it could not find, set aside to be found on
 * a later visit, and what each import added, so it can be undone. The same kind of store, with the same seam.
 */
export type TrailStore = Store<ImportTrail>;

export const TRAIL_KEY = "import-trail:v1";

/** The trail before anything is known. */
export const NO_TRAIL: ImportTrail = { aside: [], imports: [] };

export function createTrailStore(): TrailStore {
  return createBrowserStore(TRAIL_KEY, parseTrail, NO_TRAIL);
}

/** The store every screen uses. */
export const trailStore: TrailStore = createTrailStore();
