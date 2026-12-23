import { createBrowserStore, type Store } from "@/lib/browser-store";
import { signedInReader, type Reader } from "@/lib/logs/reader";
import { supabaseConfigured } from "@/lib/supabase/env";
import { cannotKeepFilms, listsKeeper, type ListsKeeper } from "./account";
import { listChangesBetween, nothingChanged, withoutUnkeepableFilms } from "./changes";
import { parseLists, type FilmList } from "./model";

/**
 * Where a person's own lists are kept: all of them together.
 *
 * THIS IS THE SEAM for lists. Every screen that shows or changes the person's own lists goes through the store at
 * the end of this file, and nothing else knows where they are. The server says where that is (see createMyLists):
 * in the person's account, or in this browser on a copy of the site with no database.
 */
export type ListsStore = Store<FilmList[]>;

/** The key carries a version. If the kept shape ever changes in a way old data cannot be read as, raise it. */
export const LISTS_KEY = "lists:v1";

/** The lists before anything is known: on the server, and for a person who has made none. */
export const NO_LISTS: FilmList[] = [];

/** A store that keeps the lists in this browser. Everything read back is checked (see parseLists). */
export function createListsStore(): ListsStore {
  return createBrowserStore(LISTS_KEY, parseLists, NO_LISTS);
}

export type ListsStatus = "loading" | "failed" | "ready";
export type ListsKeptIn = "account" | "browser";

/**
 * The lists wherever they are kept. It is a ListsStore, with one difference: lists kept in an account are not
 * there the moment the page starts, a read of them can fail, and a write can be refused.
 */
export type MyListsStore = ListsStore & {
  /** "failed" is when the server could not say what lists the person has. That is never shown as no lists. */
  status: () => ListsStatus;
  /** Asks again after "failed". */
  retry: () => void;
  /** Resolves once the lists have been read, and rejects when they could not be. Asking starts the reading. */
  ready: () => Promise<void>;
  /** Where the lists are kept. Null until that is known. */
  keptIn: () => ListsKeptIn | null;
  /**
   * Resolves once the last write has its answer: true when it is really in the account or was handed to the
   * browser, false when the server refused it or did not answer. After a false, the lists shown are what the
   * account really holds.
   */
  kept: () => Promise<boolean>;
  /** Why the last write was taken back, in words for the person. Null when it was not, and again after the next write. */
  notSaved: () => string | null;
  /** Says why something was not written, when a screen knows before it writes. */
  refuse: (reason: string) => void;
};

/** True for the store the screens use, which may keep the lists in an account. A plain ListsStore keeps them where it was told to. */
function isMyLists(store: ListsStore): store is MyListsStore {
  return "status" in store;
}

/** True once a store's lists have been read, so that they can be built on and written. */
export function listsAreRead(store: ListsStore): boolean {
  return !isMyLists(store) || store.status() === "ready";
}

/** Resolves once a store's lists have been read: true when they were, false when the account could not be read. Asks again when it failed before. */
export async function readLists(store: ListsStore): Promise<boolean> {
  if (!isMyLists(store)) return true;
  if (store.status() === "failed") store.retry();
  return store.ready().then(
    () => true,
    () => false,
  );
}

/** Where a store keeps the lists. A plain ListsStore is this browser's. Null until that is known. */
export function listsKeptIn(store: ListsStore): ListsKeptIn | null {
  return isMyLists(store) ? store.keptIn() : "browser";
}

/** The other tabs of this site, which tell each other when one of them saved a list to the account. */
export type OtherTabs = {
  /** Calls `onSaved` when another tab saved. Returns a function that stops the calls. */
  watch: (onSaved: () => void) => () => void;
  /** Tells the other tabs that this one saved. */
  announce: () => void;
};

