import { createAccountOrBrowserStore, type Account, type AccountStore } from "@/lib/account-store";
import { createBrowserStore, type Store } from "@/lib/browser-store";
import { signedInReader, type Reader } from "@/lib/logs/reader";
import { otherTabs, type OtherTabs } from "@/lib/other-tabs";
import { supabaseConfigured } from "@/lib/supabase/env";
import { savedAccount } from "./account";
import { parseSaved, removeSaved, type FilmRef, type SavedFilm } from "./model";

/** Where the "Want to watch" list is kept: the person's account, or this browser. See lib/account-store.ts. */
export type SavedStore = AccountStore<SavedFilm[]>;

/** The key carries a version. If the saved shape ever changes in a way old data cannot be read as, raise it. */
export const SAVED_KEY = "want-to-watch:v1";

/** The list before anything is known: on the server, and until the list has been read. */
export const NOTHING_SAVED: SavedFilm[] = [];

/** The name the tabs of this site tell each other about a save on. */
const CHANNEL = "my-saved";

/** A store that keeps the list in this browser. Everything read back is checked (see parseSaved). */
export function createSavedStore(): Store<SavedFilm[]> {
  return createBrowserStore(SAVED_KEY, parseSaved, NOTHING_SAVED);
}

/**
 * The person's own "Want to watch", wherever it is kept. The server says where: in the account, or in this browser
 * on a copy of the site with no database. With no sign-in keys there is nobody to ask, and the browser keeps it.
 *
 * Where the account keeps it, the list this browser kept before is never read and never written. Moving it is #237.
 */
export function createMySaved(
  hasSignIn: boolean = supabaseConfigured,
  account: Account<SavedFilm[]> = savedAccount,
  browser: () => Store<SavedFilm[]> = createSavedStore,
  tabs: OtherTabs = otherTabs(CHANNEL),
  reader: Reader | null = hasSignIn ? signedInReader() : null,
): SavedStore {
  return createAccountOrBrowserStore({ hasSignIn, account, browser, empty: NOTHING_SAVED, tabs, reader });
}

/** The store every screen uses. */
export const savedStore: SavedStore = createMySaved();

/**
 * Takes a film off the list, if it is there. The log window calls this once a film is logged. It reads the list
 * first when no screen has yet, and resolves once the film is off, or could not be taken off.
 */
export async function forgetSavedFilm(film: FilmRef, store: SavedStore = savedStore): Promise<void> {
  // Listening keeps what was read until the film is off, on a page where nothing else shows the list.
  const stop = store.subscribe(() => {});
  try {
    await store.ready();
    const list = store.read();
    const kept = removeSaved(list, film);
    if (kept === list) return;
    store.write(kept);
    await store.kept();
  } catch {
    // The list could not be read, so the film stays on it. The person can take it off themselves.
  } finally {
    stop();
  }
}
