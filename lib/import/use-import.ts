"use client";

import { useSyncExternalStore } from "react";
import { listsStore, NO_LISTS, type ListsStore } from "@/lib/lists/store";
import { NOTHING_SAVED, savedStore, type SavedStore } from "@/lib/saved/store";
import { useInBrowser } from "@/lib/saved/use-saved";
import type { MatchedFilm } from "./match";
import { countChanges, NO_CHANGES, withAccountIds, withChanges, type LogChanges } from "@/lib/logs/changes";
import { NO_LOGS } from "@/lib/logs/mine";
import { logStore, type LogStore, type WriteOutcome } from "@/lib/logs/store";
import { finishRestore } from "./sources/restore";
import type { Extras } from "./sources/types";
import { NO_TRAIL, trailStore, type TrailStore } from "./store";
import { dismissAside, findAside, keepWhole, latestWholeImport, undoWhole, type Choice, type Everything, type KeepSummary } from "./whole";

/** The four stores an import can change. */
export type ImportStores = { logs: LogStore; saved: SavedStore; lists: ListsStore; trail: TrailStore };

const STORES: ImportStores = { logs: logStore, saved: savedStore, lists: listsStore, trail: trailStore };

/** Everything as the stores hold it now. */
function readAll(stores: ImportStores): Everything {
  return { logs: stores.logs.read(), saved: stores.saved.read(), lists: stores.lists.read(), trail: stores.trail.read() };
}

/** Writes the parts that changed, and only those. Want to watch, lists and the trail are kept in this browser. */
function writeChanges(stores: ImportStores, before: Everything, after: Everything): void {
  if (after.logs !== before.logs) writeLogs(stores, before, after);
  writeTheRest(stores, before, after);
}

/** Writes the logs. For an account, each new log gets an id the account can take (see withAccountIds). */
function writeLogs(stores: ImportStores, before: Everything, after: Everything): void {
  const inAccount = stores.logs.keptIn() === "account";
  stores.logs.write(inAccount ? withAccountIds(before.logs, after.logs, () => crypto.randomUUID()) : after.logs);
}

function writeTheRest(stores: ImportStores, before: Everything, after: Everything): void {
  if (after.saved !== before.saved) stores.saved.write(after.saved);
  if (after.lists !== before.lists) stores.lists.write(after.lists);
  if (after.trail !== before.trail) stores.trail.write(after.trail);
}

/**
 * Takes back everything one import did, and resolves true once that is kept.
 *
 * Where the log is kept in the account, the logs go first, and Want to watch, the lists and the import's record
 * are only touched once the server has said the logs are gone. An undo that did not finish therefore still has its
 * record, and running it again removes what is left and puts back what the import filled in.
 */
export async function undoImport(stores: ImportStores, importId: string): Promise<boolean> {
  const before = readAll(stores);
  const after = undoWhole(before, importId);
  if (after.logs === before.logs) {
    writeTheRest(stores, before, after);
    return true;
  }
  if (stores.logs.keptIn() !== "account") {
    writeChanges(stores, before, after);
    return stores.logs.kept();
  }

  const person = stores.logs.person();
  stores.logs.write(after.logs);
  // Another person may have signed in while this waited. The rest is then theirs to keep, so it is left alone.
  if (!(await stores.logs.kept()) || stores.logs.person() !== person) return false;
  const now = readAll(stores);
  writeTheRest(stores, now, undoWhole(now, importId));
  return true;
}

/** What `sendAgain` answers when the logs on screen are no longer those of the person who imported the file. */
export type SentAgain = WriteOutcome | "someone-else";

/**
 * Sends again the logs an import could not save, and nothing else: `left` is what the store handed back
 * (WriteOutcome in lib/logs/store.ts). `person` is who the import was for. When someone else is signed in
 * now, nothing is sent: the logs would go into their account.
 */
