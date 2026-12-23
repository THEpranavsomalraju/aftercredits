import { heldText, readHeld, type HeldText } from "./held";
import type { ChosenFile } from "./sources/types";

// Where a held file is kept between the public screen and the import screen: this browser's
// IndexedDB, and nowhere else. It is never sent to the server. What is kept, and every check
// on it, is in lib/import/held.ts.
//
// WHY IndexedDB AND NOT sessionStorage. The held file has to still be there after sign-in, and
// sign-in does not always end in the tab it began in:
// - Google sign-in leaves for Google and comes back in the same tab, where sessionStorage would
//   survive. But an in-app browser, or a phone that hands the sign-in to the Google app, can
//   come back in a new tab or another browsing context, which starts with empty sessionStorage.
// - A new account by email is finished from a link in an email. That link opens a new tab, and a
//   new tab never has the first tab's sessionStorage.
// IndexedDB is shared by every tab of this site in the same browser, so both ways find the file.
// It also has room: sessionStorage stops at about 5 MB of UTF-16, counted with everything else in it.
//
// What that costs, and how it is paid for:
// - It outlives the tab, so the copy is thrown away the moment it is used, an old one is never
//   used (IMPORT_HELD_MAX_AGE_MS), and the public screen clears a stale one whenever it opens.
// - A link opened in a different browser (a mail app's own) finds nothing. Nothing can carry a
//   file there, so the person chooses it again, as the screen would have asked anyway.
// - A browser can refuse IndexedDB (some private windows). Then nothing is held and the screen says so.

const DATABASE = "held-import";
const STORE = "held";
/** There is only ever one held file. A newer one replaces it. */
const KEY = "file";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("blocked"));
  });
}

/** Runs one change on the store and waits until it is really written. */
async function change<Result>(work: (store: IDBObjectStore) => IDBRequest<Result>): Promise<Result> {
  const database = await open();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const transaction = database.transaction(STORE, "readwrite");
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** What came of holding a file: held, or the reason it could not be. */
export type HoldResult = "held" | Extract<HeldText, { ok: false }>["reason"] | "refused";

/**
 * Holds a read file in this browser, in place of any held before. "too-big" and "unreadable"
 * come from lib/import/held.ts. "refused" means the browser would not keep it. Never throws.
 * A file that cannot be held also clears the one held before, so an older file never comes back in its place.
 */
export async function holdFile(file: ChosenFile, now: number = Date.now()): Promise<HoldResult> {
  const written = heldText(file, now);
  if (!written.ok) {
    await clearHeld();
    return written.reason;
  }
  try {
    await change((store) => store.put(written.text, KEY));
    return "held";
  } catch {
    return "refused";
  }
}

/**
 * The held file, checked, or null when there is none worth using. Whatever was held is
 * removed in the same step, so it is used once at most. Never throws.
 */
export async function takeHeldFile(now: number = Date.now()): Promise<ChosenFile | null> {
  try {
    const written: unknown = await change((store) => {
      const held: IDBRequest<unknown> = store.get(KEY);
      store.delete(KEY);
      return held;
    });
    return readHeld(written, now);
  } catch {
    return null;
  }
}

/**
 * True when a file is held and still worth using. It is left where it is, for the import screen to take.
 * The welcome step asks this, so a person who came from the public screen goes straight on to their films. Never throws.
 */
export async function hasHeldFile(now: number = Date.now()): Promise<boolean> {
  try {
    const written: unknown = await change((store) => store.get(KEY));
    return readHeld(written, now) !== null;
  } catch {
    return false;
  }
}

/** Throws the held file away when it is no longer worth using: too old, or not what we wrote. A good one is left alone. Never throws. */
export async function clearStaleHeld(now: number = Date.now()): Promise<void> {
  try {
    const written: unknown = await change((store) => store.get(KEY));
    if (written !== undefined && readHeld(written, now) === null) await clearHeld();
  } catch {
    // As in clearHeld.
  }
}

/** Throws the held file away, whatever it is. Never throws. */
export async function clearHeld(): Promise<void> {
  try {
    await change((store) => store.delete(KEY));
  } catch {
    // Nothing could be held in a browser that refuses this, so there is nothing to clear.
  }
}
