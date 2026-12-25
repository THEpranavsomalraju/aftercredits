import { LOGS_MAX, type FilmCut, type HowWatched } from "@/lib/config";
import { formatCount } from "@/lib/format";
import { logsFromKept } from "@/lib/import/legacy";
import { supabaseConfigured } from "@/lib/supabase/env";
import { accountKeeper, toChange, type AccountKeeper, type Refused, type SaveProgress } from "./account";
import { brokenRule, withChangeLaid, type LogChangeToSend } from "./edit";
import type { DetailsFix } from "./details";
import { checkLog, everyoneAfterSaving, type CheckLogResult } from "./actions";
import { changesBetween, countChanges, NO_CHANGES, nothingChanged, stillToMake, type LogChanges } from "./changes";
import { addLog, isLogFull, NO_LOGS, parseLogs, toCheckedLog, type LogFilm, type MyLog } from "./mine";
import { signedInReader, type Reader } from "./reader";
import { marksSpoilers } from "./log";
import { logChangeSchema, newLogSchema } from "./wire";
import { otherTabs as tabsNamed, type OtherTabs } from "@/lib/other-tabs";

export type { OtherTabs };

/**
 * Where a person's own logs are kept.
 *
 * THIS IS THE SEAM for logs. Every screen that shows or changes the person's own logs goes
 * through a LogStore, and nothing else knows where they are. The server says where that is
 * (see createMyLogs at the end of this file): in the person's account, or in this browser on
 * a copy of the site with no database.
 *
 * It is like the Store in lib/browser-store.ts, with one difference: the logs are not there
 * the moment the page starts, so there is a way to ask whether they have been read yet.
 */
export type LogStore = {
  /** Every log. The very same list until it changes. Empty until the logs have been read. */
  read: () => MyLog[];
  /** True once the logs have been read. Until then nothing may be written. */
  isReady: () => boolean;
  /** Resolves once the logs have been read, and rejects when they could not be. Asking starts the reading. */
  ready: () => Promise<void>;
  /** Replaces every log, and tells everyone who subscribed. Call it only once the store is ready. */
  write: (logs: MyLog[]) => void;
  /** Calls `onChange` after every change, from this page or another tab. Asking starts the reading. */
  subscribe: (onChange: () => void) => () => void;
  /**
   * Resolves once the last write has been kept: true when it is really in the account or on the device, false
   * when the server or the browser refused. After a false, an account's log shows what the account really holds.
   */
  kept: () => Promise<boolean>;
  /** The same, with how much of the last write was not kept and whether writing it again might help. */
  outcome: () => Promise<WriteOutcome>;
  /** Checks one new log from the log window and keeps it. See addToAccount and the browser's `add` below. */
  add: (log: LogToSave) => Promise<AddOutcome>;
  /**
   * Writes a review on a log the person already has, or changes the one it has. See writeInAccount and the
   * browser's `writeReview` below.
   */
  writeReview: (id: string, review: ReviewToSave) => Promise<ReviewOutcome>;
  /**
   * Changes one log the person already has, from the log window (#364): only the parts `change` names. It
   * resolves once the change is kept, with the log as it is kept, or with why it was not. Until then the log
   * reads as it did, so a change that fails leaves it as it was. See editInAccount and the browser's `edit` below.
   */
  edit: (id: string, change: LogChangeToSend) => Promise<ReviewOutcome>;
  /**
   * Removes one log, and what was written on it. It resolves once the log is really gone, or with why it is
   * not. Until then the log stays where it is. A log that is gone already is removed.
   */
  remove: (id: string) => Promise<RemoveOutcome>;
  /** "failed" is when the server could not say what the person has logged. That is never shown as an empty log. */
  status: () => LogsStatus;
  /** Asks again after "failed". */
  retry: () => void;
  /** Where the logs are kept. Null until that is known. */
  keptIn: () => KeptIn | null;
  /** True while something shown here is still on its way to the account, and so may yet be taken back. */
  isSaving: () => boolean;
  /**
   * How far the write that is on its way to the account has got: how many of its logs are saved, of how many.
   * Null when no write is on its way, and always where the browser keeps the log. The very same object until it changes.
   */
  progress: () => SaveProgress | null;
  /** Whose account these logs are from, as the server named them. Null where the browser keeps the log, and until read. */
  person: () => string | null;
  /**
   * Asks who is signed in right now. False when it is not the person these logs belong to: they are then forgotten
   * at once and read again. Anything that hands the logs to someone, such as the download, asks this first.
   */
  stillTheirs: () => Promise<boolean>;
};

