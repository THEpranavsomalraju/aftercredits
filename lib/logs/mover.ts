import { LEFT_HERE_COUNT_WAIT_MS, LOG_BATCH_MAX } from "@/lib/config";
import { supabaseConfigured } from "@/lib/supabase/env";
import { accountKeeper, type AccountKeeper } from "./account";
import { browserAnswers, browserLeftHere, type LeftHere, type LeftHereAnswers } from "./left-here";
import type { MyLog } from "./mine";
import { logsToMove, saysTheSame, type LogsToMove } from "./move";
import { sendToAccount, type MoveSender, type NotMoved } from "./move-send";
import { signedInReader, type Reader } from "./reader";
import { logStore, otherTabs, type LogStore, type OtherTabs } from "./store";

// The card that offers to move the logs a browser kept into the person's account, as the steps it goes through.
// The card itself is components/logs-left-here.tsx, and it only draws what this says.
//
// WHAT IS READ, COPIED AND DELETED, AND WHEN. A browser's log may be another person's, so:
// - Before the person answers, only `count` in lib/logs/left-here.ts is called: how many logs, and the newest watch day.
// - "They're not mine" reads nothing more, sends nothing and deletes nothing. The answer is remembered for that
//   person, and another person on this browser is still asked.
// - "Add them to my account" is the first time the logs are read. They are sent to the batch route the log store
//   uses, by lib/logs/move-send.ts, which says what came of each log.
// - Only when all that can be saved now is saved is the second question asked. "Delete the copy" asks the account once
//   more what it holds, and deletes from the browser exactly the logs it holds: each one compared, by what it says,
//   with the account's log (saysTheSame in lib/logs/move.ts). A log the account does not hold, or holds saying
//   something else, is never deleted.
// - The person is not asked again once they have answered, unless the browser still holds a log that may be added
//   another day (the account was full, or the server refused the request). Then the card comes back on a later visit.
// - All of it is forgotten the moment someone else is signed in, and they are asked their own question.

/** How the browser's logs came out of a move. Every log is under exactly one heading. */
export type Tally = {
  /** Added to the account by this card, on this visit: not there when the account was read, and there, saying the same, after it was sent. */
  added: number;
  /** In the account, saying the same, before this card sent anything. */
  alreadyThere: number;
  /** Not added this time, for a reason that may pass: the account is full, or the server refused the request. */
  notNow: number;
  /** In another account already. */
  elsewhere: number;
  /** The account has a different log under the same id, or of the same film and day. */
  differ: number;
  /** Can never be added: no TMDB id, a film TMDB does not have, or a log that breaks a rule of the account's. */
  cannot: number;
};

