import { describe, expect, it, vi } from "vitest";
import { LEFT_HERE_COUNT_WAIT_MS, LOG_BATCH_MAX } from "@/lib/config";
import type { AccountKeeper, AccountLogs } from "./account";
import type { LeftHere, LeftHereAnswer, LeftHereAnswers, Removed } from "./left-here";
import type { MyLog } from "./mine";
import { accountIdOf } from "./move";
import type { Moved, NotMoved } from "./move-send";
import { createMover, type MoveStep, type Tally } from "./mover";
import type { Reader } from "./reader";
import { createMyLogs, type LogStore, type OtherTabs } from "./store";

// Every person, film and log here is made up. The server and the browser are fakes; the log store is the real one.
vi.mock("./actions", () => ({ checkLog: async () => ({ ok: false, message: "Not used here." }) }));

const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const MARA = "9a1b2c3d-1111-4222-8333-444455556666";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const film = (n: number) => ({ filmId: `tmdb-${n}`, tmdbId: n, title: `Film ${n}`, year: 2019 });
/** Log `n` is of film `n`, so no two are of one film. */
const log = (n: number, more: Partial<MyLog> = {}): MyLog => ({ id: id(n), film: film(n), watchedOn: "2026-03-01", rating: 4, text: "", loggedAt: "2025-06-01T10:00:00.000Z", ...more });
const logs = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => log(from + at));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const NONE_OF: Tally = { added: 0, alreadyThere: 0, notNow: 0, elsewhere: 0, differ: 0, cannot: 0 };
const moved = (tally: Partial<Tally>): MoveStep => ({ step: "moved", ...NONE_OF, ...tally, deleting: false, failed: null });
const noneMoved = (tally: Partial<Tally>): MoveStep => ({ step: "none-moved", ...NONE_OF, ...tally });

/**
 * A server with one log per person. It saves what it is sent, unless the test says otherwise. An id is one
 * person's: a log whose id another person holds is refused as "elsewhere", as the real one refuses it.
 */
function fakeServer(signedIn: string = TESS) {
  const server = {
    signedIn,
    held: new Map<string, MyLog[]>(),
    /** Ids the server refuses, and why. */
    refused: new Map<string, NotMoved>(),
    /** True while the site cannot be reached. */
    down: false,
    /** True while the server asks for a pause before it takes more (429). */
    busy: false,
    of: (person: string) => server.held.get(person) ?? [],
    load: vi.fn(async (): Promise<AccountLogs> => (server.down ? "failed" : { keptIn: "account", person: server.signedIn, logs: [...server.of(server.signedIn)] })),
    add: vi.fn<AccountKeeper["add"]>(),
    // The move does not write through the store, so this is never called.
    save: vi.fn<AccountKeeper["save"]>(),
    send: vi.fn(async (person: string, sent: MyLog[]): Promise<Moved> => {
      const answer: Moved = { saved: new Set(), refused: new Map(), mayYetSave: false, someoneElse: false };
      if (person !== server.signedIn) return { ...answer, someoneElse: true };
      if (server.down || server.busy) return { ...answer, mayYetSave: true };
      for (const one of sent) {
        const owner = [...server.held].find(([, theirs]) => theirs.some((held) => held.id === one.id))?.[0];
        const why = server.refused.get(one.id) ?? (owner !== undefined && owner !== person ? "elsewhere" : undefined);
        if (why !== undefined) answer.refused.set(one.id, why);
        else {
          if (owner === undefined) server.held.set(person, [...server.of(person), one]);
          answer.saved.add(one.id);
        }
      }
      return answer;
    }),
  };
  return server;
}

/** What a browser kept, with everything done to it written down. */
function fakeLeftHere(kept: MyLog[]) {
  const browser = {
    kept,
    counted: 0,
    read: 0,
    removed: [] as string[][],
    unreadable: false,
    /** When set, deleting gives this back and deletes nothing itself. */
    removes: null as Removed | null,
    left: null as unknown as LeftHere,
  };
  browser.left = {
    count: async () => {
      browser.counted++;
      const days = browser.kept.flatMap((one) => (one.watchedOn === undefined ? [] : [one.watchedOn])).sort();
      return { count: browser.kept.length, ...(days.length > 0 && { newest: days[days.length - 1] }) };
    },
    read: async () => {
      browser.read++;
      if (browser.unreadable) throw new Error("refused");
      return browser.kept;
    },
    remove: async (ids) => {
      browser.removed.push([...ids]);
      if (browser.removes) return browser.removes;
      const before = browser.kept.length;
      browser.kept = browser.kept.filter((one) => !ids.has(one.id));
      return { deleted: before - browser.kept.length, refused: false };
    },
  };
  return browser;
}