/** What came of a write. `notSaved` counts the logs the account did not take, when it could count them. */
export type WriteOutcome = {
  kept: boolean;
  notSaved: number;
  /** True when `left` holds something: writing it again may save it. */
  tryAgain: boolean;
  /** How many logs the write had to add, change or remove. */
  total: number;
  /** What was not saved and may be when it is written again (see withChanges in lib/logs/changes.ts). Kept only in memory. */
  left: LogChanges;
  /** How many logs the account refused for good, by reason. */
  refused: Refused;
  /**
   * True when nothing can be said about this write: it was never sent, or its answer came after the logs it was
   * made on were given up. Whatever it was to save may or may not be saved, so nobody may count it as saved.
   */
  dropped?: boolean;
  /** True when the server said another person is signed in now. Nothing more was sent, and nothing may be sent again. */
  someoneElse?: boolean;
  /** Set when the server asked for a pause before more is sent: how many milliseconds, or null when it did not say. */
  askedToWaitMs?: number | null;
};

export type LogsStatus = "loading" | "failed" | "ready";
export type KeptIn = "account" | "browser";

/** One log as the log window hands it over: what the person chose and typed, not yet checked. */
export type LogToSave = {
  /** Made by the browser, once for each time the window is opened, so sending it twice saves it once. */
  id: string;
  film: LogFilm;
  /** The day on the person's own calendar. */
  watchedOn: string;
  loggedAt: string;
  rating?: number;
  text: string;
  /**
   * Where and how they watched it, as they wrote it, and what they corrected by hand in what was understood.
   * The details below are sorted from the line when the log is checked (lib/logs/details.ts).
   */
  detailsLine?: string;
  detailsFix?: DetailsFix;
  /** The details already sorted, for a log that has no line. With a line they are not used. */
  howWatched?: HowWatched;
  cut?: FilmCut;
  versionNote?: string;
  where?: string;
  watchedWith?: string;
  didNotFinish: boolean;
  onlyMe: boolean;
  spoilers: boolean;
};

/** What the log window shows beside a saved rating. See CheckLogResult in lib/logs/actions.ts for each part. */
export type ShownAfterSaving = Pick<Extract<CheckLogResult, { ok: true }>, "everyoneScore" | "everyoneFromTmdb" | "ratingCount" | "counted" | "scored">;

/** What came of adding a log: the log as it was kept, or why it was not, in words for the person. */
export type AddOutcome = { ok: true; log: MyLog; shown: ShownAfterSaving } | { ok: false; reason: string };

/** A review for a log that is already kept: the words, and the two choices that are about the words. */
export type ReviewToSave = { text: string; spoilers: boolean; onlyMe: boolean };

/** What came of writing a review or changing a log: the log as it is kept now, or why it was not, in words for the person. */
export type ReviewOutcome = { ok: true; log: MyLog } | { ok: false; reason: string };

/** What came of removing a log: it is gone, or why it is not, in words for the person. */
export type RemoveOutcome = { ok: true } | { ok: false; reason: string };

/** The words of a review and who may read them, as writeReview sends them. */
type ReviewChange = { text: string; spoilers: boolean; onlyMe: boolean };

/**
 * A review as it is sent and kept, checked with the rules PATCH /me/logs/:id has (lib/logs/wire.ts), or the line
 * for the rule it breaks. With nothing written there is nothing to cover, so the spoiler mark goes.
 */
function checkedReview(review: ReviewToSave): { ok: true; change: ReviewChange } | { ok: false; reason: string } {
  const { text, spoilers, onlyMe } = review;
  const checked = logChangeSchema.safeParse({ text, spoilers, onlyMe }, { error: () => REVIEW_NOT_SAVED });
  if (!checked.success) return { ok: false, reason: checked.error.issues[0].message };
  const words = checked.data.text ?? "";
  return { ok: true, change: { text: words, spoilers: marksSpoilers({ text: words, spoilers }), onlyMe } };
}

/** A log with a review laid over it, in the shape the person's own log keeps it: a choice that is "no" is left out. */
function withReview(log: MyLog, change: ReviewChange): MyLog {
  const next: MyLog = { ...log, text: change.text };
  if (change.spoilers) next.spoilers = true;
  else delete next.spoilers;
  if (change.onlyMe) next.onlyMe = true;
  else delete next.onlyMe;
  return next;
}

