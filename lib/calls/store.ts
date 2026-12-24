import type { Reader } from "@/lib/logs/reader";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { NO_ENTRIES, parseRecord, type Entry } from "./model";

/**
 * Where a person's record is kept: the site's guesses beside what they gave, and their own calls.
 *
 * THIS IS THE SEAM for the record, as lib/logs/store.ts is for logs: every screen that shows
 * or changes it goes through this one store, and nothing else knows where it is. Today it is
 * in this browser only, under the id of the person who is signed in, so the next person to sign
 * in on this browser never sees it (lib/person-store.ts). It is small, so it sits in localStorage
 * as double bills do, not in IndexedDB as the logs do. The table that replaces this is described
 * in docs/LATER.md.
 */
export type RecordStore = PersonStore<Entry[]>;

/** The key carries a version, and the person's id after it. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const RECORD_KEY = "record:v1";

/** A store that keeps the record in this browser. Everything read back is checked (see parseRecord). `hasSignIn` and `reader` are passed in by tests. */
export function createRecordStore(hasSignIn?: boolean, reader?: Reader | null): RecordStore {
  return createPersonStore(RECORD_KEY, parseRecord, NO_ENTRIES, hasSignIn, reader);
}

/** The store every screen uses. */
export const recordStore: RecordStore = createRecordStore();