export async function sendLeftAgain(stores: ImportStores, left: LogChanges, person: string | null): Promise<SentAgain> {
  const notSent: WriteOutcome = { kept: false, notSaved: countChanges(left), tryAgain: true, total: countChanges(left), left, refused: {} };
  if (stores.logs.status() === "failed") stores.logs.retry();
  try {
    await stores.logs.ready();
  } catch {
    return notSent;
  }
  if (stores.logs.person() !== person) return "someone-else";
  const logs = stores.logs.read();
  const next = withChanges(logs, left);
  // Everything is in the account already, so there is nothing to send and nothing to wait for.
  if (next === logs) return { ...notSent, kept: true, notSaved: 0, tryAgain: false, left: NO_CHANGES };
  stores.logs.write(next);
  return stores.logs.outcome();
}

/**
 * Keeps a whole export under `importId`, and says what that did. Call it only once the stores have been read.
 * `download` is given when the file is our own download, which may hold Want to watch and lists.
 *
 * The export is laid over the logs in memory, which where the account keeps the log is the whole account. So a
 * log that is here already is not sent, and the same file kept twice sends nothing the second time (addLogs in
 * lib/logs/mine.ts says when a log is here already).
 */
export function keepImport(stores: ImportStores, choice: Choice, importId: string, download?: { extras?: Extras }): KeepSummary {
  const before = readAll(stores);
  const now = new Date().toISOString();
  const kept = keepWhole(before, choice, importId, now, () => crypto.randomUUID());
  const { after, summary } = download ? finishRestore(kept, download, importId, now) : kept;
  writeChanges(stores, before, after);
  return summary;
}

/** What an import can change, in step across every component and every tab, and the ways an import changes it. */
export function useImport(stores: ImportStores = STORES) {
  const logs = useSyncExternalStore(stores.logs.subscribe, stores.logs.read, () => NO_LOGS);
  const logsRead = useSyncExternalStore(stores.logs.subscribe, stores.logs.isReady, () => false);
  const logsKeptIn = useSyncExternalStore(stores.logs.subscribe, stores.logs.keptIn, () => null);
  const logsProgress = useSyncExternalStore(stores.logs.subscribe, stores.logs.progress, () => null);
  const saved = useSyncExternalStore(stores.saved.subscribe, stores.saved.read, () => NOTHING_SAVED);
  const lists = useSyncExternalStore(stores.lists.subscribe, stores.lists.read, () => NO_LISTS);
  const trail = useSyncExternalStore(stores.trail.subscribe, stores.trail.read, () => NO_TRAIL);
  const ready = useInBrowser() && logsRead;

  function change(apply: (before: Everything) => Everything): void {
    const before = readAll(stores);
    writeChanges(stores, before, apply(before));
  }

  return {
    /** The films an import could not find, set aside to be found later. */
    aside: trail.aside,
    /** False until the stores have been read. */
    ready,
    /** The most recent import that still has something here, or null. */
    latest: latestWholeImport({ logs, saved, lists, trail }),
    /**
     * Keeps a whole export under `importId`, and says what that did. Call it only once `ready` is true.
     * `download` is given when the file is our own download, which may hold Want to watch and lists.
     */
    keep: (choice: Choice, importId: string, download?: { extras?: Extras }) => keepImport(stores, choice, importId, download),
    /** Resolves once what the last change did to the log is kept: true when it is really in the account or on this device. */
    logsKept: () => stores.logs.kept(),
    /** The same, with how many logs the account did not take and whether importing again might add them. */
    logsOutcome: () => stores.logs.outcome(),
    /** Where the log is kept: the person's account, or this browser. */
    logsKeptIn,
    /** How far the logs on their way to the account have got. Null when none are, and where the browser keeps the log. */
    logsProgress,
    /** Whose account the logs are from, as the server named them. Null where the browser keeps the log. */
    logsPerson: () => stores.logs.person(),
    /** Sends again the logs an import could not save, and nothing else. See sendLeftAgain. */
    sendAgain: (left: LogChanges, person: string | null) => sendLeftAgain(stores, left, person),
    /** Takes back everything one import did. Resolves true once that is kept, which an account says a moment later. */
    undo: (importId: string) => undoImport(stores, importId),
    /** A film that was set aside is `film`. It goes where it was waiting to go. */
    find: (asideId: string, film: MatchedFilm) => change((before) => findAside(before, asideId, film, new Date().toISOString(), () => crypto.randomUUID())),
    /** Stops waiting for a film that was set aside. */
    dismiss: (asideId: string) => change((before) => dismissAside(before, asideId)),
  };
}
