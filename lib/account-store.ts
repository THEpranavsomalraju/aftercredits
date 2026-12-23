import type { Store } from "@/lib/browser-store";
import type { Reader } from "@/lib/logs/reader";
import type { OtherTabs } from "@/lib/other-tabs";

/**
 * Something kept for one person, in their account or in this browser. The server says which.
 *
 * THIS IS THE SEAM for everything a person keeps besides their logs. It is the Store of lib/browser-store.ts with
 * what an account adds: the value is not there the moment the page starts, a read can fail, and a write is only
 * kept once the server has said so. The logs have a store of their own (lib/logs/store.ts), built the same way.
 */
export type AccountStore<Value> = Store<Value> & {
  /** True once the value has been read. Until then nothing may be written. */
  isReady: () => boolean;
  /** Resolves once the value has been read, and rejects when it could not be. Asking starts the reading. */
  ready: () => Promise<void>;
  /** "failed" is when the server could not say what the person has. That is never shown as nothing kept. */
  status: () => "loading" | "failed" | "ready";
  /** Asks again after "failed". */
  retry: () => void;
  /** Where the value is kept. Null until that is known. */
  keptIn: () => "account" | "browser" | null;
  /** Resolves once the last write has an answer: true when it is really kept. After a false, the value is what the account really holds. */
  kept: () => Promise<boolean>;
  /** The same, with the reason for the person when it was not kept. */
  outcome: () => Promise<WriteOutcome>;
};

export type WriteOutcome = { kept: true } | { kept: false; reason: string };

/** What the server says about where a value is kept. "failed" is when it could not say. */
export type AccountValue<Value> =
  /** `person` is who the server took the reader to be. Every write sends it back. */
  { keptIn: "account"; person: string; value: Value } | { keptIn: "browser" } | "failed";

/**
 * What came of sending a change. `value` is what the account holds now, with the rows as the server saved them.
 * `someoneElse` is true when the server said another person is signed in now.
 */
export type Sent<Value> = { ok: true; value: Value } | { ok: false; reason: string; someoneElse?: boolean };

/** The account's side of one kind of thing. It is passed in, so the store's rules can be tested without a server. */
export type Account<Value> = {
  /** Asks where the value is kept and, when that is the account, reads it. Never throws. */
  load: () => Promise<AccountValue<Value>>;
  /** Sends what turns `before`, which the account holds, into `after`. Never throws. */
  send: (person: string, before: Value, after: Value) => Promise<Sent<Value>>;
};

type Parts<Value> = {
  /** False on a copy of the site with no sign-in keys. There is nobody to ask about, and the browser keeps the value. */
  hasSignIn: boolean;
  account: Account<Value>;
  /** Makes the store that keeps the value in this browser. Called only once the browser is known to keep it. */
  browser: () => Store<Value>;
  /** The value before anything is known. */
  empty: Value;
  tabs: OtherTabs;
  /** Who this browser's sign-in says is signed in. Null on a copy with no sign-in keys. */
  reader: Reader | null;
};

const KEPT: WriteOutcome = { kept: true };

/** A write that was never sent, because what it was made on turned out not to be saved, or not to be this person's. */
export const NOT_SAVED = "That didn’t save. Try again.";

/**
 * A store that keeps a value wherever the server says it is kept.
 *
 * WHERE THE ACCOUNT KEEPS IT, NOTHING THE BROWSER STORED BEFORE IS OPENED. A browser's copy is one for whoever
 * used the browser, so it may be another person's. That is why `browser` is only called once the server has said
 * the browser keeps the value.
 *
 * In the account:
 * - A write shows at once and is sent after, one request after another. When the server takes it, the rows it
 *   saved replace the ones shown. When it does not, the account is read again and that is what shows, so the screen
 *   never claims something that is not saved.
 * - When the server cannot say what the person has, the status is "failed" and nothing is shown.
 * - It is all forgotten when the last screen stops listening, so the next person to sign in never sees it.
 */