function fakeAnswers() {
  const said = new Map<string, LeftHereAnswer>();
  const answers: LeftHereAnswers & { said: Map<string, LeftHereAnswer> } = { said, of: (person) => said.get(person) ?? null, remember: (person, answer) => void said.set(person, answer) };
  return answers;
}

function fakeReader(server: ReturnType<typeof fakeServer>) {
  const watchers = new Set<(id: string | null) => void>();
  const reader: Reader & { looked: () => void } = {
    now: async () => server.signedIn,
    watch(onPerson) {
      watchers.add(onPerson);
      return () => watchers.delete(onPerson);
    },
    looked: () => watchers.forEach((watcher) => watcher(server.signedIn)),
  };
  return reader;
}

/** The tabs of one browser: what one says it saved, the others hear. The card's own channel is another "tab" to the store. */
function fakeTabs() {
  const watchers = new Set<() => void>();
  const tabs: OtherTabs & { announced: number } = {
    announced: 0,
    watch(onSaved) {
      watchers.add(onSaved);
      return () => watchers.delete(onSaved);
    },
    announce: () => (tabs.announced++, watchers.forEach((watcher) => watcher())),
  };
  return tabs;
}
const NO_TABS: OtherTabs = { watch: () => () => {}, announce: () => {} };
const NO_BROWSER_STORE = () => null as unknown as LogStore;

/** The card as a screen sees it, once the first answers are in. */
async function open(kept: MyLog[], server = fakeServer(), answers = fakeAnswers()) {
  const browser = fakeLeftHere(kept);
  const reader = fakeReader(server);
  const tabs = fakeTabs();
  const store = createMyLogs(true, server, NO_BROWSER_STORE, { watch: tabs.watch, announce: () => {} }, reader);
  const mover = createMover(store, browser.left, answers, server, reader, server.send, tabs);
  const steps: MoveStep[] = [];
  const stop = mover.subscribe(() => steps.push(mover.read()));
  await settle();
  return { mover, store, browser, server, answers, reader, steps, stop, tabs };
}

