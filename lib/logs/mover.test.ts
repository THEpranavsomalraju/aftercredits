import { describe, expect, it, vi } from "vitest";
import { LEFT_HERE_COUNT_WAIT_MS, LOG_BATCH_MAX } from "@/lib/config";
import { toAdd, type AccountKeeper, type AccountLogs } from "./account";
import type { LeftHere, LeftHereAnswer, LeftHereAnswers, Removed } from "./left-here";
import type { MyLog } from "./mine";
import { accountIdOf } from "./move";
import type { Moved, NotMoved } from "./move-send";
import { createMover, type MoveStep, type Tally } from "./mover";
import type { Reader } from "./reader";
import { createMyLogs, type LogStore, type OtherTabs } from "./store";
import { batchAddSchema, notInTheFuture } from "./wire";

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
 * A log as the real server keeps one a batch adds: checked and tidied by its own schema (the words trimmed, the
 * spoiler mark dropped with no words, the tags tidied), and never made later than its clock. Null when it refuses it.
 */
function asTheServerKeeps(sent: MyLog, now: Date): MyLog | null {
  const checked = sent.film.tmdbId === undefined ? null : batchAddSchema.safeParse(toAdd(sent, sent.film.tmdbId));
  if (!checked?.success) return null;
  const { id, rating, text, watchedOn, howWatched, cut, versionNote, where, watchedWith, didNotFinish, onlyMe, spoilers, unpublished, rewatch, tags, importId, loggedAt } = checked.data;
  const said = { watchedOn, rating, howWatched, cut, versionNote, where, watchedWith, importId };
  return {
    id,
    film: sent.film,
    ...(Object.fromEntries(Object.entries(said).filter(([, value]) => value !== undefined)) as typeof said),
    text,
    ...(didNotFinish && { didNotFinish: true as const }),
    ...(onlyMe && { onlyMe: true as const }),
    ...(spoilers && { spoilers: true as const }),
    ...(rewatch && { rewatch: true as const }),
    ...(tags.length > 0 && { tags }),
    ...(unpublished && { unpublished: true as const }),
    loggedAt: notInTheFuture(loggedAt ?? now.toISOString(), now),
  };
}

/**
 * A server with one log per person, that behaves as the real one does (saveBatch in lib/logs/saved.ts):
 * - It keeps a log as its own schema tidies it, and answers with the log as kept, not as sent.
 * - A log the person already has under an id is left exactly as it was, and is given back in `saved` as it is.
 * - An id is one person's: a log whose id another person holds is refused as "elsewhere".
 */