export function createAccountOrBrowserStore<Value>({ hasSignIn, account, browser, empty, tabs, reader }: Parts<Value>): AccountStore<Value> {
  const listeners = new Set<() => void>();
  let where: "account" | "browser" | null = null;
  let failed = false;
  let choosing: Promise<void> | null = null;
  // Goes up with each question, so an answer that comes back after a newer one is ignored.
  let asked = 0;

  let inBrowser: Store<Value> | null = null;
  let stopBrowser = () => {};
  let stopTabs = () => {};
  let stopReader = () => {};
  /** Who this browser's sign-in last said is signed in. Undefined until it has said. */
  let signedInAs: string | null | undefined;

  // The rest is only for a value kept in the account.
  /** What is on screen. */
  let shown = empty;
  /** What the account is known to hold. A write sends the difference from this. */
  let confirmed = empty;
  /** Who the server took the reader to be. */
  let person = "";
  let lastWrite: Promise<WriteOutcome> = Promise.resolve(KEPT);
  /** How many writes are on their way to the account. */
  let sending = 0;
  // Goes up when the account is read again after a write failed, and when everything is forgotten. A write that
  // was waiting its turn is then dropped: it was made on top of a value that turned out not to be saved.
  let generation = 0;
  /** True when another tab saved while this one was sending. The account is read again once this one is done. */
  let readLater = false;

  const tell = () => {
    for (const listener of listeners) listener();
  };

  /** The browser keeps the value: everything goes through the browser's own store from here on. */
  function keepInBrowser(): void {
    inBrowser ??= browser();
    where = "browser";
    stopBrowser();
    stopBrowser = listeners.size > 0 ? inBrowser.subscribe(tell) : () => {};
    tell();
  }

  /** Finds out where the value is kept, and reads it. */
  async function choose(): Promise<void> {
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
    shown = confirmed = answer.value;
    tell();
  }

  function ready(): Promise<void> {
    if (where === "browser") return Promise.resolve();
    choosing ??= choose();
    return choosing.then(() => {
      if (where === null) throw new Error("It could not be read.");
    });
  }

  function retry(): void {
    if (!failed) return;
    failed = false;
    choosing = choose();
    tell();
  }

  /** The next person to sign in on this page starts from nothing. */
  function forget(): void {
    asked++;
    generation++;
    where = null;
    failed = false;
    choosing = null;
    shown = confirmed = empty;
    person = "";
    readLater = false;
    signedInAs = undefined;
  }

  /** What is on screen is not, or may not be, the value of whoever is signed in now. It goes at once, and the server is asked. */
  function startAgain(): void {
    forget();
    choosing = choose();
    tell();
  }

  /** This browser's sign-in says `id` is signed in now, or nobody. The same rule as personIs in lib/logs/store.ts. */
  function personIs(id: string | null): void {
    const before = signedInAs;
    signedInAs = id;
    // The browser's own copy is one for whoever uses the browser, so there is nothing to change.
    if (where === "browser") return;
    if (before === undefined ? where !== "account" || id === person : id === before) return;
    startAgain();
    signedInAs = id;
  }

  /** Another tab saved to the account. What it saved is read, unless this tab is in the middle of saving. */
  async function catchUp(): Promise<void> {
    if (where !== "account") return;
    if (sending > 0) {
      readLater = true;
      return;
    }
    const question = ++asked;
    const answer = await account.load();
    if (question !== asked || where !== "account") return;
    if (sending > 0) {
      readLater = true;
      return;
    }
    // When the reading fails, what this tab already has stays.
    if (answer === "failed" || answer.keptIn !== "account") return;
    person = answer.person;
    shown = confirmed = answer.value;
    tell();
  }

  /** A write was not saved. The account is read again, so only what it really holds is shown. */
  async function showWhatIsSaved(): Promise<void> {
    generation++;
    const question = ++asked;
    const answer = await account.load();
    if (question !== asked) return;
    // A write made while this was being read was made on top of a value that is about to go, so it is dropped too.
    generation++;
    if (answer !== "failed" && answer.keptIn === "account") {
      person = answer.person;
      shown = confirmed = answer.value;
    } else {
      where = null;
      failed = true;
      shown = confirmed = empty;
    }
  }

  /** Sends what turns the account's value into `next`, and says whether the account now holds it. */
  async function send(next: Value, mine: number): Promise<WriteOutcome> {
    if (mine !== generation || where !== "account") return { kept: false, reason: NOT_SAVED };
    const answer = await account.send(person, confirmed, next);
    if (mine !== generation) return { kept: false, reason: NOT_SAVED };

    if (answer.ok) {
      confirmed = answer.value;
      // A value written again since then is left alone: that change is on its way in a later write.
      if (shown === next) shown = confirmed;
      tabs.announce();
      return KEPT;
    }
    if (answer.someoneElse) {
      // Another person is signed in now. Theirs is read, and nothing of the person before stays on screen meanwhile.
      startAgain();
      return { kept: false, reason: answer.reason };
    }
    await showWhatIsSaved();
    // Even a write that was not all saved may have saved some of it.
    tabs.announce();
    return { kept: false, reason: answer.reason };
  }

  function write(next: Value): void {
    if (where === "browser") return inBrowser?.write(next);
    // Nothing may be written before the value has been read.
    if (where !== "account") {
      lastWrite = Promise.resolve({ kept: false, reason: NOT_SAVED });
      return;
    }
    const mine = generation;
    shown = next;
    sending++;
    tell();
    // One write after another, so an older one can never land on top of a newer one.
    lastWrite = lastWrite
      .then(() => send(next, mine))
      .finally(() => {
        sending--;
        tell();
        if (sending === 0 && readLater) {
          readLater = false;
          void catchUp();
        }
      });
  }

  // With no sign-in keys the browser keeps the value from the start, exactly as it did before accounts.
  if (!hasSignIn) keepInBrowser();

  return {
    read: () => (where === "browser" && inBrowser ? inBrowser.read() : shown),
    write,
    subscribe(onChange) {
      listeners.add(onChange);
      if (listeners.size === 1) {
        if (hasSignIn) stopTabs = tabs.watch(() => void catchUp());
        if (reader) stopReader = reader.watch(personIs);
        if (where === "browser" && inBrowser) stopBrowser = inBrowser.subscribe(tell);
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
    isReady: () => where !== null,
    ready,
    status: () => (failed ? "failed" : where === null ? "loading" : "ready"),
    retry,
    keptIn: () => where,
    kept: () => (where === "browser" ? Promise.resolve(true) : lastWrite.then((outcome) => outcome.kept)),
    outcome: () => (where === "browser" ? Promise.resolve(KEPT) : lastWrite),
  };
}