const REVIEW_NOT_SAVED = "Your review didn’t save. Try again.";
const CHANGES_NOT_SAVED = "Your changes didn’t save. Try again.";
const LOG_NOT_DELETED = "That log didn’t delete. Try again.";

/**
 * A change from the log window, checked with the rules PATCH /me/logs/:id has (lib/logs/wire.ts) and laid over the
 * log it is for, or the line for the rule it breaks.
 */
function checkedEdit(stored: MyLog, change: LogChangeToSend): { ok: true; log: MyLog } | { ok: false; reason: string } {
  // A rule with a line of its own answers with that line. Zod's own words are not written for a visitor.
  const checked = logChangeSchema.safeParse(change, { error: () => CHANGES_NOT_SAVED });
  if (!checked.success) return { ok: false, reason: checked.error.issues[0].message };
  const log = withChangeLaid(stored, checked.data);
  const broken = brokenRule(stored, log);
  return broken ? { ok: false, reason: broken } : { ok: true, log };
}

/** Checks a log on the server. Passed in by tests. */
type CheckLog = (input: unknown) => Promise<CheckLogResult>;

/** The same line the server gives when the account's log is full (lib/logs/answers.ts). */
const LOG_FULL = `Your log is full at ${formatCount(LOGS_MAX)}. This one wasn’t saved.`;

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
export function createLogStore(keeper: LogKeeper, older: OlderLogs = NO_OLDER_LOGS, check: CheckLog = checkLog): LogStore {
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

  function write(next: MyLog[]): void {
    logs = next.length === 0 ? NO_LOGS : next;
    tell();
    save();
  }

  return {
    read: () => logs,
    isReady: () => isReady,
    ready,
    write,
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
    outcome: () => lastSave.then((kept) => ({ ...KEPT, kept })),
    /** The server checks the log and hands it back, and this browser keeps exactly that. */
    async add(typed) {
      const { id, film, watchedOn, loggedAt, ...words } = typed;
      const checked = await check({ filmId: film.filmId, ...words });
      if (!checked.ok) return { ok: false, reason: checked.message };

      await ready();
      if (isLogFull(logs)) return { ok: false, reason: LOG_FULL };
      // A film found by searching comes without its director. The server looked the film up, and says who.
      const director = film.director || checked.director;
      const log: MyLog = { ...checked.log, id, film: { ...film, ...(director && { director }) }, watchedOn, loggedAt };
      write(addLog(logs, log));
      const { everyoneScore, everyoneFromTmdb, ratingCount, counted, scored } = checked;
      return { ok: true, log, shown: { everyoneScore, everyoneFromTmdb, ratingCount, counted, scored } };
    },
    /** The review is checked with the rules the account's route has, and this browser keeps the log with it. */
    async writeReview(id, review) {
      const checked = checkedReview(review);
      if (!checked.ok) return checked;
      await ready();
      const stored = logs.find((log) => log.id === id);
      if (!stored) return { ok: false, reason: REVIEW_NOT_SAVED };
      const log = withReview(stored, checked.change);
      write(logs.map((one) => (one === stored ? log : one)));
      return (await lastSave) ? { ok: true, log } : { ok: false, reason: REVIEW_NOT_SAVED };
    },
    /** Checked with the rules the account's route has. This browser keeps the log as the change leaves it. */
    async edit(id, change) {
      await ready();
      const stored = logs.find((log) => log.id === id);
      if (!stored) return { ok: false, reason: CHANGES_NOT_SAVED };
      const checked = checkedEdit(stored, change);
      if (!checked.ok) return checked;
      const before = logs;
      write(logs.map((one) => (one === stored ? checked.log : one)));
      if (await lastSave) return { ok: true, log: checked.log };
      // The browser refused to store it. The log reads as it did, unless something else was written since.
      if (logs.includes(checked.log)) write(before);
      return { ok: false, reason: CHANGES_NOT_SAVED };
    },
    async remove(id) {
      await ready();
      const stored = logs.find((log) => log.id === id);
      if (!stored) return { ok: true };
      const before = logs;
      const without = logs.filter((log) => log !== stored);
      write(without);
      if (await lastSave) return { ok: true };
      if (logs === without) write(before);
      return { ok: false, reason: LOG_NOT_DELETED };
    },
    status: () => (isReady ? "ready" : "loading"),
    retry() {},
    keptIn: () => "browser",
    isSaving: () => false,
    progress: () => null,
    person: () => null,
    stillTheirs: async () => true,
  };
}