export type MoveStep =
  /** Not known yet whether there is anything to ask. */
  | { step: "wait" }
  /** Nothing to ask: the browser keeps the log, it holds nothing from before, or this person has answered. */
  | { step: "none" }
  /** The first question. */
  | { step: "ask"; count: number; newest?: string }
  /** Being added to the account. `done` of `of` are saved. `of` is null until the logs have been read. */
  | { step: "moving"; count: number; done: number; of: number | null }
  /**
   * It stopped before everything that can be saved was. Nothing in the browser was touched. `added` is how many this
   * card has added so far, and null when the account could not say what it holds.
   */
  | { step: "stopped"; count: number; added: number | null; left: number }
  /** The browser could not be read. */
  | { step: "unread"; count: number }
  /** Everything that can be saved now is saved, and the second question is asked. `failed` is how a delete went wrong. */
  | ({ step: "moved"; deleting: boolean; failed: "all" | "part" | null } & Tally)
  /** None of them is in the account. Nothing is asked. "Don't ask again" is offered when none can be added another day. */
  | ({ step: "none-moved" } & Tally)
  /** The copy is deleted. `left` were not in the account and are still in the browser. */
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
  /** "Leave it": the copy stays in the browser. */
  leave: () => void;
  /** "Don't ask again", when none of the logs is in the account and none can be added. */
  stopAsking: () => void;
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
  send: MoveSender = sendToAccount,
  tabs: Pick<OtherTabs, "announce"> = otherTabs(),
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
  /** True while "Try again" has the store read the account again. That names nobody else, so nothing is forgotten. */
  let resuming = false;
  /**
   * What is known of each of the browser's logs, by its id in the browser, for this person on this visit.
   * "added" was saved by this card. "already" was in the account before it sent anything. "differ" was sent, and
   * the server answered with a log of that id that says something else: one the person had already, which it left
   * as it was. The others are why the server refused the log. It is forgotten with everything else when the person changes.
   */
  type Known = "added" | "already" | "differ" | NotMoved;
  const known = new Map<string, Known>();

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
    // The account could not be read just now, or is being read again for "Try again". That names nobody else, so
    // whoever was asked is still the one asked. Starting again for another person shows as "loading", not as this.
    if (now === null && (resuming || store.status() === "failed")) return;
    person = now;
    known.clear();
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

  const countKnown = (logs: MyLog[], what: Known) => logs.filter((log) => known.get(log.id) === what).length;

  /** Every one of the browser's logs under one heading, from what the account held and what the server said of each sent. */
  function tallyOf(plan: LogsToMove): Tally {
    const sent = plan.toMove.map(({ from }) => from);
    const inAccount = [...plan.alreadyThere, ...sent];
    return {
      added: countKnown(inAccount, "added"),
      alreadyThere: countKnown(inAccount, "already"),
      notNow: countKnown(sent, "not-now"),
      elsewhere: countKnown(sent, "elsewhere"),
      differ: plan.differ.length + countKnown(sent, "differ"),
      cannot: plan.noFilm.length + countKnown(sent, "never"),
    };
  }

  async function add(): Promise<void> {
    if (person === null || (state.step !== "ask" && state.step !== "stopped" && state.step !== "unread")) return;
    const who = person;
    const mine = run;
    const count = state.count;
    show({ step: "moving", count, done: 0, of: null });
    /** The account stopped answering. Nothing was read or sent since, and the card says it stopped. */
    const lost = () => {
      if (mine === run) show({ step: "stopped", count, added: null, left: count });
    };

    // The account could not be read. It is asked again first, and the move goes on from its answer.
    if (store.status() === "failed") {
      resuming = true;
      store.retry();
      await store.ready().catch(() => {});
      resuming = false;
      // Whatever the store says now is looked at: another person, and all of this is forgotten.
      look();
      if (mine !== run) return;
    }
    // Whoever is signed in now must still be the person who was asked. Otherwise the store starts again, and so does this.
    if (!(await store.stillTheirs())) return;
    if (!stillFor(mine, who)) return lost();

    // What the account holds, asked now: the page may have read it a while ago.
    const held = await account.load();
    if (mine !== run) return;
    if (held === "failed" || held.keptIn !== "account" || held.person !== who) return lost();

    let fromBrowser: MyLog[];
    try {
      fromBrowser = await leftHere.read();
    } catch {
      if (mine === run) show({ step: "unread", count });
      return;
    }
    if (mine !== run) return;
    // Another tab moved and deleted them since this card asked. There is nothing left to ask about.
    if (fromBrowser.length === 0) return show(NONE);

    const plan = logsToMove(held.logs, fromBrowser, who, new Date());
    // A log found in the account is "already there" unless this card put it there earlier on this visit.
    for (const log of plan.alreadyThere) {
      if (known.get(log.id) !== "added") known.set(log.id, "already");
    }
    // What is about to be sent is not known to be anywhere until the server says so.
    for (const { from } of plan.toMove) known.delete(from.id);

    const total = plan.toMove.length;
    let done = 0;
    show({ step: "moving", count, done, of: total });

    /** The screens behind the card read the account again, as they do when another tab saved. Once, when the run ends. */
    const tellTheScreens = () => {
      if (done > 0) tabs.announce();
    };
    // A request's worth at a time, so the card can say how far it is.
    for (let at = 0; at < total; at += LOG_BATCH_MAX) {
      const chunk = plan.toMove.slice(at, at + LOG_BATCH_MAX);
      const sent = await send(who, chunk.map((one) => one.as));
      if (mine !== run) return tellTheScreens();
      for (const { from, as } of chunk) {
        const row = sent.saved.get(as.id);
        const refused = sent.refused.get(as.id);
        // The account was read before this was sent and did not hold the id. A log that comes back saying what was
        // sent was added. One that says something else was the person's already (another browser sent it in
        // between) and was left as it was: this card did not write it, and the browser's copy is not in the account.
        if (row !== undefined) known.set(from.id, saysTheSame(row, as, new Date()) ? "added" : "differ");
        else if (refused !== undefined) known.set(from.id, refused);
      }
      done += chunk.filter(({ from }) => known.get(from.id) === "added").length;
      if (sent.someoneElse) {
        tellTheScreens();
        // The store finds out who is signed in now. When it is someone else, all of this is forgotten there.
        if (await store.stillTheirs()) lost();
        return;
      }
      // The site could not be reached or asked for a long pause, so the rest would be told the same. It stops, and
      // "Try again" sends what is still missing. A film that did not load holds up only its own log: the rest is
      // still sent, and what is left is reported once. None of that is called refused.
      if (sent.stopped) break;
      show({ step: "moving", count, done, of: total });
    }
    tellTheScreens();

    const tally = tallyOf(plan);
    const left = plan.toMove.filter(({ from }) => !known.has(from.id)).length;
    if (left > 0) return show({ step: "stopped", count, added: tally.added, left });
    if (tally.added + tally.alreadyThere === 0) return show({ step: "none-moved", ...tally });
    show({ step: "moved", ...tally, deleting: false, failed: null });
  }

  /** True when no log the browser still holds outside the account could be added another day. Only then is the person not asked again. */
  const nothingToComeBackFor = (notInAccount: MyLog[]) => notInAccount.every((log) => known.get(log.id) === "elsewhere" || known.get(log.id) === "never");

  async function remove(): Promise<void> {
    if (person === null || state.step !== "moved" || state.deleting) return;
    const who = person;
    const mine = run;
    const asked = state;
    show({ ...asked, deleting: true, failed: null });
    const failed = (how: "all" | "part" = "all") => {
      if (mine === run) show({ ...asked, deleting: false, failed: how });
    };

    if (!(await store.stillTheirs())) return;
    if (!stillFor(mine, who)) return failed();
    try {
      // The account is asked what it holds, now. Only a log it holds is deleted from the browser.
      const held = await account.load();
      if (!stillFor(mine, who) || held === "failed" || held.keptIn !== "account" || held.person !== who) return failed();
      const now = logsToMove(held.logs, await leftHere.read(), who, new Date());
      if (!stillFor(mine, who)) return failed();
      const removed = await leftHere.remove(new Set(now.alreadyThere.map((log) => log.id)));
      if (mine !== run) return;
      // A place that refused may still hold some. What is gone is gone, and the card does not say otherwise.
      if (removed.refused) return failed(removed.deleted > 0 ? "part" : "all");
      const staying = [...now.toMove.map(({ from }) => from), ...now.differ, ...now.noFilm];
      if (nothingToComeBackFor(now.toMove.map(({ from }) => from))) answers.remember(who, "moved");
      show({ step: "deleted", left: staying.length });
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
        resuming = false;
        known.clear();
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
      // Logs that may be added another day are a reason to ask again on a later visit.
      if (state.notNow === 0) answers.remember(person, "moved");
      show(NONE);
    },
    stopAsking() {
      if (person === null || state.step !== "none-moved" || state.notNow > 0) return;
      answers.remember(person, "moved");
      show(NONE);
    },
  };
}

/** The one every screen uses. */
export const mover: Mover = createMover();
