import { createBrowserStore, type Store } from "@/lib/browser-store";
import { NO_RESPONSES, parseResponses, type ReviewResponse } from "./model";

/**
 * Where a reader's thanks and "Not for me" are kept: all of them together, in this browser, on
 * the same kind of store as favourites. So for now a thank reaches nobody: the writer of a review
 * is not told. See lib/browser-store.ts for what changes with the database, and docs/LATER.md
 * for the table that takes the thanks. "Not for me" must stay the reader's own there too.
 */
export type ResponsesStore = Store<ReviewResponse[]>;

/**
 * The key is the one the two reasons were kept under before the thank replaced them, so what a
 * reader said then is read as a thank (see parseResponses). If the kept shape ever changes in
 * a way old data cannot be read as, raise the version.
 */
export const RESPONSES_KEY = "appreciations:v1";

/** A store that keeps them in this browser. Everything read back is checked (see parseResponses). */
export function createResponsesStore(): ResponsesStore {
  return createBrowserStore(RESPONSES_KEY, parseResponses, NO_RESPONSES);
}

/** The store every screen uses. */
export const responsesStore: ResponsesStore = createResponsesStore();
