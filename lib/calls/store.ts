import { createBrowserStore, type Store } from "@/lib/browser-store";
import type { FilmRef } from "@/lib/logs/mine";
import { findCall, isSettled, NO_CALLS, parseCalls, settleCall, type Call, type SettledCall } from "./model";

/**
 * Where a person's calls are kept.
 *
 * THIS IS THE SEAM for calls, as lib/logs/store.ts is for logs: every screen that shows or
 * changes a call goes through this one store, and nothing else knows where they are. Today
 * they are in this browser, on this device only, and nobody else sees them. They are small,
 * so they sit in localStorage on the same kind of store as lists and double bills, not in
 * IndexedDB as the logs do. The table that replaces this is described in docs/LATER.md.
 */
export type CallStore = Store<Call[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const CALLS_KEY = "calls:v1";

/** A store that keeps the calls in this browser. Everything read back is checked (see parseCalls). */
export function createCallStore(): CallStore {
  return createBrowserStore(CALLS_KEY, parseCalls, NO_CALLS);
}

/** The store every screen uses. */
export const callStore: CallStore = createCallStore();

/**
 * Settles the open call on a film, if there is one, and gives it back settled. The log window
 * calls this once a film is logged with a rating. Null when the film had no open call.
 */
export function settleCallOn(film: FilmRef, gave: number, now: string, store: CallStore = callStore): SettledCall | null {
  const before = store.read();
  const after = settleCall(before, film, gave, now);
  if (after === before) return null;
  store.write(after);
  const settled = findCall(after, film);
  return settled && isSettled(settled) ? settled : null;
}