// The logs are kept in this browser's IndexedDB, not in localStorage like Want to watch and
// the lists. localStorage stops at about five million characters for the whole site, and a
// long history with its reviews can be larger than that (the sizes measured are in the pull
// request for #151). IndexedDB has room, and keeps the logs as they are without turning them into text.

export const LOGS_DATABASE = "my-logs";
export const LOGS_STORE = "logs";
/** Every log is kept as one list under one key, so a change is one write. */
export const LOGS_KEY = "all";
const DATABASE = LOGS_DATABASE;
const STORE = LOGS_STORE;
const KEY = LOGS_KEY;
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

/** The other tabs of this site, told on the logs' own name. See lib/other-tabs.ts. */
export function otherTabs(): OtherTabs {
  return tabsNamed(CHANNEL);
}

/** The keeper that uses this browser's IndexedDB. */
export function browserKeeper(): LogKeeper {
  return {
    load: () => run("readonly", (store) => store.get(KEY)),
    save: async (logs) => {
      await run("readwrite", (store) => store.put(logs, KEY));
    },
    ...otherTabs(),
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

const KEPT: WriteOutcome = { kept: true, notSaved: 0, tryAgain: false, total: 0, left: NO_CHANGES, refused: {} };
/** A write that was never sent, because the logs it was made on turned out not to be saved, or not to be this person's. */
const DROPPED: WriteOutcome = { ...KEPT, kept: false, dropped: true };

/**
 * What the log window shows beside a log saved to the account. A finished, rated film counts toward the Everyone
 * score, with or without a review and private or not (countedRatings in lib/logs/saved.ts). Scores stay hidden until
 * the person rates, so the film's number is asked for only with a rating. When it cannot be had, none is shown.
 */
async function shownInAccount(log: { tmdbId: number; rating?: number; didNotFinish: boolean }): Promise<ShownAfterSaving> {
  const none = { everyoneScore: null, everyoneFromTmdb: false, ratingCount: 0 };
  if (log.rating === undefined) return { ...none, counted: false, scored: true };
  const everyone = await everyoneAfterSaving(log.tmdbId).catch(() => none);
  return { ...everyone, counted: !log.didNotFinish, scored: true };
}

/** A log the rules refused without a line of their own. The window only sends what its own controls allow, so this is rare. */
const NOT_SAVED = "That log wasn’t saved. Check it and try again.";
/** The person's log could not be read, so nothing can be added to it. */
const NOT_LOADED = "Your log didn’t load, so this wasn’t saved. Try again.";
/**
 * Only on a copy of the site with a database and no TMDB token. Its films are the demo's made-up ones, and the
 * account knows a film by its TMDB id. Whoever reads this runs that copy, so it says what they can do about it.
 */
const NEEDS_REAL_FILM = "This copy’s made-up films can’t be saved to an account. Add a TMDB token to log real ones.";

/**
 * The person's own logs, wherever they are kept. The server says where: in the account, or in this browser on a
 * copy of the site with no database. On a laptop with no sign-in keys there is nobody to ask, and the browser keeps them.
 *
 * WHERE THE ACCOUNT KEEPS THEM, THIS STORE OPENS NOTHING THE BROWSER STORED BEFORE: not its IndexedDB and not the
 * films an old import left. A browser's log is one list for whoever used it, so it may be another person's. That is
 * why the browser's store is only made, by `inBrowser`, once the server has said the browser keeps the log.
 * What a browser still holds from before is counted, and moved only when the person says it is theirs, by
 * lib/logs/left-here.ts and lib/logs/mover.ts. No screen draws it.
 *
 * In the account:
 * - A change shows at once and is sent after. When the server takes it, the saved rows replace the ones shown.
 *   When it does not, the account is read again and that is what shows, so the screen never claims a log that is not saved.
 * - When the server cannot say what the person has logged, the status is "failed" and no log is shown. That is
 *   never read as an empty log, or "Nothing logged yet" would show for a person who has thousands.
 * - It is all forgotten when the last screen stops listening, so the next person to sign in never sees it.
 */
export function createMyLogs(
  hasSignIn: boolean = supabaseConfigured,
  account: AccountKeeper = accountKeeper(),
  inBrowser: () => LogStore = () => createLogStore(browserKeeper(), keptFilms),
  tabs: OtherTabs = otherTabs(),
  reader: Reader | null = hasSignIn ? signedInReader() : null,
): LogStore {
  const listeners = new Set<() => void>();
  let where: KeptIn | null = null;
  let failed = false;
  let choosing: Promise<void> | null = null;
  // Goes up with each question, so an answer that comes back after a newer one is ignored.
  let asked = 0;

  let browser: LogStore | null = null;
  let stopBrowser = () => {};
  let stopTabs = () => {};
  let stopReader = () => {};
  /** Who this browser's sign-in last said is signed in. Undefined until it has said. */
  let signedInAs: string | null | undefined;

  // The rest is only for a log kept in the account.
  let logs = NO_LOGS;
  /** Who the server took the reader to be. Every write sends it back, so a tab never writes into another person's account. */
  let person = "";
  let lastSave: Promise<WriteOutcome> = Promise.resolve(KEPT);
  /** How many adds and writes are on their way to the account. */
  let sending = 0;
  /** How far the write being sent has got. */
  let progress: SaveProgress | null = null;
  /** How many adds and writes have ever started. A read that began before one of them may not have it. */
  let started = 0;
  // Goes up when the account is read again after a write failed. A write that was waiting its turn is then dropped:
  // it was made on top of logs that turned out not to be saved.
  let generation = 0;
  // Goes up when everything is forgotten, so an answer for the person before is never shown to the next.
  let session = 0;
  /** True when another tab saved while this one was sending. The account is read again once this one is done. */
  let readLater = false;

  const tell = () => {
    for (const listener of listeners) listener();
  };

  const asList = (list: MyLog[]) => (list.length === 0 ? NO_LOGS : list);

  /** The browser keeps the log: everything goes through the browser's own store from here on. */
  function keepInBrowser(): Promise<void> {
    browser ??= inBrowser();
    where = "browser";
    stopBrowser();
    stopBrowser = listeners.size > 0 ? browser.subscribe(tell) : () => {};
    tell();
    return browser.ready();
  }

  /** Finds out where the log is kept, and reads it. */
  async function choose(): Promise<void> {
    // A laptop with no sign-in keys has no accounts, so there is nobody to ask about.
    if (!hasSignIn) return keepInBrowser();

    const question = ++asked;
    const answer = await account.load();
    if (question !== asked) return;

    if (answer === "failed") {
      failed = true;
      return tell();
    }
    if (answer.keptIn === "browser") return keepInBrowser();
    where = "account";
    person = answer.person;
    logs = asList(answer.logs);
    tell();
  }

  function ready(): Promise<void> {
    choosing ??= choose();
    return choosing.then(() => {
      if (where === "browser" && browser) return browser.ready();
      if (where !== "account") throw new Error("The logs could not be read.");
    });
  }

  function retry(): void {
    if (!failed) return;
    failed = false;
    choosing = choose();
    tell();
  }

  /** Another tab saved to the account. What it saved is read, unless this tab is in the middle of saving. */
  async function catchUp(): Promise<void> {
    if (where !== "account") return;
    if (sending > 0) {
      readLater = true;
      return;
    }
    const question = ++asked;
    const since = started;
    const answer = await account.load();
    if (question !== asked || where !== "account") return;
    if (sending > 0) {
      readLater = true;
      return;
    }
    // A log was saved while this was being read, and the pages read first may not have it. Showing them would
    // make a saved log vanish, so the account is read once more.
    if (started !== since) return catchUp();
    // When the reading fails, what this tab already has stays.
    if (answer === "failed" || answer.keptIn !== "account") return;
    person = answer.person;
    logs = asList(answer.logs);
    tell();
  }

  /** A write was not saved, or not all of it. The account is read again, so only what it really holds is shown. */
  async function showWhatWasSaved(): Promise<void> {
    generation++;
    for (;;) {
      const question = ++asked;
      const since = started;
      const answer = await account.load();
      if (question !== asked) return;
      // A log was added while this was being read. What was read may not have it, so it is read once more.
      if (started !== since && answer !== "failed") continue;
      // A write made while this was being read was made on top of logs that are about to go, so it is dropped too.
      generation++;
      if (answer !== "failed" && answer.keptIn === "account") {
        person = answer.person;
        logs = asList(answer.logs);
      } else {
        where = null;
        failed = true;
        logs = NO_LOGS;
      }
      return;
    }
  }

  /**
   * The logs on screen are not, or may not be, the logs of whoever is signed in now. They are taken off the screen
   * at once, before anything is asked, and then the server is asked whose logs to show.
   */
  function startAgain(): void {
    forget();
    choosing = choose();
    tell();
  }

  /**
   * This browser's sign-in says `id` is signed in now, or nobody. True when that made the logs start again.
   *
   * They start again when the sign-in names someone other than it named last. The first time it speaks, they
   * start again only when logs of an account are on screen and it names someone else. A sign-in that never agrees
   * with the server therefore costs one more read, and not one on every look at the tab.
   */
  function personIs(id: string | null): boolean {
    const before = signedInAs;
    signedInAs = id;
    // The browser's own log is one list for whoever uses the browser, so there is nothing to change.
    if (where === "browser") return false;
    if (before === undefined ? where !== "account" || id === person : id === before) return false;
    startAgain();
    signedInAs = id;
    return true;
  }

  async function stillTheirs(): Promise<boolean> {
    if (where !== "account" || !reader) return true;
    const id = await reader.now();
    if (id === "unknown" || where !== "account") return true;
    return !personIs(id);
  }

  /** One add or write is done. */
  function sent(): void {
    sending--;
    tell();
    if (sending === 0 && readLater) {
      readLater = false;
      void catchUp();
    }
  }

  /** Sends what turns `before` into `next`, and says whether the account now holds all of it. */
  async function send(before: MyLog[], next: MyLog[], mine: number): Promise<WriteOutcome> {
    if (mine !== generation || where !== "account") return DROPPED;
    const changes = changesBetween(before, next);
    if (nothingChanged(changes)) return KEPT;

    const total = countChanges(changes);
    progress = { done: 0, total };
    tell();
    const outcome = await account.save(person, changes, (now) => {
      // An answer for a write that was dropped meanwhile says nothing about what is on screen now.
      if (mine !== generation) return;
      progress = now;
      tell();
    });
    if (mine !== generation) return DROPPED;
    // Even a write that was not all saved may have saved some of it.
    tabs.announce();
    const refused = Object.values(outcome.refused).reduce((sum, count) => sum + count, 0);
    if (outcome.someoneElse) {
      // Another person is signed in now. Their logs are read, and nothing of the person before stays on screen meanwhile.
      startAgain();
      return { ...DROPPED, notSaved: outcome.notSaved, total, someoneElse: true };
    }
    if (outcome.notSaved > 0) {
      await showWhatWasSaved();
      // A request that got no answer may have been saved all the same. What the account holds now says which were.
      // When the account could not be read again, nothing is known, and everything that was left is still left.
      const { left, gone } = where === "account" ? stillToMake(outcome.left, logs, (now, to) => toChange(now, to) !== null) : { left: outcome.left, gone: 0 };
      // A change to a log that is gone from the account cannot be made by any try, so it is refused for good.
      const refusedFor: Refused = gone > 0 ? { ...outcome.refused, other: (outcome.refused.other ?? 0) + gone } : outcome.refused;
      const notSaved = refused + gone + countChanges(left);
      const asked = outcome.askedToWaitMs !== undefined && countChanges(left) > 0 ? { askedToWaitMs: outcome.askedToWaitMs } : {};
      return { kept: notSaved === 0, notSaved, tryAgain: countChanges(left) > 0, total, left, refused: refusedFor, ...asked };
    }
    // The rows as the server saved them replace the ones shown meanwhile. A log changed again since then is left
    // alone: that change is on its way in a later write.
    const shown = new Set([...changes.added, ...changes.changed.map(({ to }) => to)]);
    const saved = new Map(outcome.saved.map((log) => [log.id, log]));
    logs = logs.map((log) => (shown.has(log) ? (saved.get(log.id) ?? log) : log));
    return { ...KEPT, total };
  }

  function write(next: MyLog[]): void {
    if (where === "browser") return browser?.write(next);
    // Nothing may be written before the logs have been read.
    if (where !== "account") return;
    const before = logs;
    const mine = generation;
    logs = asList(next);
    sending++;
    started++;
    tell();
    // One write after another, so an older one can never land on top of a newer one.
    lastSave = lastSave
      .then(() => send(before, next, mine))
      .finally(() => {
        // How far it got is said until the account has been read again, so the line does not empty while that is read.
        progress = null;
        sent();
      });
  }

  /**
   * One new log from the log window, for an account:
   * 1. It is checked with the very rules the server uses. A broken rule gives its line, and nothing is sent.
   * 2. It goes in the list at once, so it shows on every screen behind the window.
   * 3. It is sent. With no answer it is sent again, with the same id, so it can never be saved twice.
   * 4. Saved: the row the server gave replaces it.
   * 5. Refused, or no answer: it is taken back out, and the reason is given to the window, which keeps the form.
   */
  async function addToAccount(typed: LogToSave): Promise<AddOutcome> {
    const { film, loggedAt, ...words } = typed;
    if (film.tmdbId === undefined) return { ok: false, reason: NEEDS_REAL_FILM };
    // A rule with a line of its own answers with that line. Zod's own words are not written for a visitor.
    const checked = newLogSchema.safeParse({ ...words, tmdbId: film.tmdbId }, { error: () => NOT_SAVED });
    if (!checked.success) return { ok: false, reason: checked.error.issues[0].message };
    if (isLogFull(logs)) return { ok: false, reason: LOG_FULL };

    const shown: MyLog = { ...toCheckedLog(checked.data), id: checked.data.id, film, watchedOn: checked.data.watchedOn, loggedAt };
    const mine = session;
    logs = [...logs, shown];
    sending++;
    started++;
    tell();

    const added = await account.add(person, checked.data);
    if (mine === session && where === "account") {
      // Another person is signed in now. Nothing of the person before stays on screen while their logs are read.
      if (!added.ok && added.someoneElse) startAgain();
      else if (!added.ok) logs = asList(logs.filter((log) => log !== shown));
      else if (logs.includes(shown)) logs = logs.map((log) => (log === shown ? added.log : log));
      // The account was read again meanwhile. What was read has the log, unless it was read a moment too early.
      else if (!logs.some((log) => log.id === added.log.id)) logs = [...logs, added.log];
    }
    if (added.ok) tabs.announce();
    sent();
    if (!added.ok) return { ok: false, reason: added.reason };
    return { ok: true, log: added.log, shown: await shownInAccount(checked.data) };
  }

  /**
   * A review for a log the account already holds:
   * 1. It is checked with the very rules the server uses. A broken rule gives its line, and nothing is sent.
   * 2. The log shows the words at once.
   * 3. It is sent to PATCH /me/logs/:id once every write before it has been answered, so it cannot land under an
   *    older one, and a log added a moment ago is in the account by then. That route has the review checked (#44).
   * 4. Saved: the row the server gave replaces the log.
   * 5. Refused, or no answer: the log goes back to what it said, and the reason is given to whoever asked.
   */
  async function writeInAccount(id: string, review: ReviewToSave): Promise<ReviewOutcome> {
    const checked = checkedReview(review);
    if (!checked.ok) return checked;
    const stored = logs.find((log) => log.id === id);
    if (!stored) return { ok: false, reason: REVIEW_NOT_SAVED };

    const shown = withReview(stored, checked.change);
    const mine = session;
    const asPerson = person;
    logs = logs.map((log) => (log === stored ? shown : log));
    sending++;
    started++;
    tell();

    await lastSave.catch(() => {});
    // Everything was forgotten while that waited: another person may be signed in now, and nothing of this is theirs.
    if (mine !== session) {
      sent();
      return { ok: false, reason: REVIEW_NOT_SAVED };
    }
    const changed = await account.change(asPerson, id, checked.change);
    if (mine === session && where === "account") {
      // Another person is signed in now. Nothing of the person before stays on screen while their logs are read.
      if (!changed.ok && changed.someoneElse) startAgain();
      // The account was read again meanwhile, or the log changed again: only the log this put on screen is put back.
      else if (!changed.ok) logs = logs.map((log) => (log === shown ? stored : log));
      else logs = logs.map((log) => (log.id === id ? changed.log : log));
    }
    if (changed.ok) tabs.announce();
    sent();
    return changed.ok ? { ok: true, log: changed.log } : { ok: false, reason: changed.reason };
  }

  /**
   * A change from the log window to a log the account already holds (#364):
   * 1. It is checked with the very rules the server uses. A broken rule gives its line, and nothing is sent.
   * 2. It is sent to PATCH /me/logs/:id once every write before it has been answered, and in a way that is
   *    finished even if the page is left. That route has the review checked again when its words changed (#44).
   * 3. Saved: the row the server gave replaces the log. Until then the log reads as it did, so there is nothing
   *    to take back when the account refuses or does not answer: the reason goes to the window, which keeps the form.
   */
  async function editInAccount(id: string, change: LogChangeToSend): Promise<ReviewOutcome> {
    const stored = logs.find((log) => log.id === id);
    if (!stored) return { ok: false, reason: CHANGES_NOT_SAVED };
    const checked = checkedEdit(stored, change);
    if (!checked.ok) return checked;

    const mine = session;
    const asPerson = person;
    sending++;
    started++;
    tell();

    await lastSave.catch(() => {});
    // Everything was forgotten while that waited: another person may be signed in now, and nothing of this is theirs.
    if (mine !== session) {
      sent();
      return { ok: false, reason: CHANGES_NOT_SAVED };
    }
    const changed = await account.change(asPerson, id, change);
    if (mine === session && where === "account") {
      // Another person is signed in now. Nothing of the person before stays on screen while their logs are read.
      if (!changed.ok && changed.someoneElse) startAgain();
      else if (changed.ok) logs = logs.map((log) => (log.id === id ? changed.log : log));
    }
    if (changed.ok) tabs.announce();
    sent();
    return changed.ok ? { ok: true, log: changed.log } : { ok: false, reason: changed.reason };
  }

  /**
   * Removes one log from the account, with DELETE /me/logs/:id, sent as a change is: after every write before
   * it, and finished even if the page is left. The log leaves the screen only once the account says it is gone,
   * so nothing has to be put back when it does not.
   */
  async function removeFromAccount(id: string): Promise<RemoveOutcome> {
    if (!logs.some((log) => log.id === id)) return { ok: true };

    const mine = session;
    const asPerson = person;
    sending++;
    started++;
    tell();

    await lastSave.catch(() => {});
    if (mine !== session) {
      sent();
      return { ok: false, reason: LOG_NOT_DELETED };
    }
    const removed = await account.remove(asPerson, id);
    if (mine === session && where === "account") {
      if (!removed.ok && removed.someoneElse) startAgain();
      else if (removed.ok) logs = asList(logs.filter((log) => log.id !== id));
    }
    if (removed.ok) tabs.announce();
    sent();
    return removed.ok ? { ok: true } : { ok: false, reason: removed.reason };
  }

  /** The next person to sign in on this page starts from nothing. */
  function forget(): void {
    asked++;
    generation++;
    session++;
    where = null;
    failed = false;
    choosing = null;
    logs = NO_LOGS;
    person = "";
    progress = null;
    readLater = false;
    signedInAs = undefined;
  }

  return {
    read: () => (where === "browser" && browser ? browser.read() : logs),
    isReady: () => (where === "browser" && browser ? browser.isReady() : where === "account"),
    ready,
    write,
    subscribe(onChange) {
      listeners.add(onChange);
      if (listeners.size === 1) {
        if (hasSignIn) stopTabs = tabs.watch(() => void catchUp());
        if (reader) stopReader = reader.watch((id) => void personIs(id));
        if (where === "browser" && browser) stopBrowser = browser.subscribe(tell);
      }
      // A failure is shown by status(), so nothing is thrown here.
      void ready().catch(() => {});
      return () => {
        listeners.delete(onChange);
        if (listeners.size > 0) return;
        stopTabs();
        stopBrowser();
        stopReader();
        stopTabs = stopBrowser = stopReader = () => {};
        if (hasSignIn) forget();
      };
    },
    kept: () => (where === "browser" && browser ? browser.kept() : lastSave.then((outcome) => outcome.kept)),
    outcome: () => (where === "browser" && browser ? browser.outcome() : lastSave),
    async add(typed) {
      await ready().catch(() => {});
      if (failed) {
        // Saving is a reason to ask once more.
        retry();
        await ready().catch(() => {});
      }
      if (where === "browser" && browser) return browser.add(typed);
      if (where === "account") return addToAccount(typed);
      return { ok: false, reason: NOT_LOADED };
    },
    async writeReview(id, review) {
      await ready().catch(() => {});
      if (where === "browser" && browser) return browser.writeReview(id, review);
      if (where === "account") return writeInAccount(id, review);
      return { ok: false, reason: NOT_LOADED };
    },
    async edit(id, change) {
      await ready().catch(() => {});
      if (where === "browser" && browser) return browser.edit(id, change);
      if (where === "account") return editInAccount(id, change);
      return { ok: false, reason: NOT_LOADED };
    },
    async remove(id) {
      await ready().catch(() => {});
      if (where === "browser" && browser) return browser.remove(id);
      if (where === "account") return removeFromAccount(id);
      return { ok: false, reason: NOT_LOADED };
    },
    status: () => (failed ? "failed" : where === "account" || (where === "browser" && browser?.isReady()) ? "ready" : "loading"),
    retry,
    keptIn: () => where,
    isSaving: () => where === "account" && sending > 0,
    progress: () => (where === "account" ? progress : null),
    person: () => (where === "account" ? person : null),
    stillTheirs,
  };
}

/** The store every screen uses. */
export const logStore: LogStore = createMyLogs();