function fakeServer(signedIn: string = TESS) {
  const server = {
    signedIn,
    held: new Map<string, MyLog[]>(),
    /** Ids the server refuses, and why. */
    refused: new Map<string, NotMoved>(),
    /** Ids whose film does not load in time. They are neither saved nor refused, and the rest of the request is saved. */
    unloaded: new Set<string>(),
    /** True while the site cannot be reached. */
    down: false,
    /** True while the server asks for a long pause before it takes more (429). */
    busy: false,
    /** The server's clock. */
    now: () => new Date(),
    of: (person: string) => server.held.get(person) ?? [],
    load: vi.fn(async (): Promise<AccountLogs> => (server.down ? "failed" : { keptIn: "account", person: server.signedIn, logs: [...server.of(server.signedIn)] })),
    add: vi.fn<AccountKeeper["add"]>(),
    change: vi.fn<AccountKeeper["change"]>(),
    remove: vi.fn<AccountKeeper["remove"]>(),
    // The move does not write through the store, so this is never called.
    save: vi.fn<AccountKeeper["save"]>(),
    send: vi.fn(async (person: string, sent: MyLog[]): Promise<Moved> => {
      const answer: Moved = { saved: new Map(), refused: new Map(), mayYetSave: false, stopped: false, someoneElse: false };
      if (person !== server.signedIn) return { ...answer, someoneElse: true };
      if (server.down || server.busy) return { ...answer, mayYetSave: true, stopped: true };
      for (const one of sent) {
        if (server.unloaded.has(one.id)) {
          answer.mayYetSave = true;
          continue;
        }
        const owner = [...server.held].find(([, theirs]) => theirs.some((held) => held.id === one.id))?.[0];
        const kept = asTheServerKeeps(one, server.now());
        const why = server.refused.get(one.id) ?? (owner !== undefined && owner !== person ? "elsewhere" : kept === null ? "never" : undefined);
        if (why !== undefined) answer.refused.set(one.id, why);
        else {
          if (owner === undefined) server.held.set(person, [...server.of(person), kept!]);
          answer.saved.set(one.id, server.of(person).find((held) => held.id === one.id)!);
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
    const account = { load: async (): Promise<AccountLogs> => ({ keptIn: "browser" }), add: vi.fn(), change: vi.fn(), remove: vi.fn(), save: vi.fn() };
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
    server.send.mockImplementationOnce(real).mockImplementationOnce(async () => ({ saved: new Map(), refused: new Map(), mayYetSave: true, stopped: true, someoneElse: false }));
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
    server.send.mockImplementationOnce(real).mockImplementationOnce(async () => ({ saved: new Map(), refused: new Map(), mayYetSave: true, stopped: true, someoneElse: false }));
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

describe("a log the account holds saying something else", () => {
  it("is not called already there, and is not deleted, when it was changed in this browser after the account got it", async () => {
    // The person downloaded their log, changed one log here, and later imported the old download into the account.
    const old = log(1, { rating: 2, text: "First thoughts." });
    const here = log(1, { rating: 5, text: "Came round to it." });
    const server = fakeServer();
    server.held.set(TESS, [old]);
    const { mover, browser, answers } = await open([here, log(2)], server);
    await mover.add();

    expect(server.send.mock.calls.flatMap((call) => call[1])).toEqual([log(2)]);
    expect(mover.read()).toEqual(moved({ added: 1, differ: 1 }));

    await mover.remove();
    expect(browser.removed).toEqual([[id(2)]]);
    expect(browser.kept).toEqual([here]);
    expect(server.of(TESS)).toEqual([old, log(2)]);
    expect(mover.read()).toEqual({ step: "deleted", left: 1 });
    // It can never be added, so the person is not asked about it again.
    expect(answers.said.get(TESS)).toBe("moved");
  });

  it("is not added, counted as added, or deleted, when another browser moved the same old import's film with another rating", async () => {
    const server = fakeServer();
    const first = await open([log(1, { id: "kept-1", rating: 5 })], server);
    await first.mover.add();
    await first.mover.remove();
    expect(first.browser.kept).toEqual([]);
    first.stop();

    const here = log(1, { id: "kept-1", rating: 2, text: "Not for me." });
    const second = await open([here], server);
    server.send.mockClear();
    await second.mover.add();

    expect(server.send).not.toHaveBeenCalled();
    expect(second.mover.read()).toEqual(noneMoved({ differ: 1 }));
    expect(second.browser.removed).toEqual([]);
    expect(second.browser.kept).toEqual([here]);
    expect(server.of(TESS)).toEqual([{ ...log(1, { rating: 5 }), id: accountIdOf("kept-1", TESS) }]);
  });

  it("is not counted as added when the server answers that the person already has that id, with other words", async () => {
    // The other browser's copy reached the account after this card read it and before this card sent its own.
    const server = fakeServer();
    const theirs = { ...log(1, { rating: 5 }), id: accountIdOf("kept-1", TESS) };
    const here = log(1, { id: "kept-1", rating: 2 });
    const { mover, browser } = await open([here, log(2)], server);
    server.load.mockImplementationOnce(async () => {
      const before = { keptIn: "account" as const, person: TESS, logs: [] };
      server.held.set(TESS, [theirs]);
      return before;
    });
    await mover.add();

    expect(server.send).toHaveBeenCalledTimes(1);
    expect(server.of(TESS)).toEqual([theirs, log(2)]);
    expect(mover.read()).toEqual(moved({ added: 1, differ: 1 }));

    await mover.remove();
    expect(browser.removed).toEqual([[id(2)]]);
    expect(browser.kept).toEqual([here]);
  });

  it("is held, and deleted when asked, when all the account did was trim its words and tidy its tags", async () => {
    const untidy = log(1, { text: "  Slow, and right to be. \n", tags: [" 35mm ", "35MM"], spoilers: true });
    const { mover, browser, server } = await open([untidy, log(2, { spoilers: true })]);
    await mover.add();

    expect(server.of(TESS)[0]).toEqual(log(1, { text: "Slow, and right to be.", tags: ["35mm"], spoilers: true }));
    expect(server.of(TESS)[1]).toEqual(log(2));
    expect(mover.read()).toEqual(moved({ added: 2 }));

    await mover.remove();
    expect(browser.kept).toEqual([]);
    expect(mover.read()).toEqual({ step: "deleted", left: 0 });
  });

  it("is already there on a later visit, though the account trimmed its words", async () => {
    const untidy = log(1, { text: "Slow, and right to be.  " });
    const server = fakeServer();
    const first = await open([untidy], server);
    await first.mover.add();
    first.mover.leave();
    first.stop();

    const again = await open([untidy], server);
    await again.mover.add();
    expect(again.mover.read()).toEqual(moved({ alreadyThere: 1 }));
  });

  it("is held when the browser's clock ran ahead of the server's, which kept its own moment", async () => {
    const server = fakeServer();
    server.now = () => new Date("2026-12-23T12:00:00.000Z");
    const ahead = log(1, { loggedAt: "2026-12-23T12:04:00.000Z" });
    const { mover, browser } = await open([ahead], server);
    await mover.add();

    expect(server.of(TESS)[0].loggedAt).toBe("2026-12-23T12:00:00.000Z");
    expect(mover.read()).toEqual(moved({ added: 1 }));
    await mover.remove();
    expect(browser.kept).toEqual([]);
  });
});

describe("a card whose logs another tab already moved and deleted", () => {
  it("goes away when “Add them” finds nothing left in the browser: no empty card, and no “Don’t ask again”", async () => {
    const { mover, browser, server } = await open([log(1), log(2)]);
    expect(mover.read().step).toBe("ask");
    // The other tab added them and deleted the copy.
    server.held.set(TESS, [log(1), log(2)]);
    browser.kept = [];
    await mover.add();

    expect(mover.read()).toEqual({ step: "none" });
    expect(server.send).not.toHaveBeenCalled();
  });
});

describe("a run of many requests", () => {
  it("is not stopped by a film that did not load: the rest is sent, and what is left is said once", async () => {
    const kept = logs(1, LOG_BATCH_MAX * 2 + 10);
    const { mover, server } = await open(kept);
    server.unloaded.add(id(3));
    await mover.add();

    expect(server.send).toHaveBeenCalledTimes(3);
    expect(server.of(TESS)).toHaveLength(kept.length - 1);
    expect(mover.read()).toEqual({ step: "stopped", count: kept.length, added: kept.length - 1, left: 1 });

    // One press sends the one that is left, and nothing else.
    server.unloaded.clear();
    server.send.mockClear();
    await mover.add();
    expect(server.send.mock.calls.map((call) => call[1])).toEqual([[log(3)]]);
    expect(mover.read()).toEqual(moved({ added: kept.length }));
  });

  it("tells the screens behind the card to read the account once, when the run ends, not after every request", async () => {
    const { mover, server, tabs } = await open(logs(1, LOG_BATCH_MAX * 2 + 10));
    const reads = server.load.mock.calls.length;
    await mover.add();
    await settle();

    expect(server.send).toHaveBeenCalledTimes(3);
    expect(tabs.announced).toBe(1);
    // One read by the card before it sends, and one by the screens after.
    expect(server.load.mock.calls.length - reads).toBe(2);
  });

  it("tells the screens what was saved before the site went away", async () => {
    const { mover, server, tabs } = await open(logs(1, LOG_BATCH_MAX + 20));
    const real = server.send.getMockImplementation()!;
    server.send.mockImplementationOnce(real).mockImplementationOnce(async () => ({ saved: new Map(), refused: new Map(), mayYetSave: true, stopped: true, someoneElse: false }));
    await mover.add();
    expect(tabs.announced).toBe(1);
  });

  it("tells the screens nothing when nothing was saved", async () => {
    const { mover, server, tabs } = await open([log(1)]);
    server.down = true;
    await mover.add();
    expect(tabs.announced).toBe(0);
  });
});
