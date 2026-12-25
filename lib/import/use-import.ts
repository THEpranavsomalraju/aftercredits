"use client";

import { useEffect, useSyncExternalStore } from "react";
import { IMPORT_RECORD_WAIT_MS } from "@/lib/config";
import { listsAreRead, listsKeptIn, listsStore, readLists, NO_LISTS, type ListsStore } from "@/lib/lists/store";
import { NOTHING_SAVED, savedStore, type SavedStore } from "@/lib/saved/store";
import { useInBrowser } from "@/lib/saved/use-saved";
import type { MatchedFilm } from "./match";
import type { Refused } from "@/lib/logs/account";
import { countChanges, NO_CHANGES, withAccountIds, withChanges, type LogChanges } from "@/lib/logs/changes";
import { NO_LOGS } from "@/lib/logs/mine";
import { logStore, type LogStore, type WriteOutcome } from "@/lib/logs/store";
import { importRecords, type ImportRecords } from "./record-account";
import { finishRestore } from "./sources/restore";
import type { Extras } from "./sources/types";
import { NO_TRAIL, trailStore, type TrailStore } from "./store";
import type { ImportRecord } from "./trail";
import { dismissAside, findAside, importCounts, keepWhole, latestWholeImport, undoWhole, withRecord, type Choice, type Everything, type ImportCounts, type KeepSummary } from "./whole";

/**
 * The four stores an import can change, and the account's own records of the person's imports (#358). `records`
 * is left out where nothing reaches an account. Without it everything here works from this browser's notes alone.
 */
export type ImportStores = { logs: LogStore; saved: SavedStore; lists: ListsStore; trail: TrailStore; records?: ImportRecords };

const STORES: ImportStores = { logs: logStore, saved: savedStore, lists: listsStore, trail: trailStore, records: importRecords };

const NO_RECORDS: ImportRecord[] = [];

/**
 * What the account has noted of the imports of the person whose logs these are. None where the browser keeps the
 * log, and none while the records in memory are another person's.
 */
function knownRecords(stores: ImportStores): ImportRecord[] {
  const { logs, records } = stores;
  if (!records || logs.keptIn() !== "account" || logs.person() === null || records.person() !== logs.person()) return NO_RECORDS;
  return records.read();
}

/** The record of one import as this browser's trail has it, or undefined. */
const notedHere = (stores: ImportStores, importId: string) => stores.trail.read().imports.find((one) => one.importId === importId);

/**
 * Sends an import's record to the account, where the account keeps the person's log. True when the account has it.
 * A record worked out from the account in a browser that did not run the import is never sent: it is not the
 * whole of what the import added.
 */
