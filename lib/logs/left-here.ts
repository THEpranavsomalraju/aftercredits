import { logsFromKept } from "@/lib/import/legacy";
import { myLogSchema, parseLogs, type MyLog } from "./mine";
import { LOGS_DATABASE, LOGS_KEY, LOGS_STORE, OLD_IMPORT_KEY } from "./store";

// The logs this browser kept before accounts kept them: the list in IndexedDB and the films an old import left
// (both described in lib/logs/store.ts). Where logs are kept in the account, no screen draws them.
//
// A BROWSER'S LOG IS ONE LIST FOR WHOEVER USED THE BROWSER, SO IT MAY BE ANOTHER PERSON'S. This file is the only
// way to it where the account keeps the log, and it has three doors:
// - `count` is used before anybody is asked anything. It gives out two things: how many logs, and the newest day
//   one was watched. Nothing else it reads leaves the function.
// - `read` gives the logs themselves. Call it only once the person has said the logs are theirs.
// - `remove` deletes logs. Call it only once the person has said the browser's copy may go, and only with
//   the logs their account is known to hold.
// Nothing here writes anything else, and none of it ever makes the database in a browser that had none.

/** All that is known of the browser's logs before the person has said they are theirs. */
export type LeftHereCount = {
  count: number;
  /** The newest day any of them was watched, as year-month-day. Missing when none has a day. */
  newest?: string;
};

export type LeftHere = {
  /** How many logs this browser holds, and the newest watch day. Never throws: a browser that cannot be read holds none. */
  count: () => Promise<LeftHereCount>;
  /** The logs themselves. Rejects when the browser could not be read. */
  read: () => Promise<MyLog[]>;
  /**
   * Deletes the logs with these ids, and nothing else. The two places are deleted from one after the other, and
   * one can refuse after the other is done, so it says what really happened. Never throws.
   */
  remove: (ids: ReadonlySet<string>) => Promise<Removed>;
};

/** What came of deleting: how many of the logs named are gone, and whether a place refused, so some may still be there. */
export type Removed = { deleted: number; refused: boolean };

/** What a person said about the logs this browser holds. "moved" is said once both questions have been answered. */
export type LeftHereAnswer = "not-mine" | "moved";

/** Where each person's answer is remembered, so they are asked once. Another person on the same browser is still asked. */
export type LeftHereAnswers = {
  of: (person: string) => LeftHereAnswer | null;
  remember: (person: string, answer: LeftHereAnswer) => void;
};

/** The key one person's answer is kept under in localStorage. */
export const answerKey = (person: string) => `logs-left-here:${person}`;

/** The answers in this browser's localStorage. In a browser that refuses storage, an answer lasts while the page is open. */
export function browserAnswers(): LeftHereAnswers {
  const unkept = new Map<string, LeftHereAnswer>();
  return {
    of(person) {
      try {
        const answer = localStorage.getItem(answerKey(person));
        if (answer === "not-mine" || answer === "moved") return answer;
      } catch {
        // What this page was told stands.
      }
      return unkept.get(person) ?? null;
    },
    remember(person, answer) {
      unkept.set(person, answer);
      try {
        localStorage.setItem(answerKey(person), answer);
      } catch {
        // Kept for this page only.
      }
    },
  };
}

/**
 * Opens the browser's own log database, or gives null when this browser has none. Opening a database that does
 * not exist would make it, so the making is stopped: a browser that never kept a log is left as it was.
 */
async function openIfThere(): Promise<IDBDatabase | null> {
  if (typeof indexedDB.databases === "function") {
    const all = await indexedDB.databases();
    if (!all.some((database) => database.name === LOGS_DATABASE)) return null;
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LOGS_DATABASE, 1);
    let made = false;
    request.onupgradeneeded = () => {
      made = true;
      request.transaction?.abort();
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = (event) => {
      if (!made) return reject(request.error);
      // The stopped making is not an error of the page's.
      event.preventDefault();
      resolve(null);
    };
    request.onblocked = () => reject(new Error("blocked"));
  });
}

