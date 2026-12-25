"use client";

import { useSyncExternalStore } from "react";
import { listsAreRead, listsKeptIn, listsStore, readLists, NO_LISTS, type ListsStore } from "@/lib/lists/store";
import { NOTHING_SAVED, savedStore, type SavedStore } from "@/lib/saved/store";
import { useInBrowser } from "@/lib/saved/use-saved";
import type { MatchedFilm } from "./match";
import type { Refused } from "@/lib/logs/account";
import { countChanges, NO_CHANGES, withAccountIds, withChanges, type LogChanges } from "@/lib/logs/changes";
import { NO_LOGS } from "@/lib/logs/mine";
import { logStore, type LogStore, type WriteOutcome } from "@/lib/logs/store";
import { finishRestore } from "./sources/restore";
import type { Extras } from "./sources/types";
import { NO_TRAIL, trailStore, type TrailStore } from "./store";
import { dismissAside, findAside, importCounts, keepWhole, latestWholeImport, undoWhole, withRecord, type Choice, type Everything, type KeepSummary } from "./whole";

/** The four stores an import can change. */
export type ImportStores = { logs: LogStore; saved: SavedStore; lists: ListsStore; trail: TrailStore };

const STORES: ImportStores = { logs: logStore, saved: savedStore, lists: listsStore, trail: trailStore };

/** Everything as the stores hold it now. */
function readAll(stores: ImportStores): Everything {
  return { logs: stores.logs.read(), saved: stores.saved.read(), lists: stores.lists.read(), trail: stores.trail.read() };
}

/**
 * Writes the parts that changed, and only those. Want to watch and the lists go wherever their own stores keep
 * them: the account, or this browser (createMySaved in lib/saved/store.ts, createMyLists in lib/lists/store.ts).
 * In an account, a write of the lists here is sent as what changed. The trail is kept in this browser.
 */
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
 * Takes back what one import did besides its logs. False when Want to watch did not take it.
 *
 * The films go off Want to watch first, and the lists and the import's record are only touched once that is
 * kept, which an account says a moment later. An undo that did not finish therefore still has its record, and
 * can be run again.
 */
async function undoTheRest(stores: ImportStores, importId: string): Promise<boolean> {
  const before = readAll(stores);
  const after = undoWhole(before, importId);
  if (after.saved !== before.saved) {
    stores.saved.write(after.saved);
    if (!(await stores.saved.kept())) return false;
  }
  writeTheRest(stores, { ...before, saved: after.saved }, after);
  return true;
}

/**
 * What came of undoing an import.
 * - "undone": what it added is gone, and that is kept. What the person changed since is left, and so is what a
 *   browser that did not run the import cannot tell was the import's: `latest` says which, before the undo (ImportCounts).
 * - "not-finished": the account did not take all of it. What is left is on screen again, and it can be run again.
 * - "not-started": the person's log or Want to watch could not be read, so nothing is known about what the import left there.
 *   Nothing was touched, and it can be run again.
 * - "someone-else": the logs on screen are another person's now. Nothing was touched.
 */
export type Undone = "undone" | "not-finished" | "not-started" | "someone-else";

/**
 * Takes back everything one import did. `person` is whose account the import was for, when the caller knows.
 *
 * Where the log is kept in the account:
 * - Nothing is decided from logs that were not read from the account. When the store has none (a read failed, or
 *   it is starting again for another person), it is asked to read first. "No log of this import is here" only means
 *   the import is gone when it is said of that person's account, read successfully.
 * - The logs go first, and Want to watch, the lists and the import's record are only touched once the server has
 *   said the logs are gone. An undo that did not finish therefore still has its record, and running it again
 *   removes what is left and puts back what the import filled in.
 *
 * Want to watch is read first too, wherever it is kept: a list that was not read looks like one the import added
 * nothing to, and the import's record would go while its films stayed.
 */
export async function undoImport(stores: ImportStores, importId: string, person?: string | null): Promise<Undone> {
  if (stores.logs.status() === "failed") stores.logs.retry();
  if (stores.saved.status() === "failed") stores.saved.retry();
  try {
    await stores.logs.ready();
    await stores.saved.ready();
  } catch {
    return "not-started";
  }
  // The lists an import made are taken out of the lists that are there, so those are read first, where an account keeps them.
  if (!(await readLists(stores.lists))) return "not-started";
  const inAccount = stores.logs.keptIn() === "account";
  const whose = stores.logs.person();
  if (inAccount && person !== undefined && whose !== person) return "someone-else";

  // A browser that did not run the import has no note of what it added. What the account shows of it is noted
  // here first, because the logs go first and they are what shows it (withRecord in lib/import/whole.ts).
  const read = readAll(stores);
  const noted = withRecord(read, importId);
  if (noted.trail !== read.trail) stores.trail.write(noted.trail);

  const before = readAll(stores);
  const after = undoWhole(before, importId);
  if (after.logs === before.logs) return (await undoTheRest(stores, importId)) ? "undone" : "not-finished";
  if (!inAccount) {
    writeChanges(stores, before, after);
    return (await stores.logs.kept()) ? "undone" : "not-finished";
  }

  stores.logs.write(after.logs);
  const kept = await stores.logs.kept();
  // Another person may have signed in while this waited. The rest is then theirs to keep, so it is left alone.
  if (stores.logs.keptIn() === "account" && stores.logs.person() !== whose) return "someone-else";
  if (!kept) return "not-finished";
  return (await undoTheRest(stores, importId)) ? "undone" : "not-finished";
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
  const outcome = await stores.logs.outcome();
  return outcome.someoneElse ? "someone-else" : outcome;
}

