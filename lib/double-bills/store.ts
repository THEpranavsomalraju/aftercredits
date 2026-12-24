import type { Reader } from "@/lib/logs/reader";
import { createPersonStore, type PersonStore } from "@/lib/person-store";
import { parseBills, type DoubleBill } from "./model";

/**
 * Where a person's double bills are kept: all of them together, in this
 * browser, under the id of the person who is signed in. So for now they are
 * only in the browser they were made in, and the next person to sign in on it
 * never sees them (lib/person-store.ts). See lib/browser-store.ts for what
 * changes with the database (#4).
 */
export type DoubleBillsStore = PersonStore<DoubleBill[]>;

/** The key carries a version, and the person's id after it. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const DOUBLE_BILLS_KEY = "double-bills:v1";

/** The bills before anything is known: on the server, and in a browser that has made none. */
export const NO_BILLS: DoubleBill[] = [];

/** A store that keeps the bills in this browser. Everything read back is checked (see parseBills). `hasSignIn` and `reader` are passed in by tests. */
export function createDoubleBillsStore(hasSignIn?: boolean, reader?: Reader | null): DoubleBillsStore {
  return createPersonStore(DOUBLE_BILLS_KEY, parseBills, NO_BILLS, hasSignIn, reader);
}

/** The store every screen uses. */
export const doubleBillsStore: DoubleBillsStore = createDoubleBillsStore();
