import { LEFT_HERE_COUNT_WAIT_MS, LOG_BATCH_MAX } from "@/lib/config";
import { supabaseConfigured } from "@/lib/supabase/env";
import { accountKeeper, type AccountKeeper } from "./account";
import { browserAnswers, browserLeftHere, type LeftHere, type LeftHereAnswers } from "./left-here";
import type { MyLog } from "./mine";
import { logsToMove } from "./move";
import { signedInReader, type Reader } from "./reader";
import { logStore, type LogStore } from "./store";

// The card that offers to move the logs a browser kept into the person's account, as the steps it goes through.
// The card itself is components/logs-left-here.tsx, and it only draws what this says.
//
// WHAT IS READ, COPIED AND DELETED, AND WHEN. A browser's log may be another person's, so:
// - Before the person answers, only `count` in lib/logs/left-here.ts is called: how many logs, and the newest watch day.
// - "They're not mine" reads nothing more, sends nothing and deletes nothing. The answer is remembered for that
//   person, and another person on this browser is still asked.
// - "Add them to my account" is the first time the logs are read. They are sent through the log store, like an import.
// - Only when all that can be saved is saved is the second question asked. "Delete the copy" asks the account once
//   more what it holds, and deletes from the browser exactly the logs it holds. What it does not hold is never deleted.
// - All of it is forgotten the moment someone else is signed in, and they are asked their own question.

export type MoveStep =
  /** Not known yet whether there is anything to ask. */
  | { step: "wait" }
  /** Nothing to ask: the browser keeps the log, it holds nothing from before, or this person has answered. */
  | { step: "none" }
  /** The first question. */
  | { step: "ask"; count: number; newest?: string }
  /** Being added to the account. `done` of `of` are saved. `of` is null until the logs have been read. */
  | { step: "moving"; count: number; done: number; of: number | null }
  /** It stopped before everything that can be saved was. Nothing in the browser was touched. `added` is null when the account could not say. */
  | { step: "stopped"; count: number; added: number | null; left: number }
  /** The browser could not be read. */
  | { step: "unread"; count: number }
  /** Everything that can be saved is saved, and the second question is asked. */
  | { step: "moved"; added: number; alreadyThere: number; cannot: number; deleting: boolean; failed: boolean }
  /** None of them is in the account and none can be added. Nothing is asked. */
  | { step: "none-moved"; cannot: number }
  /** The copy is deleted. `left` could not be added and are still in the browser. */
  | { step: "deleted"; left: number };

export type Mover = {
  read: () => MoveStep;
  subscribe: (onChange: () => void) => () => void;
  /** "Add them to my account", and "Try again" after it stopped. */
  add: () => Promise<void>;
  /** "They're not mine". */
  notMine: () => void;
  /** "Delete the copy". */
  remove: () => Promise<void>;
  /** The copy stays in the browser, and this person is not asked again. */
  leave: () => void;
};

/** Not known yet. Also what the server draws. */
export const NOT_KNOWN_YET: MoveStep = { step: "wait" };
const WAIT = NOT_KNOWN_YET;
const NONE: MoveStep = { step: "none" };

