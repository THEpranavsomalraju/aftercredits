import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseTrail, type ImportTrail } from "./trail";

// The films from an import are logs like any other, in the person's one log: see lib/logs/store.ts.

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
