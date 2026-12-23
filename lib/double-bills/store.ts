import { createBrowserStore, type Store } from "@/lib/browser-store";
import { parseBills, type DoubleBill } from "./model";

/**
 * Where a person's double bills are kept: all of them together, in this
 * browser, on the same kind of store as their lists. So for now they are only
 * on the device they were made on, and nobody else sees them. See
 * lib/browser-store.ts for what changes with the database (#4).
 */
export type DoubleBillsStore = Store<DoubleBill[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const DOUBLE_BILLS_KEY = "double-bills:v1";

/** The bills before anything is known: on the server, and in a browser that has made none. */
export const NO_BILLS: DoubleBill[] = [];

/** A store that keeps the bills in this browser. Everything read back is checked (see parseBills). */
export function createDoubleBillsStore(): DoubleBillsStore {
  return createBrowserStore(DOUBLE_BILLS_KEY, parseBills, NO_BILLS);
}

/** The store every screen uses. */
export const doubleBillsStore: DoubleBillsStore = createDoubleBillsStore();