/** What the import screen knows about an import's logs after a try at saving them. */
export type Tried = {
  /** "yes" only when every log is in the account. */
  kept: "yes" | "no";
  /** The logs still to send. "Try again" sends these. */
  left: LogChanges;
  /** How many logs the account refused for good, by reason, over every try. */
  refused: Refused;
  someoneElse: boolean;
  askedToWaitMs: number | null | undefined;
};

/**
 * What one try at saving came to, laid over what the tries before it left. What is refused for good adds up.
 * A log is only ever taken out of `left` by an answer that says it is saved or refused: a try that was dropped
 * says neither, so what it was to send is still left, and still counted as not saved.
 */
export function afterTry(before: Pick<Tried, "left" | "refused">, saved: WriteOutcome): Tried {
  if (saved.someoneElse) return { kept: "no", left: NO_CHANGES, refused: before.refused, someoneElse: true, askedToWaitMs: undefined };
  if (saved.dropped) return { kept: "no", left: before.left, refused: before.refused, someoneElse: false, askedToWaitMs: undefined };
  const refused: Refused = { ...before.refused };
  for (const [reason, count] of Object.entries(saved.refused) as [keyof Refused, number][]) refused[reason] = (refused[reason] ?? 0) + count;
  const allSaved = saved.kept && Object.keys(refused).length === 0;
  return { kept: allSaved ? "yes" : "no", left: saved.left, refused, someoneElse: false, askedToWaitMs: saved.askedToWaitMs };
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
  const savedRead = useSyncExternalStore(stores.saved.subscribe, stores.saved.isReady, () => false);
  const savedKeptIn = useSyncExternalStore(stores.saved.subscribe, stores.saved.keptIn, () => null);
  const lists = useSyncExternalStore(stores.lists.subscribe, stores.lists.read, () => NO_LISTS);
  const trail = useSyncExternalStore(stores.trail.subscribe, stores.trail.read, () => NO_TRAIL);
  // An import is laid over Want to watch and the lists as well as the log, so all three must have been read. Lists
  // kept in an account are not there at once.
  const listsRead = useSyncExternalStore(stores.lists.subscribe, () => listsAreRead(stores.lists), () => false);
  const listsIn = useSyncExternalStore(stores.lists.subscribe, () => listsKeptIn(stores.lists), () => null);
  const ready = useInBrowser() && logsRead && savedRead && listsRead;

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
    /** Where Want to watch is kept: the person's account, or this browser. Null until that is known. */
    savedKeptIn,
    /** Resolves once what the last change did to Want to watch has an answer: kept, or the reason it was not. */
    savedOutcome: () => stores.saved.outcome(),
    /** Where the lists are kept: the person's account, or this browser. Null until that is known. */
    listsKeptIn: listsIn,
    /** How far the logs on their way to the account have got. Null when none are, and where the browser keeps the log. */
    logsProgress,
    /** Whose account the logs are from, as the server named them. Null where the browser keeps the log. */
    logsPerson: () => stores.logs.person(),
    /** Sends again the logs an import could not save, and nothing else. See sendLeftAgain. */
    sendAgain: (left: LogChanges, person: string | null) => sendLeftAgain(stores, left, person),
    /** What one import has here now: what undoing it removes and what that leaves. Ask before `undo`, to say it after. */
    countsOf: (importId: string) => importCounts(readAll(stores), importId),
    /** Takes back everything one import did, and says what came of it, which an account says a moment later. See undoImport. */
    undo: (importId: string, person?: string | null) => undoImport(stores, importId, person),
    /** A film that was set aside is `film`. It goes where it was waiting to go. */
    find: (asideId: string, film: MatchedFilm) => change((before) => findAside(before, asideId, film, new Date().toISOString(), () => crypto.randomUUID())),
    /** Stops waiting for a film that was set aside. */
    dismiss: (asideId: string) => change((before) => dismissAside(before, asideId)),
  };
}