/** The same as `otherTabs` in lib/logs/store.ts, on a name of its own. */
function otherTabs(): OtherTabs {
  // Made on first use, so nothing here runs on the server.
  let channel: BroadcastChannel | null = null;
  const tabs = () => (channel ??= new BroadcastChannel("my-lists"));

  return {
    watch(onSaved) {
      try {
        const listening = tabs();
        listening.addEventListener("message", onSaved);
        return () => listening.removeEventListener("message", onSaved);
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

/** The lists of one person's account, for as long as the screens show them. */
type Shown = {
  /** Who the server took the reader to be. Every write sends it back, so a tab never writes into another person's account. */
  person: string;
  /** The lists as the account holds them, as far as this tab knows. */
  confirmed: FilmList[];
  /** The lists on screen: `confirmed`, and every change that is still on its way. */
  lists: FilmList[];
  /** The sending that is going on, or null. It resolves true when everything shown is in the account. */
  sending: Promise<boolean> | null;
  /** How many writes there have been. A read that began before one of them may not have it. */
  writes: number;
  /** True when another tab saved while this one was sending. The account is read again once this one is done. */
  readLater: boolean;
};

const nobody = (): Shown => ({ person: "", confirmed: NO_LISTS, lists: NO_LISTS, sending: null, writes: 0, readLater: false });

/**
 * The person's own lists, wherever they are kept. The server says where: in the account, or in this browser on a
 * copy of the site with no database. On a laptop with no sign-in keys there is nobody to ask, and the browser keeps them.
 *
 * WHERE THE ACCOUNT KEEPS THEM, THIS STORE NEVER READS OR WRITES WHAT THE BROWSER STORED BEFORE. A browser's lists
 * are one set for whoever used it, so they may be another person's. That is why the browser's store is only made,
 * by `inBrowser`, once it is known that the browser keeps the lists.
 *
 * In the account:
 * - A change shows at once and is sent after, one request after another. When the server takes it, the saved
 *   rows replace the ones shown. When it does not, the account is read again and that is what shows, with the
 *   reason, so the screen never claims a list that is not saved.
 * - When the server cannot say what lists the person has, the status is "failed" and none is shown. That is never
 *   read as no lists, or "No lists yet" would show for a person who has twenty.
 * - It is all forgotten when the last screen stops listening, so the next person to sign in never sees it. What
 *   was still on its way is sent all the same, for the person it was written for.
 */
export function createMyLists(
  hasSignIn: boolean = supabaseConfigured,
  account: ListsKeeper = listsKeeper(),
  inBrowser: () => ListsStore = createListsStore,
  tabs: OtherTabs = otherTabs(),
  reader: Reader | null = hasSignIn ? signedInReader() : null,
): MyListsStore {
  const listeners = new Set<() => void>();
  // A laptop with no sign-in keys has no accounts, so there is nobody to ask about.
  let browser: ListsStore | null = hasSignIn ? null : inBrowser();
  let where: ListsKeptIn | null = hasSignIn ? null : "browser";
  let failed = false;
  let choosing: Promise<void> | null = null;
  // Goes up with each question, so an answer that comes back after a newer one is ignored.
  let asked = 0;
  let stopBrowser = () => {};
  let stopTabs = () => {};
  let stopReader = () => {};
  /** Who this browser's sign-in last said is signed in. Undefined until it has said. */
  let signedInAs: string | null | undefined;

  // The rest is only for lists kept in the account.
  let shown = nobody();
  let notSaved: string | null = null;
  /** Every sending there has been, one after another, also for a person the screens have since forgotten. */
  let everySending: Promise<unknown> = Promise.resolve();
  let lastKept: Promise<boolean> = Promise.resolve(true);

  const tell = () => {
    for (const listener of listeners) listener();
  };

  const asLists = (lists: FilmList[]) => (lists.length === 0 ? NO_LISTS : lists);

  /** The browser keeps the lists: everything goes through the browser's own store from here on. */
  function keepInBrowser(): void {
    browser ??= inBrowser();
    where = "browser";
    stopBrowser();
    stopBrowser = listeners.size > 0 ? browser.subscribe(tell) : () => {};
    tell();
  }

  /** Finds out where the lists are kept, and reads them. */
  async function choose(): Promise<void> {
    if (!hasSignIn) return;

    const question = ++asked;
    // What an earlier screen wrote is sent first, so a list deleted a moment ago is not read back.
    await everySending;
    if (question !== asked) return;
    const answer = await account.load();
    if (question !== asked) return;

    if (answer === "failed") {
      failed = true;
      return tell();
    }
    if (answer.keptIn === "browser") return keepInBrowser();
    where = "account";
    shown.person = answer.person;
    shown.confirmed = shown.lists = asLists(answer.lists);
    tell();
  }

  function ready(): Promise<void> {
    choosing ??= choose();
    return choosing.then(() => {
      if (where === null) throw new Error("The lists could not be read.");
    });
  }

  function retry(): void {
    if (!failed) return;
    failed = false;
    notSaved = null;
    choosing = choose();
    tell();
  }

  /** Another tab saved to the account. What it saved is read, unless this tab is in the middle of sending. */
  async function catchUp(): Promise<void> {
    const mine = shown;
    if (where !== "account") return;
    if (mine.sending) {
      mine.readLater = true;
      return;
    }
    const question = ++asked;
    const since = mine.writes;
    const answer = await account.load();
    if (question !== asked || mine !== shown || where !== "account") return;
    if (mine.sending) {
      mine.readLater = true;
      return;
    }
    // A change was sent while this was being read, and what was read may not have it. So it is read once more.
    if (mine.writes !== since) return catchUp();
    // When the reading fails, what this tab already has stays.
    if (answer === "failed" || answer.keptIn !== "account") return;
    mine.person = answer.person;
    mine.confirmed = mine.lists = asLists(answer.lists);
    tell();
  }

  /** A write was not saved, or not all of it. The account is read again, so only what it really holds is shown. */
  async function showWhatWasSaved(mine: Shown): Promise<void> {
    const question = ++asked;
    const answer = await account.load();
    if (question !== asked || mine !== shown) return;
    if (answer !== "failed" && answer.keptIn === "account") {
      mine.person = answer.person;
      mine.confirmed = mine.lists = asLists(answer.lists);
    } else {
      where = null;
      failed = true;
      mine.confirmed = mine.lists = NO_LISTS;
    }
    tell();
  }

  /** The next person to sign in on this page starts from nothing. */
  function forget(): void {
    asked++;
    where = null;
    failed = false;
    choosing = null;
    // What `shown` still had to send goes on being sent, by the sending that holds it. Nothing of it is drawn again.
    shown = nobody();
    notSaved = null;
    signedInAs = undefined;
  }

  /**
   * The lists on screen are not, or may not be, the lists of whoever is signed in now. They are taken off the
   * screen at once, before anything is asked, and then the server is asked whose lists to show.
   */
  function startAgain(): void {
    forget();
    choosing = choose();
    tell();
  }

  /**
   * This browser's sign-in says `id` is signed in now, or nobody. The lists start again when it names someone
   * other than it named last. The first time it speaks, they start again only when lists of an account are on
   * screen and it names someone else. See personIs in lib/logs/store.ts, which this follows.
   */
  function personIs(id: string | null): void {
    const before = signedInAs;
    signedInAs = id;
    // The browser's own lists are one set for whoever uses the browser, so there is nothing to change.
    if (where === "browser") return;
    if (before === undefined ? where !== "account" || id === shown.person : id === before) return;
    startAgain();
    signedInAs = id;
  }

  /** Sends what turns `confirmed` into what is shown, again and again until the two are the same. */
  async function send(mine: Shown): Promise<boolean> {
    for (;;) {
      const target = mine.lists;
      const changes = listChangesBetween(mine.confirmed, target);
      if (nothingChanged(changes)) return true;

      const sent = await account.send(mine.person, changes);
      // Even a write that was not all saved may have saved some of it.
      if (sent.ok || sent.sentSome) tabs.announce();

      if (sent.ok) {
        // The rows as the server saved them replace the ones shown meanwhile. A list changed again since then is
        // left alone: that change is sent on the next turn.
        const asSaved = (list: FilmList) => sent.saved.get(list.id.toLowerCase()) ?? list;
        const wereSent = new Set(target);
        mine.confirmed = asLists(target.map(asSaved));
        mine.lists = asLists(mine.lists.map((list) => (wereSent.has(list) ? asSaved(list) : list)));
        if (mine === shown) tell();
        continue;
      }

      // Nothing more of this is sent. What was not saved is given up, and the account is read to see what was.
      mine.lists = mine.confirmed;
      if (mine !== shown) {
        // The screen that wrote this is gone. The next one reads the account, and is told why it is not as it was left.
        if (!sent.someoneElse) notSaved = sent.reason;
        tell();
        return false;
      }
      if (sent.someoneElse) {
        // Another person is signed in now. Their lists are read, and nothing of the person before stays on screen meanwhile.
        startAgain();
        return false;
      }
      notSaved = sent.reason;
      tell();
      await showWhatWasSaved(mine);
      return false;
    }
  }

  /** Starts the sending for `mine`, unless it is going on already: it then picks up what was written since. */
  function startSending(mine: Shown): void {
    if (mine.sending) return;
    // One sending after another, so an older one can never land on top of a newer one.
    const sending = everySending.then(() => send(mine));
    mine.sending = sending;
    everySending = sending;
    lastKept = sending;
    void sending.then(() => {
      mine.sending = null;
      // Written in the moment between the last look and now.
      if (!nothingChanged(listChangesBetween(mine.confirmed, mine.lists))) return startSending(mine);
      if (mine === shown) tell();
      if (mine === shown && mine.readLater) {
        mine.readLater = false;
        void catchUp();
      }
    });
  }

  function write(next: FilmList[]): void {
    if (where === "browser") return browser?.write(next);
    // Nothing may be written before the lists have been read.
    if (where !== "account") return;
    const { lists, leftOut } = withoutUnkeepableFilms(next);
    notSaved = leftOut > 0 ? cannotKeepFilms(leftOut) : null;
    shown.lists = asLists(lists);
    shown.writes++;
    tell();
    startSending(shown);
  }

  return {
    read: () => (where === "browser" && browser ? browser.read() : shown.lists),
    write,
    subscribe(onChange) {
      listeners.add(onChange);
      if (listeners.size === 1) {
        if (hasSignIn) stopTabs = tabs.watch(() => void catchUp());
        if (reader) stopReader = reader.watch(personIs);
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
    status: () => (failed ? "failed" : where === null ? "loading" : "ready"),
    retry,
    ready,
    keptIn: () => where,
    kept: () => (where === "account" ? lastKept : Promise.resolve(where === "browser")),
    notSaved: () => notSaved,
    refuse(reason) {
      notSaved = reason;
      tell();
    },
  };
}

/** The store every screen uses. */
export const listsStore: MyListsStore = createMyLists();
