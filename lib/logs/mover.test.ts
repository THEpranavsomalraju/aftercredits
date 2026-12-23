import { describe, expect, it, vi } from "vitest";
import { LEFT_HERE_COUNT_WAIT_MS, LOG_BATCH_MAX } from "@/lib/config";
import type { AccountKeeper, AccountLogs, SavedChanges } from "./account";
import type { LeftHere, LeftHereAnswer, LeftHereAnswers } from "./left-here";
import type { MyLog } from "./mine";
import { createMover, type MoveStep } from "./mover";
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

/** A server with one log per person. It saves what it is sent, unless the test says otherwise. */
function fakeServer(signedIn: string = TESS) {
  const server = {
    signedIn,
    held: new Map<string, MyLog[]>(),
    /** Ids the server never saves. */
    refused: new Set<string>(),
    /** True while the site cannot be reached. */
    down: false,
    of: (person: string) => server.held.get(person) ?? [],
    load: vi.fn(async (): Promise<AccountLogs> => (server.down ? "failed" : { keptIn: "account", person: server.signedIn, logs: [...server.of(server.signedIn)] })),
    add: vi.fn<AccountKeeper["add"]>(),
    save: vi.fn(async (person: string, changes: Parameters<AccountKeeper["save"]>[1]): Promise<SavedChanges> => {
      if (person !== server.signedIn) return { saved: [], notSaved: changes.added.length, tryAgain: false, someoneElse: true };
      if (server.down) return { saved: [], notSaved: changes.added.length, tryAgain: true, someoneElse: false };
      const saved = changes.added.filter((one) => !server.refused.has(one.id));
      server.held.set(person, [...server.of(person), ...saved]);
      return { saved, notSaved: changes.added.length - saved.length, tryAgain: false, someoneElse: false };
    }),
  };
  return server;
}