/** Runs one transaction on the logs, and waits until it is really done. Null when this browser has no log database. */
async function inLogs<Result>(mode: IDBTransactionMode, work: (store: IDBObjectStore, done: (result: Result) => void) => void): Promise<Result | null> {
  const database = await openIfThere();
  if (database === null) return null;
  try {
    if (!database.objectStoreNames.contains(LOGS_STORE)) return null;
    return await new Promise<Result | null>((resolve, reject) => {
      const transaction = database.transaction(LOGS_STORE, mode);
      let result: Result | null = null;
      work(transaction.objectStore(LOGS_STORE), (value) => (result = value));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** The stored list without the logs named in `ids`. Anything that is not a log we read is not ours to delete, and stays. */
export function listWithout(stored: unknown, ids: ReadonlySet<string>): unknown[] | null {
  if (!Array.isArray(stored)) return null;
  // The same reading as parseLogs: the first entry with an id is the log, and a second one was never read.
  const seen = new Set<string>();
  return stored.filter((entry) => {
    const parsed = myLogSchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.id)) return true;
    seen.add(parsed.data.id);
    return !ids.has(parsed.data.id);
  });
}

/** The same for the films an old import kept, which are read as logs with the ids logsFromKept gives them. */
export function keptWithout(text: string | null, ids: ReadonlySet<string>): unknown[] | null {
  let stored: unknown;
  try {
    stored = JSON.parse(text ?? "null");
  } catch {
    return null;
  }
  if (!Array.isArray(stored)) return null;
  const seen = new Set<string>();
  return stored.filter((entry) => {
    const [log] = logsFromKept(JSON.stringify([entry]));
    if (log === undefined || seen.has(log.id)) return true;
    seen.add(log.id);
    return !ids.has(log.id);
  });
}

/**
 * Deletes from the two places a browser kept logs, one after the other. Each says how many it deleted. What the
 * first gave up is gone whatever the second does, so a refusal by one is never told as "nothing was deleted".
 */
export async function removeFromBoth(
  ids: ReadonlySet<string>,
  fromList: (ids: ReadonlySet<string>) => Promise<number>,
  fromOldImport: (ids: ReadonlySet<string>) => number,
): Promise<Removed> {
  const removed: Removed = { deleted: 0, refused: false };
  if (ids.size === 0) return removed;
  try {
    removed.deleted += await fromList(ids);
  } catch {
    removed.refused = true;
  }
  try {
    removed.deleted += fromOldImport(ids);
  } catch {
    removed.refused = true;
  }
  return removed;
}

/** The logs this browser's own storage holds. */
export function browserLeftHere(): LeftHere {
  async function read(): Promise<MyLog[]> {
    const logs = parseLogs(await inLogs<unknown>("readonly", (store, done) => {
      const request = store.get(LOGS_KEY);
      request.onsuccess = () => done(request.result);
    }));
    // The films an old import kept are logs too. One that is already in the list is the same log.
    const ids = new Set(logs.map((log) => log.id));
    const older = logsFromKept(localStorage.getItem(OLD_IMPORT_KEY)).filter((log) => !ids.has(log.id));
    return older.length === 0 ? logs : [...logs, ...older];
  }

  return {
    async count() {
      try {
        const logs = await read();
        let newest: string | undefined;
        for (const { watchedOn } of logs) {
          if (watchedOn !== undefined && (newest === undefined || watchedOn > newest)) newest = watchedOn;
        }
        // Only these two leave. The logs themselves are let go here.
        return { count: logs.length, ...(newest !== undefined && { newest }) };
      } catch {
        return { count: 0 };
      }
    },

    read,

    remove: (ids) =>
      removeFromBoth(
        ids,
        // Read and written in one transaction, so a log another tab adds in between is not lost.
        async (named) =>
          (await inLogs<number>("readwrite", (store, done) => {
            const request = store.get(LOGS_KEY);
            request.onsuccess = () => {
              const rest = listWithout(request.result, named);
              if (rest === null) return;
              const taken = (request.result as unknown[]).length - rest.length;
              if (taken === 0) return;
              if (rest.length === 0) store.delete(LOGS_KEY);
              else store.put(rest, LOGS_KEY);
              done(taken);
            };
          })) ?? 0,
        (named) => {
          const kept = localStorage.getItem(OLD_IMPORT_KEY);
          const rest = keptWithout(kept, named);
          const taken = rest === null ? 0 : (JSON.parse(kept ?? "[]") as unknown[]).length - rest.length;
          if (rest === null || taken === 0) return 0;
          if (rest.length === 0) localStorage.removeItem(OLD_IMPORT_KEY);
          else localStorage.setItem(OLD_IMPORT_KEY, JSON.stringify(rest));
          return taken;
        },
      ),
  };
}