describe("before anybody has answered", () => {
  it("asks with the count and the newest watch day, and has read nothing else", async () => {
    const { mover, browser, server } = await open([log(1), log(2, { watchedOn: "2026-05-09" }), log(3, { watchedOn: undefined })]);

    expect(mover.read()).toEqual({ step: "ask", count: 3, newest: "2026-05-09" });
    expect(browser.counted).toBe(1);
    expect(browser.read).toBe(0);
    expect(browser.removed).toEqual([]);
    expect(server.send).not.toHaveBeenCalled();
  });

  it("asks nothing when the browser holds none", async () => {
    const { mover } = await open([]);
    expect(mover.read()).toEqual({ step: "none" });
  });

  it("asks nothing, and counts nothing, where the browser keeps the log", async () => {
    const browser = fakeLeftHere([log(1)]);
    const account = { load: async (): Promise<AccountLogs> => ({ keptIn: "browser" }), add: vi.fn(), save: vi.fn() };
    const inBrowser = { ready: async () => {}, subscribe: () => () => {}, read: () => [], isReady: () => true } as unknown as LogStore;
    const store = createMyLogs(true, account, () => inBrowser, NO_TABS, null);
    const mover = createMover(store, browser.left, fakeAnswers(), account, null);
    mover.subscribe(() => {});
    await settle();

    expect(mover.read()).toEqual({ step: "none" });
    expect(browser.counted).toBe(0);
  });

  it("has the count ready when the person's logs arrive, so the card is drawn with them", async () => {
    const server = fakeServer();
    let answer!: (logs: AccountLogs) => void;
    server.load.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const { mover, browser, steps } = await open([log(1)], server);
    // This browser's sign-in named the person, so the count is already made. Nothing shows until the server names them too.
    expect(browser.counted).toBe(1);
    expect(mover.read()).toEqual({ step: "wait" });

    answer({ keptIn: "account", person: TESS, logs: [] });
    await Promise.resolve();
    await Promise.resolve();
    // The very first thing said once the server has answered is the question: no step in between for a screen to draw.
    expect(steps).toEqual([{ step: "ask", count: 1, newest: "2026-03-01" }]);
    expect(browser.counted).toBe(1);
  });

  it("says it does not know yet while the browser is being counted, and stops waiting for a browser that is slow", async () => {
    vi.useFakeTimers();
    try {
      const server = fakeServer();
      const browser = fakeLeftHere([log(1)]);
      let counted!: (found: { count: number }) => void;
      browser.left.count = () => new Promise((resolve) => (counted = resolve));
      const store = createMyLogs(true, server, NO_BROWSER_STORE, NO_TABS, null);
      const mover = createMover(store, browser.left, fakeAnswers(), server, null);
      mover.subscribe(() => {});
      await vi.advanceTimersByTimeAsync(0);
      expect(mover.read()).toEqual({ step: "wait" });

      await vi.advanceTimersByTimeAsync(LEFT_HERE_COUNT_WAIT_MS);
      expect(mover.read()).toEqual({ step: "none" });
      // The card still comes when the browser answers.
      counted({ count: 1 });
      await vi.advanceTimersByTimeAsync(0);
      expect(mover.read()).toEqual({ step: "ask", count: 1 });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("“They’re not mine”", () => {
  it("reads, sends and deletes nothing, and does not ask this person again", async () => {
    const first = await open([log(1), log(2)]);
    first.mover.notMine();

    expect(first.mover.read()).toEqual({ step: "none" });
    expect(first.answers.said.get(TESS)).toBe("not-mine");
    expect(first.browser.read).toBe(0);
    expect(first.browser.removed).toEqual([]);
    expect(first.server.send).not.toHaveBeenCalled();
    first.stop();

    // The next time, the browser is not even counted for them.
    const again = await open([log(1), log(2)], first.server, first.answers);
    expect(again.mover.read()).toEqual({ step: "none" });
    expect(again.browser.counted).toBe(0);
  });

  it("still asks another person on the same browser", async () => {
    const answers = fakeAnswers();
    answers.remember(TESS, "not-mine");
    const { mover, server } = await open([log(1), log(2)], fakeServer(MARA), answers);

    expect(mover.read()).toEqual({ step: "ask", count: 2, newest: "2026-03-01" });
    expect(server.of(MARA)).toEqual([]);
  });
});

describe("“Add them to my account”", () => {
  it("adds every log, then asks the second question, and has deleted nothing", async () => {
    const kept = [log(1, { text: "Slow, and right to be.", unpublished: true, onlyMe: true, importId: id(50), loggedAt: "2024-01-05T09:30:00.000Z" }), log(2)];
    const { mover, server, browser, answers, store, tabs } = await open(kept);
    await mover.add();

    expect(server.of(TESS)).toEqual(kept);
    expect(mover.read()).toEqual(moved({ added: 2 }));
    expect(browser.read).toBe(1);
    expect(browser.removed).toEqual([]);
    expect(browser.kept).toEqual(kept);
    // The second question is still open, so nothing is remembered yet.
    expect(answers.said.size).toBe(0);
    // The screens behind the card were told, and show the logs.
    expect(tabs.announced).toBe(1);
    await settle();
    expect(store.read()).toEqual(kept);
  });

  it("says how far it is, a request's worth at a time", async () => {
    const total = LOG_BATCH_MAX * 2 + 10;
    const { mover, server, steps } = await open(logs(1, total));
    await mover.add();

    expect(server.send).toHaveBeenCalledTimes(3);
    const moving = steps.filter((step) => step.step === "moving");
    expect(moving).toContainEqual({ step: "moving", count: total, done: 0, of: total });
    expect(moving).toContainEqual({ step: "moving", count: total, done: LOG_BATCH_MAX, of: total });
    expect(moving).toContainEqual({ step: "moving", count: total, done: LOG_BATCH_MAX * 2, of: total });
    expect(mover.read()).toEqual(moved({ added: total }));
  });

  it("adds nothing more when it is pressed again, and calls them already there", async () => {
    const kept = [log(1), log(2)];
    const first = await open(kept);
    await first.mover.add();
    first.stop();

    // A reload: the second question was never answered, so the first is asked again.
    const again = await open(kept, first.server, first.answers);
    expect(again.mover.read()).toMatchObject({ step: "ask", count: 2 });
    first.server.send.mockClear();
    await again.mover.add();

    expect(first.server.send).not.toHaveBeenCalled();
    expect(first.server.of(TESS)).toEqual(kept);
    expect(again.mover.read()).toEqual(moved({ alreadyThere: 2 }));
  });

  it("stops when the site cannot be reached, says how many were saved, and then sends only what is missing", async () => {
    const kept = logs(1, LOG_BATCH_MAX + 20);
    const { mover, server, browser } = await open(kept);
    // The first request is saved. The site is gone for the second.
    const real = server.send.getMockImplementation()!;
    server.send.mockImplementationOnce(real).mockImplementationOnce(async () => ({ saved: new Set(), refused: new Map(), mayYetSave: true, someoneElse: false }));
    await mover.add();

    expect(mover.read()).toEqual({ step: "stopped", count: kept.length, added: LOG_BATCH_MAX, left: 20 });
    expect(browser.removed).toEqual([]);

    server.send.mockClear();
    await mover.add();
    expect(server.send).toHaveBeenCalledTimes(1);
    expect(server.send.mock.calls[0][1]).toEqual(kept.slice(LOG_BATCH_MAX));
    expect(server.of(TESS)).toHaveLength(kept.length);
  });

  it("counts a log this card added as added, on every try: never as already there", async () => {
    const kept = logs(1, LOG_BATCH_MAX + 20);
    const { mover, server } = await open(kept);
    const real = server.send.getMockImplementation()!;
    server.send.mockImplementationOnce(real).mockImplementationOnce(async () => ({ saved: new Set(), refused: new Map(), mayYetSave: true, someoneElse: false }));
    await mover.add();
    await mover.add();

    // Not "20 added. 50 were already there": this card added all seventy.
    expect(mover.read()).toEqual(moved({ added: LOG_BATCH_MAX + 20 }));
  });

  it("counts a log that was in the account before as already there, beside the ones it adds", async () => {
    const server = fakeServer();
    server.held.set(TESS, [log(1)]);
    const { mover } = await open(logs(1, 3), server);
    await mover.add();
    expect(mover.read()).toEqual(moved({ added: 2, alreadyThere: 1 }));
  });

  it("does not ask the second question while anything that can be saved is not", async () => {
    const { mover, server, steps } = await open(logs(1, 3));
    server.down = true;
    server.load.mockImplementation(async () => ({ keptIn: "account", person: TESS, logs: [] }));
    await mover.add();

    expect(mover.read()).toEqual({ step: "stopped", count: 3, added: 0, left: 3 });
    expect(steps.some((step) => step.step === "moved")).toBe(false);
  });

  it("takes a pause the server asks for as a reason to try again, never as a refusal", async () => {
    const { mover, server, answers, browser } = await open(logs(1, 3));
    server.busy = true;
    await mover.add();

    expect(mover.read()).toEqual({ step: "stopped", count: 3, added: 0, left: 3 });
    expect(answers.said.size).toBe(0);

    server.busy = false;
    await mover.add();
    expect(mover.read()).toEqual(moved({ added: 3 }));
    expect(browser.removed).toEqual([]);
  });

  it("says it stopped when the account cannot say what it holds, and goes on from one press of “Try again”", async () => {
    const kept = logs(1, 3);
    const { mover, server } = await open(kept);
    server.down = true;
    await mover.add();
    expect(mover.read()).toEqual({ step: "stopped", count: 3, added: null, left: 3 });
    expect(server.send).not.toHaveBeenCalled();

    server.down = false;
    await mover.add();
    expect(server.of(TESS)).toEqual(kept);
    expect(mover.read()).toEqual(moved({ added: 3 }));
  });

  it("goes on from one press of “Try again” when the page's own log had stopped loading", async () => {
    const kept = logs(1, 3);
    const { mover, server, store } = await open(kept);
    // A write elsewhere on the page is not saved, and then the account cannot be read: the page's log has "failed".
    server.down = true;
    server.save.mockResolvedValueOnce({ saved: [], notSaved: 1, tryAgain: true, someoneElse: false, left: { added: [log(9)], changed: [], removed: [] }, refused: {} });
    store.write([log(9)]);
    await store.outcome();
    expect(store.status()).toBe("failed");
    // Nobody else was named, so the card is still there.
    expect(mover.read()).toMatchObject({ step: "ask", count: 3 });

    // Still down: it says it stopped, and keeps the card.
    await mover.add();
    expect(mover.read()).toEqual({ step: "stopped", count: 3, added: null, left: 3 });

    // One press once the site is back: the log is read again and the move goes on, with no second question to press through.
    server.down = false;
    await mover.add();
    expect(store.status()).toBe("ready");
    expect(server.of(TESS)).toEqual(kept);
    expect(mover.read()).toEqual(moved({ added: 3 }));
  });

  it("says so when the browser could not be read, and sends nothing", async () => {
    const { mover, server, browser } = await open([log(1)]);
    browser.unreadable = true;
    await mover.add();

    expect(mover.read()).toEqual({ step: "unread", count: 1 });
    expect(server.send).not.toHaveBeenCalled();

    browser.unreadable = false;
    await mover.add();
    expect(mover.read()).toEqual(moved({ added: 1 }));
  });
});

describe("a log the account does not take", () => {
  it("is counted under one heading, by why, and never as added", async () => {
    const made = log(6, { film: { filmId: "the-orchard", title: "The Orchard" } });
    const { mover, server, browser } = await open([log(1), log(2), log(3), log(4), log(5), made]);
    server.refused.set(id(2), "not-now").set(id(3), "never").set(id(4), "elsewhere");
    await mover.add();

    expect(server.of(TESS)).toEqual([log(1), log(5)]);
    const step = mover.read();
    expect(step).toEqual(moved({ added: 2, notNow: 1, cannot: 2, elsewhere: 1 }));
    // Six logs, six counted.
    const { added, alreadyThere, notNow, elsewhere, differ, cannot } = step as Tally;
    expect(added + alreadyThere + notNow + elsewhere + differ + cannot).toBe(browser.kept.length);
  });

  it("is not counted as added, and is not deleted, when a kept film of the same day was saved beside it", async () => {
    // The browser holds one film and day twice: from an old import, and under a uuid. The second is refused.
    const kept = log(1, { id: "kept-1" });
    const other = log(1, { id: id(77) });
    const { mover, server, browser } = await open([kept, other]);
    server.refused.set(id(77), "not-now");
    await mover.add();

    expect(server.of(TESS)).toEqual([{ ...kept, id: accountIdOf("kept-1", TESS) }]);
    expect(mover.read()).toEqual(moved({ added: 1, notNow: 1 }));

    await mover.remove();
    expect(browser.removed).toEqual([["kept-1"]]);
    expect(browser.kept).toEqual([other]);
    expect(mover.read()).toEqual({ step: "deleted", left: 1 });
  });

  it("is not doubled by a second try after the account was read short", async () => {
    const kept = [log(1, { id: "kept-1" }), log(2)];
    const { mover, server } = await open(kept);
    await mover.add();
    expect(server.of(TESS)).toHaveLength(2);

    // The account answers with nothing, though it holds both. Everything is sent again, under the same ids.
    server.load.mockImplementation(async () => ({ keptIn: "account", person: TESS, logs: [] }));
    const again = await open(kept, server);
    await again.mover.add();

    expect(server.of(TESS)).toHaveLength(2);
    expect(server.send.mock.calls.at(-1)![1].map((one) => one.id)).toEqual([accountIdOf("kept-1", TESS), id(2)]);
  });

  it("brings the card back on a later visit while a log may still be added, whatever was answered", async () => {
    const kept = [log(1), log(2)];
    for (const answer of ["leave", "remove"] as const) {
      const server = fakeServer();
      server.refused.set(id(2), "not-now");
      const first = await open(kept, server);
      await first.mover.add();
      expect(first.mover.read()).toEqual(moved({ added: 1, notNow: 1 }));
      await first.mover[answer]();
      expect(first.answers.said.size).toBe(0);
      const left = first.browser.kept;
      first.stop();

      // A later visit. The account has room now.
      server.refused.clear();
      const later = await open(left, server, first.answers);
      expect(later.mover.read()).toMatchObject({ step: "ask", count: left.length });
      await later.mover.add();
      expect(server.of(TESS)).toEqual(kept);
    }
  });

  it("brings the card back when none could be added this time, and offers no way to stop asking", async () => {
    const { mover, server, answers } = await open([log(1), log(2)]);
    server.refused.set(id(1), "not-now").set(id(2), "not-now");
    await mover.add();

    expect(mover.read()).toEqual(noneMoved({ notNow: 2 }));
    mover.stopAsking();
    expect(mover.read()).toEqual(noneMoved({ notNow: 2 }));
    expect(answers.said.size).toBe(0);
  });

  it("ends only on a real answer when none can ever be added", async () => {
    const { mover, server, answers, browser } = await open([log(1), log(2)]);
    server.refused.set(id(1), "never").set(id(2), "never");
    await mover.add();

    expect(mover.read()).toEqual(noneMoved({ cannot: 2 }));
    // Nothing is remembered until the person says so.
    expect(answers.said.size).toBe(0);
    mover.stopAsking();
    expect(mover.read()).toEqual({ step: "none" });
    expect(answers.said.get(TESS)).toBe("moved");
    expect(browser.kept).toHaveLength(2);
  });

  it("is remembered as answered after “Leave it” or “Delete the copy” when what is left can never be added", async () => {
    for (const answer of ["leave", "remove"] as const) {
      const { mover, server, answers } = await open([log(1), log(2)]);
      server.refused.set(id(2), "never");
      await mover.add();
      await mover[answer]();
      expect(answers.said.get(TESS)).toBe("moved");
    }
  });
});

describe("“Delete the copy”", () => {
  it("deletes exactly the logs the account holds, asked afresh, and never what was not added", async () => {
    const made = log(4, { film: { filmId: "the-orchard", title: "The Orchard" } });
    const { mover, server, browser, answers } = await open([log(1), log(2), log(3), made]);
    server.refused.set(id(2), "never");
    await mover.add();
    expect(browser.removed).toEqual([]);

    const reads = server.load.mock.calls.length;
    await mover.remove();

    expect(server.load.mock.calls.length).toBeGreaterThan(reads);
    expect(browser.removed).toEqual([[id(1), id(3)]]);
    expect(browser.kept).toEqual([log(2), made]);
    expect(mover.read()).toEqual({ step: "deleted", left: 2 });
    expect(answers.said.get(TESS)).toBe("moved");
  });

  it("deletes nothing when the account cannot say what it holds, and can be tried again", async () => {
    const { mover, server, browser, answers } = await open([log(1), log(2)]);
    await mover.add();
    server.down = true;
    await mover.remove();

    expect(browser.removed).toEqual([]);
    expect(mover.read()).toEqual({ ...moved({ added: 2 }), failed: "all" });
    expect(answers.said.size).toBe(0);

    server.down = false;
    await mover.remove();
    expect(browser.kept).toEqual([]);
    expect(mover.read()).toEqual({ step: "deleted", left: 0 });
  });

  it("does not delete a log the account lost in the meantime, and comes back for it", async () => {
    const { mover, server, browser, answers } = await open([log(1), log(2)]);
    await mover.add();
    // From another browser, the person removed one of them from their account.
    server.held.set(TESS, [log(1)]);
    await mover.remove();

    expect(browser.kept).toEqual([log(2)]);
    expect(mover.read()).toEqual({ step: "deleted", left: 1 });
    expect(answers.said.size).toBe(0);
  });

  it("does not say the copy didn't delete when one of the two places gave its logs up", async () => {
    const { mover, browser, answers } = await open([log(1), log(2)]);
    await mover.add();
    browser.removes = { deleted: 1, refused: true };
    await mover.remove();

    expect(mover.read()).toEqual({ ...moved({ added: 2 }), failed: "part" });
    expect(answers.said.size).toBe(0);

    // Nothing at all was deleted: that is the other line.
    browser.removes = { deleted: 0, refused: true };
    await mover.remove();
    expect(mover.read()).toEqual({ ...moved({ added: 2 }), failed: "all" });

    browser.removes = null;
    await mover.remove();
    expect(mover.read()).toEqual({ step: "deleted", left: 0 });
  });

  it("is not asked, and nothing is deleted, when the person leaves the copy", async () => {
    const { mover, browser, answers } = await open([log(1)]);
    await mover.add();
    mover.leave();

    expect(mover.read()).toEqual({ step: "none" });
    expect(browser.removed).toEqual([]);
    expect(answers.said.get(TESS)).toBe("moved");
  });

  it("cannot be pressed before the first question is answered", async () => {
    const { mover, browser, server } = await open([log(1)]);
    await mover.remove();
    mover.leave();
    mover.stopAsking();

    expect(mover.read()).toMatchObject({ step: "ask" });
    expect(browser.read).toBe(0);
    expect(browser.removed).toEqual([]);
    expect(server.send).not.toHaveBeenCalled();
  });
});

describe("a second person on the same browser", () => {
  it("is asked their own question, and is shown nothing of what the first person was told", async () => {
    const { mover, server, reader, browser, steps } = await open([log(1), log(2)]);
    await mover.add();
    expect(mover.read()).toEqual(moved({ added: 2 }));

    // Mara signs in from another tab, and this tab is looked at again.
    server.signedIn = MARA;
    steps.length = 0;
    reader.looked();
    // At once, before the server has answered for her, nothing of the first person's is on the card.
    expect(mover.read()).toEqual({ step: "wait" });
    await settle();

    // Her card is the first question: a count, with nothing added and nothing claimed.
    expect(mover.read()).toEqual({ step: "ask", count: 2, newest: "2026-03-01" });
    expect(steps.some((step) => step.step === "moved" || step.step === "deleted")).toBe(false);
    expect(server.of(MARA)).toEqual([]);
    expect(browser.removed).toEqual([]);

    // And the first person's unanswered second question cannot be answered by her.
    await mover.remove();
    expect(browser.removed).toEqual([]);
  });

  it("is told the logs are in another account when she says yes, gets none of them, and they are not sent again under new ids", async () => {
    const kept = [log(1), log(2, { id: "kept-2" })];
    const server = fakeServer();
    const first = await open(kept, server);
    await first.mover.add();
    first.mover.leave();
    first.stop();

    server.signedIn = MARA;
    const second = await open(kept, server);
    await second.mover.add();

    // The uuid is Tess's log. The kept film has an id of Mara's own, so it is hers to add: it was never Tess's alone.
    expect(second.mover.read()).toEqual(moved({ added: 1, elsewhere: 1 }));
    expect(server.of(MARA).map((one) => one.id)).toEqual([accountIdOf("kept-2", MARA)]);
    expect(server.of(TESS)).toHaveLength(2);
    // The refused one was sent once, under its own id, and never again under another.
    expect(server.send.mock.calls.flatMap(([person, sent]) => (person === MARA ? sent.map((one) => one.id) : []))).toEqual([id(1), accountIdOf("kept-2", MARA)]);
  });

  it("is told only that, when every log is in another account, and nothing of hers is deleted or remembered until she answers", async () => {
    const kept = [log(1), log(2)];
    const server = fakeServer();
    const first = await open(kept, server);
    await first.mover.add();
    first.stop();

    server.signedIn = MARA;
    const second = await open(kept, server);
    await second.mover.add();

    expect(second.mover.read()).toEqual(noneMoved({ elsewhere: 2 }));
    expect(server.of(MARA)).toEqual([]);
    expect(second.browser.removed).toEqual([]);
    expect(second.answers.said.size).toBe(0);
    second.mover.stopAsking();
    expect(second.answers.said.get(MARA)).toBe("moved");
  });

  it("gets none of the first person's logs when she signs in while they are being added", async () => {
    const kept = logs(1, LOG_BATCH_MAX + 5);
    const { mover, server, browser } = await open(kept);
    const real = server.send.getMockImplementation()!;
    server.send.mockImplementationOnce(async (person, sent) => {
      const answer = await real(person, sent);
      // Mara signs in from another tab while the first request is on its way back.
      server.signedIn = MARA;
      return answer;
    });
    await mover.add();
    await settle();

    expect(server.of(TESS)).toHaveLength(LOG_BATCH_MAX);
    expect(server.of(MARA)).toEqual([]);
    // She is asked her own question, and the browser's copy is whole.
    expect(mover.read()).toEqual({ step: "ask", count: kept.length, newest: "2026-03-01" });
    expect(browser.kept).toHaveLength(kept.length);
  });

  it("is not sent the logs when she is the one signed in by the time the button is pressed", async () => {
    const { mover, server, browser } = await open([log(1)]);
    server.signedIn = MARA;
    await mover.add();
    await settle();

    expect(browser.read).toBe(0);
    expect(server.send).not.toHaveBeenCalled();
    expect(mover.read()).toEqual({ step: "ask", count: 1, newest: "2026-03-01" });
  });
});