/** What a browser kept, with everything done to it written down. */
function fakeLeftHere(kept: MyLog[]) {
  const browser = { kept, counted: 0, read: 0, removed: [] as string[][], unreadable: false, left: null as unknown as LeftHere };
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
      browser.kept = browser.kept.filter((one) => !ids.has(one.id));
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

const NO_TABS: OtherTabs = { watch: () => () => {}, announce: () => {} };
const NO_BROWSER_STORE = () => null as unknown as LogStore;

/** The card as a screen sees it, once the first answers are in. */
async function open(kept: MyLog[], server = fakeServer(), answers = fakeAnswers()) {
  const browser = fakeLeftHere(kept);
  const reader = fakeReader(server);
  const store = createMyLogs(true, server, NO_BROWSER_STORE, NO_TABS, reader);
  let next = 900;
  const mover = createMover(store, browser.left, answers, server, reader, () => id(next++));
  const steps: MoveStep[] = [];
  const stop = mover.subscribe(() => steps.push(mover.read()));
  await settle();
  return { mover, store, browser, server, answers, reader, steps, stop };
}

describe("before anybody has answered", () => {
  it("asks with the count and the newest watch day, and has read nothing else", async () => {
    const { mover, browser, server } = await open([log(1), log(2, { watchedOn: "2026-05-09" }), log(3, { watchedOn: undefined })]);

    expect(mover.read()).toEqual({ step: "ask", count: 3, newest: "2026-05-09" });
    expect(browser.counted).toBe(1);
    expect(browser.read).toBe(0);
    expect(browser.removed).toEqual([]);
    expect(server.save).not.toHaveBeenCalled();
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
    expect(first.server.save).not.toHaveBeenCalled();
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
    const { mover, server, browser, answers } = await open(kept);
    await mover.add();

    expect(server.of(TESS)).toEqual(kept);
    expect(mover.read()).toEqual({ step: "moved", added: 2, alreadyThere: 0, cannot: 0, deleting: false, failed: false });
    expect(browser.read).toBe(1);
    expect(browser.removed).toEqual([]);
    expect(browser.kept).toEqual(kept);
    // The second question is still open, so nothing is remembered yet.
    expect(answers.said.size).toBe(0);
  });

  it("says how far it is, a request's worth at a time", async () => {
    const { mover, server, steps } = await open(logs(1, LOG_BATCH_MAX * 2 + 10));
    await mover.add();

    const total = LOG_BATCH_MAX * 2 + 10;
    expect(server.save).toHaveBeenCalledTimes(3);
    const moving = steps.filter((step) => step.step === "moving");
    expect(moving).toContainEqual({ step: "moving", count: total, done: 0, of: total });
    expect(moving).toContainEqual({ step: "moving", count: total, done: LOG_BATCH_MAX, of: total });
    expect(moving).toContainEqual({ step: "moving", count: total, done: LOG_BATCH_MAX * 2, of: total });
    expect(mover.read()).toMatchObject({ step: "moved", added: total });
  });

  it("adds nothing more when it is pressed again", async () => {
    const kept = [log(1), log(2)];
    const first = await open(kept);
    await first.mover.add();
    first.stop();

    // A reload: the second question was never answered, so the first is asked again.
    const again = await open(kept, first.server, first.answers);
    expect(again.mover.read()).toMatchObject({ step: "ask", count: 2 });
    first.server.save.mockClear();
    await again.mover.add();

    expect(first.server.save).not.toHaveBeenCalled();
    expect(first.server.of(TESS)).toEqual(kept);
    expect(again.mover.read()).toEqual({ step: "moved", added: 0, alreadyThere: 2, cannot: 0, deleting: false, failed: false });
  });

  it("stops when the site cannot be reached, says how many were saved, and then sends only what is missing", async () => {
    const kept = logs(1, LOG_BATCH_MAX + 20);
    const { mover, server, browser } = await open(kept);
    // The first request is saved. The site is gone for the second, and back for the reading after it.
    server.save.mockImplementationOnce(async (person, changes) => {
      server.held.set(person, [...changes.added]);
      return { saved: changes.added, notSaved: 0, tryAgain: false, someoneElse: false };
    });
    server.save.mockImplementationOnce(async (_person, changes) => ({ saved: [], notSaved: changes.added.length, tryAgain: true, someoneElse: false }));
    await mover.add();

    expect(mover.read()).toEqual({ step: "stopped", count: kept.length, added: LOG_BATCH_MAX, left: 20 });
    expect(browser.removed).toEqual([]);

    server.save.mockClear();
    await mover.add();
    expect(server.save).toHaveBeenCalledTimes(1);
    expect(server.save.mock.calls[0][1].added).toEqual(kept.slice(LOG_BATCH_MAX));
    expect(server.of(TESS)).toHaveLength(kept.length);
    expect(mover.read()).toEqual({ step: "moved", added: 20, alreadyThere: LOG_BATCH_MAX, cannot: 0, deleting: false, failed: false });
  });

  it("does not ask the second question while anything that can be saved is not", async () => {
    const { mover, server, steps } = await open(logs(1, 3));
    server.save.mockImplementationOnce(async (_person, changes) => ({ saved: [], notSaved: changes.added.length, tryAgain: true, someoneElse: false }));
    await mover.add();

    expect(mover.read()).toEqual({ step: "stopped", count: 3, added: 0, left: 3 });
    expect(steps.some((step) => step.step === "moved")).toBe(false);
  });

  it("keeps the card, and says it stopped, when the account cannot be read after a failed save", async () => {
    const { mover, server, store } = await open(logs(1, 3));
    server.down = true;
    await mover.add();

    expect(store.status()).toBe("failed");
    expect(mover.read()).toEqual({ step: "stopped", count: 3, added: null, left: 3 });

    // "Try again" asks the account again. The question comes back with the answer.
    server.down = false;
    await mover.add();
    await settle();
    expect(mover.read()).toEqual({ step: "ask", count: 3, newest: "2026-03-01" });
  });

  it("counts what the account will never take, leaves it in the browser, and still asks about the rest", async () => {
    const made = log(4, { film: { filmId: "the-orchard", title: "The Orchard" } });
    const { mover, server } = await open([log(1), log(2), log(3), made]);
    server.refused.add(id(2));
    await mover.add();

    expect(server.of(TESS)).toEqual([log(1), log(3)]);
    expect(mover.read()).toEqual({ step: "moved", added: 2, alreadyThere: 0, cannot: 2, deleting: false, failed: false });
  });

  it("asks no second question when nothing is in the account, and does not ask this person again", async () => {
    const { mover, server, answers, browser } = await open([log(1), log(2)]);
    server.refused.add(id(1)).add(id(2));
    await mover.add();

    expect(mover.read()).toEqual({ step: "none-moved", cannot: 2 });
    expect(answers.said.get(TESS)).toBe("moved");
    expect(browser.kept).toHaveLength(2);
  });

  it("says so when the browser could not be read, and sends nothing", async () => {
    const { mover, server, browser } = await open([log(1)]);
    browser.unreadable = true;
    await mover.add();

    expect(mover.read()).toEqual({ step: "unread", count: 1 });
    expect(server.save).not.toHaveBeenCalled();

    browser.unreadable = false;
    await mover.add();
    expect(mover.read()).toMatchObject({ step: "moved", added: 1 });
  });

  it("gives a film an old import kept a new id, and finds it in the account afterwards", async () => {
    const kept = log(1, { id: "kept-1", importId: id(50) });
    const { mover, server } = await open([kept]);
    await mover.add();
    expect(server.of(TESS)).toEqual([{ ...kept, id: id(900) }]);

    await mover.leave();
    expect(mover.read()).toEqual({ step: "none" });
  });
});

describe("“Delete the copy”", () => {
  it("deletes exactly the logs the account holds, asked afresh, and never what could not be added", async () => {
    const made = log(4, { film: { filmId: "the-orchard", title: "The Orchard" } });
    const { mover, server, browser, answers } = await open([log(1), log(2), log(3), made]);
    server.refused.add(id(2));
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
    expect(mover.read()).toEqual({ step: "moved", added: 2, alreadyThere: 0, cannot: 0, deleting: false, failed: true });
    expect(answers.said.size).toBe(0);

    server.down = false;
    await mover.remove();
    expect(browser.kept).toEqual([]);
    expect(mover.read()).toEqual({ step: "deleted", left: 0 });
  });

  it("does not delete a log the account lost in the meantime", async () => {
    const { mover, server, browser } = await open([log(1), log(2)]);
    await mover.add();
    // From another browser, the person removed one of them from their account.
    server.held.set(TESS, [log(1)]);
    await mover.remove();

    expect(browser.kept).toEqual([log(2)]);
    expect(mover.read()).toEqual({ step: "deleted", left: 1 });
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

    expect(mover.read()).toMatchObject({ step: "ask" });
    expect(browser.read).toBe(0);
    expect(browser.removed).toEqual([]);
    expect(server.save).not.toHaveBeenCalled();
  });
});

describe("a second person on the same browser", () => {
  it("is asked their own question, and is shown nothing of what the first person was told", async () => {
    const { mover, server, reader, browser, steps } = await open([log(1), log(2)]);
    await mover.add();
    expect(mover.read()).toMatchObject({ step: "moved", added: 2 });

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

  it("gets none of the first person's logs when she signs in while they are being added", async () => {
    const kept = logs(1, LOG_BATCH_MAX + 5);
    const { mover, server, browser } = await open(kept);
    const first = server.save.getMockImplementation()!;
    server.save.mockImplementationOnce(async (person, changes) => {
      const saved = await first(person, changes);
      // Mara signs in from another tab while the first request is on its way back.
      server.signedIn = MARA;
      return saved;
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
    expect(server.save).not.toHaveBeenCalled();
    expect(mover.read()).toEqual({ step: "ask", count: 1, newest: "2026-03-01" });
  });
});