export function createMover(
  store: LogStore = logStore,
  leftHere: LeftHere = browserLeftHere(),
  answers: LeftHereAnswers = browserAnswers(),
  account: Pick<AccountKeeper, "load"> = accountKeeper(),
  reader: Reader | null = supabaseConfigured ? signedInReader() : null,
  newId: () => string = () => crypto.randomUUID(),
): Mover {
  const listeners = new Set<() => void>();
  let state: MoveStep = WAIT;
  /** Whose account the store's logs are from. Null where the browser keeps the log, and until that is known. */
  let person: string | null = null;
  // Goes up when the person changes, so nothing found out for one person is ever shown to, or done for, the next.
  let run = 0;
  let stopStore = () => {};
  /** A count started before the server answered, so the card can arrive together with the person's logs. */
  let early: { person: string; found: ReturnType<LeftHere["count"]>; value?: Awaited<ReturnType<LeftHere["count"]>> } | null = null;

  function show(next: MoveStep): void {
    state = next;
    for (const listener of listeners) listener();
  }

  function ask(found: { count: number; newest?: string }): void {
    show(found.count > 0 ? { step: "ask", count: found.count, ...(found.newest !== undefined && { newest: found.newest }) } : NONE);
  }

  /** Counts for `who`, unless they have answered. A person who has answered has nothing of the browser's read at all. */
  function countFor(who: string) {
    if (early?.person === who) return early;
    early = { person: who, found: leftHere.count() };
    const mine = early;
    void mine.found.then((value) => (mine.value = value));
    return mine;
  }

  /** The store may have learned who is signed in, or that it is someone else now. */
  function look(): void {
    const where = store.keptIn();
    const now = where === "account" ? store.person() : null;
    // Where the browser keeps the log, every screen draws it already. There is nothing to move.
    if (where === "browser") {
      person = null;
      if (state !== NONE) show(NONE);
      return;
    }
    if (now === person) return;
    // The account could not be read just now. That names nobody else, so whoever was asked is still the one asked,
    // and the card can say that it stopped. Starting again for another person shows as "loading", not as this.
    if (now === null && store.status() === "failed") return;
    person = now;
    const mine = ++run;
    if (now === null) return show(WAIT);
    if (answers.of(now) !== null) return show(NONE);
    const counting = countFor(now);
    // Already counted: the card is drawn in the same pass as the logs, so nothing on the page moves twice.
    if (counting.value !== undefined) return ask(counting.value);
    show(WAIT);
    // A browser that is slow to count does not hold up the line that waits for this. The card comes when it answers.
    setTimeout(() => mine === run && state === WAIT && show(NONE), LEFT_HERE_COUNT_WAIT_MS);
    void counting.found.then((found) => mine === run && (state === WAIT || state === NONE) && ask(found));
  }

  /** Before the server has said whose logs these are, this browser's own sign-in names the person, and counting starts. */
  async function lookEarly(): Promise<void> {
    if (reader === null) return;
    const who = await reader.now();
    if (who === null || who === "unknown" || person !== null || listeners.size === 0) return;
    if (answers.of(who) === null) countFor(who);
  }

  /** True while the logs on screen are still the account's of the person the work began for. */
  const stillFor = (mine: number, who: string) => mine === run && store.keptIn() === "account" && store.person() === who;

  async function add(): Promise<void> {
    if (person === null || (state.step !== "ask" && state.step !== "stopped" && state.step !== "unread")) return;
    // The account could not be read. It is asked again, and the question comes back with its answer.
    if (store.status() === "failed") return store.retry();
    const who = person;
    const mine = run;
    const count = state.count;
    show({ step: "moving", count, done: 0, of: null });
    /** The account stopped answering part of the way. Nothing was read or sent since, and the card says it stopped. */
    const lost = () => {
      if (mine === run) show({ step: "stopped", count, added: null, left: count });
    };

    // Whoever is signed in now must still be the person who was asked. Otherwise the store starts again, and so does this.
    if (!(await store.stillTheirs())) return;
    if (!stillFor(mine, who)) return lost();

    let fromBrowser: MyLog[];
    try {
      fromBrowser = await leftHere.read();
    } catch {
      if (mine === run) show({ step: "unread", count });
      return;
    }
    if (!stillFor(mine, who)) return lost();

    const plan = logsToMove(store.read(), fromBrowser, newId);
    const moving = new Set(plan.toMove.map((log) => log.id));
    const saved = () => store.read().filter((log) => moving.has(log.id)).length;
    show({ step: "moving", count, done: 0, of: plan.toMove.length });

    // A request's worth at a time, so the card can say how far it is. Sending again might help only when the
    // site or a film could not be reached: then it stops, and "Try again" sends what is still missing.
    let mayYetSave = false;
    for (let at = 0; at < plan.toMove.length && !mayYetSave; at += LOG_BATCH_MAX) {
      store.write([...store.read(), ...plan.toMove.slice(at, at + LOG_BATCH_MAX)]);
      const outcome = await store.outcome();
      if (mine !== run) return;
      if (!stillFor(mine, who)) return lost();
      if (!outcome.kept && outcome.tryAgain) mayYetSave = true;
      else show({ step: "moving", count, done: saved(), of: plan.toMove.length });
    }

    // What the account holds now decides, not what was sent. After a write that was not all saved, the store has
    // read the account again.
    const now = logsToMove(store.read(), fromBrowser, newId);
    const left = now.toMove.length;
    const added = plan.toMove.length - left;
    if (left > 0 && mayYetSave) return show({ step: "stopped", count, added, left });

    const cannot = now.cannotMove.length + left;
    if (now.alreadyThere.length === 0) {
      answers.remember(who, "moved");
      return show({ step: "none-moved", cannot });
    }
    show({ step: "moved", added, alreadyThere: plan.alreadyThere.length, cannot, deleting: false, failed: false });
  }

  async function remove(): Promise<void> {
    if (person === null || state.step !== "moved" || state.deleting) return;
    const who = person;
    const mine = run;
    const asked = state;
    show({ ...asked, deleting: true, failed: false });
    const failed = () => {
      if (mine === run) show({ ...asked, deleting: false, failed: true });
    };

    if (!(await store.stillTheirs())) return;
    if (!stillFor(mine, who)) return failed();
    try {
      // The account is asked what it holds, now. Only a log it holds is deleted from the browser.
      const held = await account.load();
      if (!stillFor(mine, who) || held === "failed" || held.keptIn !== "account" || held.person !== who) return failed();
      const now = logsToMove(held.logs, await leftHere.read(), newId);
      if (!stillFor(mine, who)) return failed();
      await leftHere.remove(new Set(now.alreadyThere.map((log) => log.id)));
      if (mine !== run) return;
      answers.remember(who, "moved");
      show({ step: "deleted", left: now.toMove.length + now.cannotMove.length });
    } catch {
      failed();
    }
  }

  return {
    read: () => state,
    subscribe(onChange) {
      listeners.add(onChange);
      if (listeners.size === 1) {
        stopStore = store.subscribe(look);
        look();
        void lookEarly();
      }
      return () => {
        listeners.delete(onChange);
        if (listeners.size > 0) return;
        stopStore();
        stopStore = () => {};
        // The next screen starts from nothing, as the log store does.
        run++;
        person = null;
        early = null;
        state = WAIT;
      };
    },
    add,
    notMine() {
      if (person === null || state.step !== "ask") return;
      answers.remember(person, "not-mine");
      show(NONE);
    },
    remove,
    leave() {
      if (person === null || state.step !== "moved" || state.deleting) return;
      answers.remember(person, "moved");
      show(NONE);
    },
  };
}

/** The one every screen uses. */
export const mover: Mover = createMover();
