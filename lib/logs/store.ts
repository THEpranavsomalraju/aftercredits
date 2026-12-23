import { logsFromKept } from "@/lib/import/legacy";
import { NO_LOGS, parseLogs, type MyLog } from "./mine";

/**
 * Where a person's own logs are kept.
 *
 * THIS IS THE SEAM for logs. Every screen that shows or changes the person's own logs goes
 * through a LogStore, and nothing else knows where they are. Today the store keeps them in
 * this browser, on this device only. The Log API (#21) replaces `logStore` below with a store
 * that talks to the server, and the screens, lib/logs/mine.ts and the import stay as they are.
 *
 * It is like the Store in lib/browser-store.ts, with one difference: the logs are not there
 * the moment the page starts, so there is a way to ask whether they have been read yet.
 */
export type LogStore = {
  /** Every log. The very same list until it changes. Empty until the logs have been read. */
  read: () => MyLog[];
  /** True once the logs have been read. Until then nothing may be written. */
  isReady: () => boolean;
  /** Resolves once the logs have been read. Asking starts the reading. */
  ready: () => Promise<void>;
  /** Replaces every log, and tells everyone who subscribed. Call it only once the store is ready. */
  write: (logs: MyLog[]) => void;
  /** Calls `onChange` after every change, from this page or another tab. Asking starts the reading. */
  subscribe: (onChange: () => void) => () => void;
  /** Resolves once the last write has been kept: true when it is really on the device, false when the browser refused. */
  kept: () => Promise<boolean>;
};

/**
 * Where the store puts the logs. It is a separate small thing so the store's own rules can
 * be tested without a browser. `load` gives back whatever was saved, not yet checked.
 */
export type LogKeeper = {
  load: () => Promise<unknown>;
  save: (logs: MyLog[]) => Promise<void>;
  /** Calls `onChange` when another tab saved. Returns a function that stops the calls. */
  watch: (onChange: () => void) => () => void;
  /** Tells the other tabs that this one saved. */
  announce: () => void;
};

/** Somewhere logs were kept before they were kept here. */
export type OlderLogs = { read: () => MyLog[]; clear: () => void };

const NO_OLDER_LOGS: OlderLogs = { read: () => [], clear: () => {} };

/**
 * A store over a keeper. Everything read back is checked (see parseLogs). When the keeper
 * cannot load or save, the logs still work for as long as the page is open.
 *
 * `older` is a place logs were kept some older way. It is read once, after the first read, and
 * what it holds is added to the log and saved. It is cleared only once that save has really
 * happened, so a browser that refuses the save still has the logs where they were.
 */
export function createLogStore(keeper: LogKeeper, older: OlderLogs = NO_OLDER_LOGS): LogStore {
  const listeners = new Set<() => void>();
  let logs = NO_LOGS;
  let isReady = false;
  let loading: Promise<void> | null = null;
  let lastSave: Promise<boolean> = Promise.resolve(true);
  let stopWatching: (() => void) | null = null;
  // True when another tab saved while this one was still reading for the first time.
  let savedMeanwhile = false;

  const tell = () => {
    for (const listener of listeners) listener();
  };

  function save(): void {
    const toSave = logs;
    // One save after another, so an older save can never land on top of a newer one.
    lastSave = lastSave.then(() =>
      keeper.save(toSave).then(
        () => {
          keeper.announce();
          return true;
        },
        () => false,
      ),
    );
  }

  async function load(): Promise<void> {
    let stored: unknown = null;
    try {
      stored = await keeper.load();
    } catch {
      // A browser that refuses storage starts with an empty log, kept only while the page is open.
    }
    logs = parseLogs(stored);
    if (savedMeanwhile) {
      savedMeanwhile = false;
      try {
        logs = parseLogs(await keeper.load());
      } catch {
        // What the first read found stays.
      }
    }
    isReady = true;

    const before = older.read();
    if (before.length > 0) {
      const ids = new Set(logs.map((log) => log.id));
      logs = [...logs, ...before.filter((log) => !ids.has(log.id))];
      save();
      void lastSave.then((kept) => {
        if (kept) older.clear();
      });
    }
    tell();
  }

  function ready(): Promise<void> {
    loading ??= load();
    return loading;
  }

  /** Another tab saved. What it saved is read again. */
  async function reload(): Promise<void> {
    if (!isReady) {
      // The first read may have been too early to see it, so it reads once more before it is done.
      savedMeanwhile = true;
      return;
    }
    try {
      // Waits for this tab's own save, so a slow write here is not undone by an older read.
      await lastSave;
      logs = parseLogs(await keeper.load());
      tell();
    } catch {
      // What this tab already has stays.
    }
  }

  return {
    read: () => logs,
    isReady: () => isReady,
    ready,
    write(next) {
      logs = next.length === 0 ? NO_LOGS : next;
      tell();
      save();
    },
    subscribe(onChange) {
      if (listeners.size === 0) stopWatching = keeper.watch(() => void reload());
      listeners.add(onChange);
      void ready();
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) {
          stopWatching?.();
          stopWatching = null;
        }
      };
    },
    kept: () => lastSave,
  };
}

// The logs are kept in this browser's IndexedDB, not in localStorage like Want to watch and
// the lists. localStorage stops at about five million characters for the whole site, and a
// long history with its reviews can be larger than that (the sizes measured are in the pull
// request for #151). IndexedDB has room, and keeps the logs as they are without turning them into text.

const DATABASE = "my-logs";
const STORE = "logs";
/** Every log is kept as one list under one key, so a change is one write. */
const KEY = "all";
/** The name the tabs of this site tell each other about a save on. */
const CHANNEL = "my-logs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("blocked"));
  });
}

/** Runs one request on the store and waits until it is really done. */
async function run<Result>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<Result>): Promise<Result> {
  const database = await open();
  try {
    return await new Promise<Result>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

/** The keeper that uses this browser's IndexedDB. */
export function browserKeeper(): LogKeeper {
  // Made on first use, so nothing here runs on the server.
  let channel: BroadcastChannel | null = null;
  const tabs = () => (channel ??= new BroadcastChannel(CHANNEL));

  return {
    load: () => run("readonly", (store) => store.get(KEY)),
    save: async (logs) => {
      await run("readwrite", (store) => store.put(logs, KEY));
    },
    watch(onChange) {
      try {
        const listening = tabs();
        listening.addEventListener("message", onChange);
        return () => listening.removeEventListener("message", onChange);
      } catch {
        return () => {};
      }
    },
    announce() {
      try {
        tabs().postMessage("saved");
      } catch {
        // A browser without this only misses the other tabs catching up at once.
      }
    },
  };
}

/** The key the films kept from an import lived under before they became logs. Read once, then removed. */
export const OLD_IMPORT_KEY = "imported-films:v1";

/** The films an import kept the older way, read as logs. */
const keptFilms: OlderLogs = {
  read() {
    try {
      return logsFromKept(localStorage.getItem(OLD_IMPORT_KEY));
    } catch {
      return [];
    }
  },
  clear() {
    try {
      localStorage.removeItem(OLD_IMPORT_KEY);
    } catch {
      // Nothing to clear in a browser that refuses this.
    }
  },
};

/** The store every screen uses. */
export const logStore: LogStore = createLogStore(browserKeeper(), keptFilms);
