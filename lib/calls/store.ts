import { createBrowserStore, type Store } from "@/lib/browser-store";
import { NO_ENTRIES, parseRecord, type Entry } from "./model";

/**
 * Where a person's record is kept: the site's guesses beside what they gave, and their own calls.
 *
 * THIS IS THE SEAM for the record, as lib/logs/store.ts is for logs: every screen that shows
 * or changes it goes through this one store, and nothing else knows where it is. Today it is
 * in this browser only, and nobody else sees it. It is small, so it sits in localStorage on
 * the same kind of store as lists and double bills, not in IndexedDB as the logs do. The table
 * that replaces this is described in docs/LATER.md.
 */
export type RecordStore = Store<Entry[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const RECORD_KEY = "record:v1";

/** A store that keeps the record in this browser. Everything read back is checked (see parseRecord). */
export function createRecordStore(): RecordStore {
  return createBrowserStore(RECORD_KEY, parseRecord, NO_ENTRIES);
}

/** The store every screen uses. */
export const recordStore: RecordStore = createRecordStore();