async function sendRecord(stores: ImportStores, record: ImportRecord | undefined): Promise<boolean> {
  const person = stores.logs.person();
  if (!record || record.elsewhere || !stores.records || stores.logs.keptIn() !== "account" || person === null) return false;
  return stores.records.keep(person, record);
}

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
async function undoTheRest(stores: ImportStores, importId: string, known: readonly ImportRecord[]): Promise<boolean> {
  const before = readAll(stores);
  const after = undoWhole(before, importId, known);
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
 * What an undo came to, and what the import had here just before it, as the undo itself read it: the screen says
 * what was removed and what was left from this (undoneInWords in lib/import/words.ts). `had` is null when nothing
 * here was known to be the import's, and when the undo did not start.
 */
export type UndoResult = { came: Undone; had: ImportCounts | null };

/**
 * Takes back everything one import did. `person` is whose account the import was for, when the caller knows.
 *
 * WHERE WHAT THE IMPORT ADDED IS READ FROM, in this order (recordOf in lib/import/whole.ts):
 * 1. The account's own record of the import, asked for here, before anything is touched. Any browser the person
 *    signs in on gets it, so the undo is whole wherever it is pressed.
 * 2. This browser's note, when the account has no record: an import made before the account kept them.
 * 3. What the account shows of the import, when there is neither (withRecord).
 * When the account did not answer and this browser has no note of its own, the undo does not start: going on
 * would take the logs and leave the rest with no way to undo it later.
 *
 * Where the log is kept in the account:
 * - Nothing is decided from logs that were not read from the account. When the store has none (a read failed, or
 *   it is starting again for another person), it is asked to read first. "No log of this import is here" only means
 *   the import is gone when it is said of that person's account, read successfully.
 * - The logs go first, and Want to watch, the lists and the import's record are only touched once the server has
 *   said the logs are gone. An undo that did not finish therefore still has its record, and running it again
 *   removes what is left and puts back what the import filled in. The account forgets its record last of all,
 *   once the whole undo is kept.
 *
 * Want to watch is read first too, wherever it is kept: a list that was not read looks like one the import added
 * nothing to, and the import's record would go while its films stayed.
 */
export async function undoImport(stores: ImportStores, importId: string, person?: string | null): Promise<UndoResult> {
  const notStarted: UndoResult = { came: "not-started", had: null };
  if (stores.logs.status() === "failed") stores.logs.retry();
  if (stores.saved.status() === "failed") stores.saved.retry();
  try {
    await stores.logs.ready();
    await stores.saved.ready();
  } catch {
    return notStarted;
  }
  // The lists an import made are taken out of the lists that are there, so those are read first, where an account keeps them.
  if (!(await readLists(stores.lists))) return notStarted;
  const inAccount = stores.logs.keptIn() === "account";
  const whose = stores.logs.person();
  if (inAccount && person !== undefined && whose !== person) return { came: "someone-else", had: null };

  // The account's record of the import comes first.
  let known: readonly ImportRecord[] = NO_RECORDS;
  if (inAccount && stores.records && whose !== null) {
    const asked = await stores.records.ask(importId);
    if (stores.logs.keptIn() === "account" && stores.logs.person() !== whose) return { came: "someone-else", had: null };
    const ownNote = notedHere(stores, importId);
    if (asked === "failed" && (!ownNote || ownNote.elsewhere)) return notStarted;
    if (asked !== "failed" && asked !== "none") known = [asked];
  }

  // With no record in the account, a browser that did not run the import has no note of what it added. What the
  // account shows of it is noted here first, because the logs go first and they are what shows it (withRecord in
  // lib/import/whole.ts).
  if (known.length === 0) {
    const read = readAll(stores);
    const noted = withRecord(read, importId);
    if (noted.trail !== read.trail) stores.trail.write(noted.trail);
  }

  const before = readAll(stores);
  const had = importCounts(before, importId, known);
  const after = undoWhole(before, importId, known);
  /** The undo is kept. The account's record has nothing left to say, so it goes. A record that stays does no harm. */
  const undone = async (): Promise<UndoResult> => {
    if (known.length > 0 && stores.records && whose !== null) await stores.records.forget(whose, importId);
    return { came: "undone", had };
  };
  const notFinished: UndoResult = { came: "not-finished", had };

  if (after.logs === before.logs) return (await undoTheRest(stores, importId, known)) ? undone() : notFinished;
  if (!inAccount) {
    writeChanges(stores, before, after);
    return (await stores.logs.kept()) ? undone() : notFinished;
  }

  stores.logs.write(after.logs);
  const kept = await stores.logs.kept();
  // Another person may have signed in while this waited. The rest is then theirs to keep, so it is left alone.
  if (stores.logs.keptIn() === "account" && stores.logs.person() !== whose) return { came: "someone-else", had };
  if (!kept) return notFinished;
  return (await undoTheRest(stores, importId, known)) ? undone() : notFinished;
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

/** Ids that come out the same when asked for again from the start, so one piece of work can be done twice and give the same thing. */
function replayable(make: () => string): { next: () => string; rewind: () => void } {
  const made: string[] = [];
  let at = 0;
  return {
    next: () => (made[at++] ??= make()),
    rewind: () => void (at = 0),
  };
}

/**
 * Keeps a whole export under `importId`, and says what that did. Call it only once the stores have been read.
 * `download` is given when the file is our own download, which may hold Want to watch and lists.
 *
 * The export is laid over the logs in memory, which where the account keeps the log is the whole account. So a
 * log that is here already is not sent, and the same file kept twice sends nothing the second time (addLogs in
 * lib/logs/mine.ts says when a log is here already).
 *
 * WHERE THE ACCOUNT KEEPS THE LOG, THE IMPORT'S RECORD IS IN THE ACCOUNT BEFORE ANYTHING THE IMPORT ADDS (#358).
 * Everything the import will add is worked out here before the first write, so its whole record is known then.
 * It is sent, and answered, and only then are the logs, Want to watch and the lists written. An import that stops
 * halfway (a closed tab, a lost connection) has therefore left a record that names everything it added and some
 * things it did not get to. That is safe: undo only ever takes what is really there and still as the import left
 * it (undoWhole in lib/import/whole.ts).
 *
 * The stores are read again after that answer, in case another tab changed them meanwhile, and the same ids are
 * used. When the record came out different, or the account did not take it the first time or took longer than
 * `waitMs` to say, it is sent again after the writes. When the account takes neither, the import still goes on:
 * this browser has its note, and the import can be undone from here as one made before the account kept records.
 */
export async function keepImport(
  stores: ImportStores,
  choice: Choice,
  importId: string,
  download?: { extras?: Extras },
  waitMs: number = IMPORT_RECORD_WAIT_MS,
): Promise<KeepSummary> {
  const now = new Date().toISOString();
  const ids = replayable(() => crypto.randomUUID());
  const work = () => {
    ids.rewind();
    const before = readAll(stores);
    const kept = keepWhole(before, choice, importId, now, ids.next);
    const { after, summary } = download ? finishRestore(kept, download, importId, now) : kept;
    // The import's record is in the trail only when the import did something.
    const record = after.trail === before.trail ? undefined : after.trail.imports.find((one) => one.importId === importId);
    return { before, after, summary, record };
  };

  const planned = work().record;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<false>((resolve) => void (waiting = setTimeout(() => resolve(false), waitMs)));
  const sentFirst = await Promise.race([sendRecord(stores, planned), gaveUp]);
  clearTimeout(waiting);

  const { before, after, summary, record } = work();
  writeChanges(stores, before, after);
  if (record && (!sentFirst || JSON.stringify(record) !== JSON.stringify(planned))) void sendRecord(stores, record);
  return summary;
}

/**
 * A film that was set aside is `film`: it goes where it was waiting to go, as part of the import that set it
 * aside (findAside in lib/import/whole.ts). That changes the import's record, so the account is sent it again.
 */
function findImportAside(stores: ImportStores, asideId: string, film: MatchedFilm): void {
  const importId = stores.trail.read().aside.find((one) => one.id === asideId)?.importId;
  const before = readAll(stores);
  const after = findAside(before, asideId, film, new Date().toISOString(), () => crypto.randomUUID());
  writeChanges(stores, before, after);
  const record = importId === undefined ? undefined : after.trail.imports.find((one) => one.importId === importId);
  if (record && record !== before.trail.imports.find((one) => one.importId === importId)) void sendRecord(stores, record);
}

/** For a store that is not there: it never changes, so nothing is ever told. */
const NEVER_CHANGES = () => () => {};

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
  // What the account has noted of the person's imports. It is read each time a screen that undoes or imports is
  // opened, so an import made in another browser since is known here.
  const { records } = stores;
  const known = useSyncExternalStore(records?.subscribe ?? NEVER_CHANGES, () => knownRecords(stores), () => NO_RECORDS);
  const recordsRead = useSyncExternalStore(records?.subscribe ?? NEVER_CHANGES, () => records?.isRead() ?? true, () => false);
  useEffect(() => {
    if (logsKeptIn === "account") void records?.load();
  }, [logsKeptIn, records]);
  const ready = useInBrowser() && logsRead && savedRead && listsRead && (logsKeptIn !== "account" || recordsRead);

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
    latest: latestWholeImport({ logs, saved, lists, trail }, known),
    /**
     * Keeps a whole export under `importId`, and says what that did. Call it only once `ready` is true.
     * `download` is given when the file is our own download, which may hold Want to watch and lists.
     * It answers once the stores are written, which in an account is a moment after the import's record is sent.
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
    countsOf: (importId: string) => importCounts(readAll(stores), importId, knownRecords(stores)),
    /** Takes back everything one import did, and says what came of it, which an account says a moment later. See undoImport. */
    undo: (importId: string, person?: string | null) => undoImport(stores, importId, person),
    /** A film that was set aside is `film`. It goes where it was waiting to go. */
    find: (asideId: string, film: MatchedFilm) => findImportAside(stores, asideId, film),
    /** Stops waiting for a film that was set aside. */
    dismiss: (asideId: string) => change((before) => dismissAside(before, asideId)),
  };
}
