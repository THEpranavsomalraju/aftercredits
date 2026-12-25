import { describe, expect, it, vi } from "vitest";
import type { AccountKeeper, AccountLogs, Added, Removed, SavedChanges } from "./account";
import type { LogChanges } from "./changes";
import { NO_LOGS, type MyLog } from "./mine";
import type { Reader } from "./reader";
import { createLogStore, createMyLogs, type LogKeeper, type LogStore, type LogToSave, type OtherTabs } from "./store";
import type { NewLog } from "./wire";

// Every person, film and log here is made up. The server and the browser are fakes.
const everyoneAfterSaving = vi.hoisted(() => vi.fn(async (tmdbId: number) => (void tmdbId, { everyoneScore: 3.9, everyoneFromTmdb: true, ratingCount: 2 })));
vi.mock("./actions", () => ({ checkLog: async () => ({ ok: false, message: "Not used here." }), everyoneAfterSaving }));

const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const MARA = "9a1b2c3d-1111-4222-8333-444455556666";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orbit = { filmId: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019 };

const log = (n: number, more: Partial<MyLog> = {}): MyLog => ({ id: id(n), film: orbit, watchedOn: "2026-03-01", rating: 4, text: "", loggedAt: "2026-12-22T10:00:00.000Z", ...more });

const typed = (n: number, more: Partial<LogToSave> = {}): LogToSave => ({
  id: id(n),
  film: orbit,
  watchedOn: "2026-03-01",
  loggedAt: "2026-12-22T10:00:00.000Z",
  rating: 4,
  text: "  Slow, and right to be.  ",
  versionNote: "",
  where: "",
  watchedWith: "",
  didNotFinish: false,
  onlyMe: false,
  spoilers: false,
  ...more,
});

/** A promise the test settles by hand, for an answer that takes its time. */
function later<Value>() {
  let settle!: (value: Value) => void;
  const promise = new Promise<Value>((resolve) => (settle = resolve));
  return { promise, settle };
}

const none = (): LogChanges => ({ added: [], changed: [], removed: [] });

/** What the keeper answers when the account took everything. */
const allSaved = (saved: MyLog[]): SavedChanges => ({ saved, notSaved: 0, tryAgain: false, someoneElse: false, left: none(), refused: {} });

/** What it answers when the logs in `left` may be saved on another try, and `refused` more never will be. */
const notAllSaved = (saved: MyLog[], left: MyLog[], refused = 0): SavedChanges => ({
  saved,
  notSaved: left.length + refused,
  tryAgain: left.length > 0,
  someoneElse: false,
  left: { ...none(), added: left },
  refused: refused > 0 ? { other: refused } : {},
});

const inAccount = (logs: MyLog[], person = TESS): AccountLogs => ({ keptIn: "account", person, logs });

/** An account that answers each read with the next of `reads`, and repeats the last one. */
function fakeAccount(...reads: (AccountLogs | Promise<AccountLogs>)[]) {
  let read = 0;
  const account = {
    load: vi.fn<AccountKeeper["load"]>(async () => reads[Math.min(read++, reads.length - 1)]),
    add: vi.fn<(person: string, log: NewLog) => Promise<Added>>(),
    change: vi.fn<AccountKeeper["change"]>(),
    remove: vi.fn<AccountKeeper["remove"]>(),
    save: vi.fn<AccountKeeper["save"]>(),
  };
  return account;
}

function fakeTabs() {
  const watchers = new Set<() => void>();
  const tabs: OtherTabs & { announced: number; anotherTabSaved: () => void } = {
    announced: 0,
    watch(onSaved) {
      watchers.add(onSaved);
      return () => watchers.delete(onSaved);
    },
    announce: () => void tabs.announced++,
    anotherTabSaved: () => watchers.forEach((watcher) => watcher()),
  };
  return tabs;
}

/** This browser's sign-in. It says who is signed in when asked, and when the test says a tab was looked at again. */
function fakeReader(first: string | null | "unknown" = TESS) {
  const watchers = new Set<(id: string | null) => void>();
  const reader: Reader & { signedIn: string | null | "unknown"; looked: () => void } = {
    signedIn: first,
    now: async () => reader.signedIn,
    watch(onPerson) {
      watchers.add(onPerson);
      return () => watchers.delete(onPerson);
    },
    looked: () => watchers.forEach((watcher) => reader.signedIn !== "unknown" && watcher(reader.signedIn)),
  };
  return reader;
}

/** A browser that kept `stored`, and counts how often it was opened. */
function fakeBrowser(stored: MyLog[] = []) {
  const browser = { opened: 0, made: 0, store: (): LogStore => NO_STORE };
  const keeper: LogKeeper = {
    load: async () => (browser.opened++, stored),
    save: async () => void browser.opened++,
    watch: () => () => {},
    announce: () => {},
  };
  browser.store = () => (browser.made++, createLogStore(keeper));
  return browser;
}
const NO_STORE = null as unknown as LogStore;

/** Lets every promise that is already on its way finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The store as a screen sees it, once the first answer is in. */
async function open(account: ReturnType<typeof fakeAccount>, browser = fakeBrowser(), hasSignIn = true) {
  const tabs = fakeTabs();
  const reader = fakeReader();
  const store = createMyLogs(hasSignIn, account, browser.store, tabs, hasSignIn ? reader : null);
  const seen = { changes: 0 };
  const stop = store.subscribe(() => seen.changes++);
  await store.ready().catch(() => {});
  return { store, tabs, browser, seen, stop, reader };
}

describe("where the logs are kept", () => {
  it("is this browser on a laptop with no sign-in keys, and nobody is asked", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store } = await open(account, fakeBrowser([log(2)]), false);

    expect(account.load).not.toHaveBeenCalled();
    expect(store.keptIn()).toBe("browser");
    expect(store.status()).toBe("ready");
    expect(store.read()).toEqual([log(2)]);
  });

  it("is this browser when the server says so, and writes go to the browser", async () => {
    const account = fakeAccount({ keptIn: "browser" });
    const { store, browser } = await open(account, fakeBrowser([log(2)]));

    expect(store.keptIn()).toBe("browser");
    expect(store.isReady()).toBe(true);
    expect(store.read()).toEqual([log(2)]);

    store.write([log(2), log(3)]);
    expect(await store.kept()).toBe(true);
    expect(store.read()).toEqual([log(2), log(3)]);
    expect(account.save).not.toHaveBeenCalled();
    expect(browser.made).toBe(1);
  });

  it("is the account when the server says so, and then the browser's own log is never made or opened", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, browser, seen } = await open(account, fakeBrowser([log(2)]));

    expect(store.keptIn()).toBe("account");
    expect(store.status()).toBe("ready");
    expect(store.isReady()).toBe(true);
    expect(store.read()).toEqual([log(1)]);
    expect(seen.changes).toBe(1);

    // Not for a write, an add or another tab either.
    account.save.mockResolvedValue(allSaved([]));
    account.add.mockResolvedValue({ ok: false, reason: "No." });
    store.write([]);
    await store.kept();
    await store.add(typed(5));
    expect(browser.made).toBe(0);
    expect(browser.opened).toBe(0);
  });

  it("hands back the very same list until something changes", async () => {
    const { store } = await open(fakeAccount(inAccount([log(1)])));
    expect(store.read()).toBe(store.read());
    const { store: empty } = await open(fakeAccount(inAccount([])));
    expect(empty.read()).toBe(NO_LOGS);
  });
});

describe("when the server cannot say what the person has logged", () => {
  it("fails, shows no log, takes no write, and is never read as an empty log", async () => {
    const account = fakeAccount("failed");
    const { store } = await open(account);

    expect(store.status()).toBe("failed");
    expect(store.isReady()).toBe(false);
    expect(store.keptIn()).toBeNull();
    expect(store.read()).toBe(NO_LOGS);
    await expect(store.ready()).rejects.toThrow();

    store.write([log(9)]);
    expect(store.read()).toBe(NO_LOGS);
    expect(account.save).not.toHaveBeenCalled();
  });

  it("asks again on retry, and shows what comes back", async () => {
    const account = fakeAccount("failed", inAccount([log(1)]));
    const { store, seen } = await open(account);
    expect(store.status()).toBe("failed");

    store.retry();
    expect(store.status()).toBe("loading");
    await store.ready();
    expect(store.status()).toBe("ready");
    expect(store.read()).toEqual([log(1)]);
    expect(account.load).toHaveBeenCalledTimes(2);
    expect(seen.changes).toBe(3);
  });

  it("asks once more when a log is added, and says the log was not saved when that fails too", async () => {
    const account = fakeAccount("failed");
    const { store } = await open(account);

    expect(await store.add(typed(5))).toEqual({ ok: false, reason: "Your log didn’t load, so this wasn’t saved. Try again." });
    expect(account.load).toHaveBeenCalledTimes(2);
    expect(account.add).not.toHaveBeenCalled();
  });
});

describe("an answer that comes late", () => {
  it("is ignored when everyone stopped listening meanwhile, so the next person never sees it", async () => {
    const slow = later<AccountLogs>();
    const account = fakeAccount(slow.promise, inAccount([log(2)], MARA));
    const tabs = fakeTabs();
    const store = createMyLogs(true, account, fakeBrowser().store, tabs, fakeReader());

    // Tess opens a page and leaves before her logs arrive. Then Mara signs in on the same page.
    const stop = store.subscribe(() => {});
    stop();
    store.subscribe(() => {});
    await store.ready();
    expect(store.read()).toEqual([log(2)]);

    slow.settle(inAccount([log(1)]));
    await settle();
    expect(store.read()).toEqual([log(2)]);
  });

  it("is forgotten with everything else when the last screen stops listening", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(2)], MARA));
    const { store, stop } = await open(account);
    expect(store.read()).toEqual([log(1)]);

    stop();
    expect(store.read()).toBe(NO_LOGS);
    expect(store.isReady()).toBe(false);
    expect(store.keptIn()).toBeNull();

    store.subscribe(() => {});
    await store.ready();
    expect(store.read()).toEqual([log(2)]);

    // A write goes in as the person the newest answer named.
    account.save.mockResolvedValue(allSaved([]));
    store.write([]);
    await store.kept();
    expect(account.save).toHaveBeenCalledWith(MARA, expect.anything(), expect.any(Function));
  });
});

describe("writing to the account", () => {
  it("shows the change at once, sends only what changed, and swaps in the rows the server saved", async () => {
    const account = fakeAccount(inAccount([log(1), log(2)]));
    const { store, tabs } = await open(account);
    const answer = later<SavedChanges>();
    account.save.mockReturnValueOnce(answer.promise);

    const [one, two] = store.read();
    const changed = { ...two, rating: 2 };
    const added = log(3, { text: "New." });
    store.write([one, changed, added]);

    // On screen before the server has answered, and marked as still on its way.
    expect(store.read()).toEqual([one, changed, added]);
    expect(store.isSaving()).toBe(true);
    await settle();
    expect(account.save).toHaveBeenCalledWith(TESS, { added: [added], changed: [{ from: two, to: changed }], removed: [] }, expect.any(Function));

    const savedAdded = { ...added, film: { ...orbit, director: "Ines Varga" } };
    answer.settle(allSaved([changed, savedAdded]));
    expect(await store.kept()).toBe(true);
    expect(store.read()).toEqual([one, changed, savedAdded]);
    expect(store.read()[2]).toBe(savedAdded);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(1);
    expect(account.load).toHaveBeenCalledTimes(1);
  });

  it("sends nothing when the list is the same logs", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store } = await open(account);
    store.write([...store.read()]);
    expect(await store.kept()).toBe(true);
    expect(account.save).not.toHaveBeenCalled();
  });

  it("goes back to what the account really holds when a write is not all saved, and says it was not kept", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1), log(2)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce(notAllSaved([log(2)], [log(3)]));

    store.write([...store.read(), log(2), log(3)]);
    expect(store.read()).toHaveLength(3);

    expect(await store.kept()).toBe(false);
    // The one that was saved stays. The one that was not is no longer shown.
    expect(store.read()).toEqual([log(1), log(2)]);
    expect(account.load).toHaveBeenCalledTimes(2);

    // A later write that the server takes is kept again.
    account.save.mockResolvedValueOnce(allSaved([log(4)]));
    store.write([...store.read(), log(4)]);
    expect(await store.kept()).toBe(true);
  });

  it("drops a write that was waiting behind one that failed, because it was made on logs that were never saved", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce(notAllSaved([], [log(2)]));

    store.write([...store.read(), log(2)]);
    store.write([...store.read(), log(3)]);
    expect(await store.kept()).toBe(false);
    expect(account.save).toHaveBeenCalledTimes(1);
    expect(store.read()).toEqual([log(1)]);
  });

  it("shows no log at all, as failed, when the account cannot be read again after a failed write", async () => {
    const account = fakeAccount(inAccount([log(1)]), "failed", inAccount([log(1)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce(notAllSaved([], [log(2)]));

    store.write([...store.read(), log(2)]);
    expect(await store.kept()).toBe(false);
    expect(store.status()).toBe("failed");
    expect(store.read()).toBe(NO_LOGS);

    store.retry();
    await store.ready();
    expect(store.read()).toEqual([log(1)]);
  });
});

describe("adding one log to the account", () => {
  it("shows it at once, sends it checked, and swaps in the row the server saved", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, tabs } = await open(account);
    const answer = later<Added>();
    account.add.mockReturnValueOnce(answer.promise);

    const adding = store.add(typed(5, { where: " Prism Cinema ", onlyMe: true }));
    await settle();
    // Behind the window at once: trimmed, and with a choice that is "no" left out.
    expect(store.read()).toEqual([log(1), { id: id(5), film: orbit, watchedOn: "2026-03-01", loggedAt: "2026-12-22T10:00:00.000Z", rating: 4, text: "Slow, and right to be.", where: "Prism Cinema", onlyMe: true }]);
    expect(store.isSaving()).toBe(true);
    expect(account.add).toHaveBeenCalledWith(TESS, expect.objectContaining({ id: id(5), tmdbId: 27205, watchedOn: "2026-03-01", text: "Slow, and right to be.", where: "Prism Cinema", onlyMe: true, unpublished: false }));

    const saved = log(5, { text: "Slow, and right to be.", where: "Prism Cinema", onlyMe: true, loggedAt: "2026-12-22T10:00:01.000Z" });
    answer.settle({ ok: true, log: saved });
    // The window shows the number the film's page shows, and the rating counts, private or not.
    expect(await adding).toEqual({ ok: true, log: saved, shown: { everyoneScore: 3.9, everyoneFromTmdb: true, ratingCount: 2, counted: true, scored: true } });
    expect(everyoneAfterSaving).toHaveBeenCalledWith(27205);
    expect(store.read()).toEqual([log(1), saved]);
    expect(store.read()[1]).toBe(saved);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(1);
  });

  it("asks for no score for a film they did not rate, and says a film they did not finish does not count", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    everyoneAfterSaving.mockClear();

    const unrated = log(6, { didNotFinish: true });
    delete unrated.rating;
    account.add.mockResolvedValueOnce({ ok: true, log: unrated });
    const stopped = await store.add(typed(6, { rating: undefined, didNotFinish: true }));
    expect(stopped).toMatchObject({ ok: true, shown: { everyoneScore: null, counted: false, scored: true } });
    expect(everyoneAfterSaving).not.toHaveBeenCalled();

    account.add.mockResolvedValueOnce({ ok: true, log: log(7, { didNotFinish: true }) });
    const ratedHalf = await store.add(typed(7, { didNotFinish: true }));
    expect(ratedHalf).toMatchObject({ ok: true, shown: { everyoneScore: 3.9, counted: false, scored: true } });
  });

  it("still says the log is saved when the film's score could not be had", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    everyoneAfterSaving.mockRejectedValueOnce(new Error("No answer."));
    account.add.mockResolvedValueOnce({ ok: true, log: log(8) });
    expect(await store.add(typed(8))).toEqual({ ok: true, log: log(8), shown: { everyoneScore: null, everyoneFromTmdb: false, ratingCount: 0, counted: true, scored: true } });
  });

  it("takes it back out when the server refuses, and gives the reason", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, tabs } = await open(account);
    account.add.mockResolvedValueOnce({ ok: false, reason: "That film wasn’t found. Pick it again." });

    expect(await store.add(typed(5))).toEqual({ ok: false, reason: "That film wasn’t found. Pick it again." });
    expect(store.read()).toEqual([log(1)]);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(0);
  });

  it("leaves the one empty list when the only log is taken back", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    account.add.mockResolvedValueOnce({ ok: false, reason: "No." });
    await store.add(typed(5));
    expect(store.read()).toBe(NO_LOGS);
  });

  it("sends nothing when a rule is broken, and gives the rule's own line", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, seen } = await open(account);
    const before = seen.changes;

    expect(await store.add(typed(5, { rating: undefined }))).toEqual({ ok: false, reason: "Pick a rating." });
    expect(await store.add(typed(5, { watchedOn: "2999-01-01" }))).toEqual({ ok: false, reason: "Pick a date that isn’t in the future." });
    // A rule with no line of its own never shows Zod's words.
    expect(await store.add(typed(5, { id: "not-an-id" }))).toEqual({ ok: false, reason: "That log wasn’t saved. Check it and try again." });
    expect(account.add).not.toHaveBeenCalled();
    expect(store.read()).toEqual([log(1)]);
    expect(seen.changes).toBe(before);
  });

  it("says so for a made-up film, which the account cannot point at", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    const outcome = await store.add(typed(5, { film: { filmId: "pears", title: "Pears", year: 2021 } }));
    expect(outcome).toEqual({ ok: false, reason: expect.stringContaining("made-up films") });
    expect(account.add).not.toHaveBeenCalled();
  });

  it("still has the saved log when the account was read again while it was on its way", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1)]));
    const { store } = await open(account);
    const answer = later<Added>();
    account.add.mockReturnValueOnce(answer.promise);
    account.save.mockResolvedValueOnce(notAllSaved([], [log(2)]));

    const adding = store.add(typed(5));
    await settle();
    // A write fails meanwhile, so the account is read again, a moment before it has the new log.
    store.write([...store.read(), log(2)]);
    await store.kept();
    expect(store.read()).toEqual([log(1)]);

    answer.settle({ ok: true, log: log(5) });
    await adding;
    expect(store.read()).toEqual([log(1), log(5)]);
  });
});

describe("another tab", () => {
  it("saving makes this one read the account again", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1), log(2)]));
    const { store, tabs, seen } = await open(account);

    tabs.anotherTabSaved();
    await settle();
    expect(store.read()).toEqual([log(1), log(2)]);
    expect(seen.changes).toBe(2);
  });

  it("leaves this tab's logs as they are when the reading again fails", async () => {
    const account = fakeAccount(inAccount([log(1)]), "failed");
    const { store, tabs } = await open(account);

    tabs.anotherTabSaved();
    await settle();
    expect(store.status()).toBe("ready");
    expect(store.read()).toEqual([log(1)]);
  });

  it("is caught up with only once this tab's own write is done, so that write is not undone by an older read", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1), log(2), log(3)]));
    const { store, tabs } = await open(account);
    const answer = later<SavedChanges>();
    account.save.mockReturnValueOnce(answer.promise);

    store.write([...store.read(), log(2)]);
    tabs.anotherTabSaved();
    await settle();
    expect(account.load).toHaveBeenCalledTimes(1);

    answer.settle(allSaved([log(2)]));
    await store.kept();
    await settle();
    expect(account.load).toHaveBeenCalledTimes(2);
    expect(store.read()).toEqual([log(1), log(2), log(3)]);
  });

  it("is not watched once everyone stopped listening", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { tabs, stop } = await open(account);
    stop();
    tabs.anotherTabSaved();
    await settle();
    expect(account.load).toHaveBeenCalledTimes(1);
  });
});

describe("a log saved while the account is being read", () => {
  it("is still shown when it started and finished during another tab's read", async () => {
    const slow = later<AccountLogs>();
    const account = fakeAccount(inAccount([log(1)]), slow.promise, inAccount([log(1), log(2), log(5)]));
    const { store, tabs } = await open(account);
    account.add.mockResolvedValueOnce({ ok: true, log: log(5) });

    // Another tab saved log 2. This tab starts reading, and the first pages come back without log 5.
    tabs.anotherTabSaved();
    expect((await store.add(typed(5))).ok).toBe(true);
    expect(store.isSaving()).toBe(false);
    expect(store.read()).toEqual([log(1), log(5)]);

    slow.settle(inAccount([log(1), log(2)]));
    await settle();
    // The older answer is not shown in place of the saved log. The account is read once more.
    expect(account.load).toHaveBeenCalledTimes(3);
    expect(store.read()).toEqual([log(1), log(2), log(5)]);
  });

  it("is still shown when a write started and finished during that read", async () => {
    const slow = later<AccountLogs>();
    const account = fakeAccount(inAccount([log(1)]), slow.promise, inAccount([log(1), log(2), log(3)]));
    const { store, tabs } = await open(account);
    account.save.mockResolvedValueOnce(allSaved([log(3)]));

    tabs.anotherTabSaved();
    store.write([...store.read(), log(3)]);
    expect(await store.kept()).toBe(true);
    await settle();

    slow.settle(inAccount([log(1), log(2)]));
    await settle();
    expect(store.read()).toEqual([log(1), log(2), log(3)]);
  });
});

describe("another person signs in on this browser", () => {
  it("forgets the logs at once, and reads the logs of whoever is signed in now", async () => {
    const maras = later<AccountLogs>();
    const account = fakeAccount(inAccount([log(1)]), maras.promise);
    const { store, reader, seen } = await open(account);
    expect(store.person()).toBe(TESS);

    // Mara signed in from another tab, and this tab is looked at again.
    reader.signedIn = MARA;
    reader.looked();
    // Before the server has said anything, nothing of Tess's is on screen.
    expect(store.read()).toBe(NO_LOGS);
    expect(store.isReady()).toBe(false);
    expect(store.status()).toBe("loading");
    expect(store.person()).toBeNull();
    expect(seen.changes).toBe(2);

    maras.settle(inAccount([log(7)], MARA));
    await settle();
    expect(store.read()).toEqual([log(7)]);
    expect(store.person()).toBe(MARA);

    // Her own writes go out under her name.
    account.save.mockResolvedValueOnce(allSaved([]));
    store.write([]);
    await store.kept();
    expect(account.save).toHaveBeenCalledWith(MARA, { added: [], changed: [], removed: [id(7)] }, expect.any(Function));
  });

  it("forgets the logs when the person signs out, and shows nothing when nobody's log can be read", async () => {
    const account = fakeAccount(inAccount([log(1)]), "failed");
    const { store, reader } = await open(account);

    reader.signedIn = null;
    reader.looked();
    expect(store.read()).toBe(NO_LOGS);
    await settle();
    expect(store.status()).toBe("failed");
    expect(store.read()).toBe(NO_LOGS);
  });

  it("reads nothing again while the same person is signed in", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, reader } = await open(account);
    reader.looked();
    reader.looked();
    await settle();
    expect(account.load).toHaveBeenCalledTimes(1);
    expect(store.read()).toEqual([log(1)]);
  });

  it("reads again once, not on every look, when the sign-in never agrees with the server", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, reader } = await open(account);
    reader.signedIn = null;
    reader.looked();
    await settle();
    reader.looked();
    reader.looked();
    await settle();
    expect(account.load).toHaveBeenCalledTimes(2);
    expect(store.read()).toEqual([log(1)]);
  });

  it("shows none of the first person's logs between a write the server refuses as someone else's and the next read", async () => {
    const maras = later<AccountLogs>();
    const account = fakeAccount(inAccount([log(1)]), maras.promise);
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([], [], 1), someoneElse: true });

    store.write([...store.read(), log(2)]);
    expect(await store.outcome()).toMatchObject({ kept: false, notSaved: 1, tryAgain: false, left: none() });
    expect(store.read()).toBe(NO_LOGS);
    expect(store.isReady()).toBe(false);

    maras.settle(inAccount([log(7)], MARA));
    await settle();
    expect(store.read()).toEqual([log(7)]);
  });

  it("shows none of the first person's logs after a new log is refused as someone else's", async () => {
    const maras = later<AccountLogs>();
    const account = fakeAccount(inAccount([log(1)]), maras.promise);
    const { store } = await open(account);
    account.add.mockResolvedValueOnce({ ok: false, reason: "Someone else.", someoneElse: true });

    expect(await store.add(typed(5))).toEqual({ ok: false, reason: "Someone else." });
    expect(store.read()).toBe(NO_LOGS);
    maras.settle(inAccount([log(7)], MARA));
    await settle();
    expect(store.read()).toEqual([log(7)]);
  });

  it("says the logs are not theirs any more when asked, as the download asks before it writes a file", async () => {
    const maras = later<AccountLogs>();
    const account = fakeAccount(inAccount([log(1)]), maras.promise);
    const { store, reader } = await open(account);
    expect(await store.stillTheirs()).toBe(true);

    reader.signedIn = "unknown";
    expect(await store.stillTheirs()).toBe(true);

    reader.signedIn = MARA;
    expect(await store.stillTheirs()).toBe(false);
    expect(store.read()).toBe(NO_LOGS);
    maras.settle(inAccount([log(7)], MARA));
    await settle();
    expect(store.read()).toEqual([log(7)]);
    expect(await store.stillTheirs()).toBe(true);
  });
});

describe("what came of a write", () => {
  it("says how many logs the account did not take, and whether writing again may help", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1), log(2)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce(notAllSaved([log(2)], [], 3));

    store.write([...store.read(), log(2), log(3)]);
    expect(await store.outcome()).toEqual({ kept: false, notSaved: 3, tryAgain: false, total: 2, left: none(), refused: { other: 3 } });
    expect(store.read()).toEqual([log(1), log(2)]);
  });

  it("hands back the logs that may be saved on another try, so that writing them again sends only those", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1), log(2)]), inAccount([log(1), log(2), log(3), log(4)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([log(2)], [log(3), log(4)], 1), refused: { "film-not-found": 1 } });

    store.write([...store.read(), log(2), log(3), log(4), log(5)]);
    const outcome = await store.outcome();
    expect(outcome).toEqual({ kept: false, notSaved: 3, tryAgain: true, total: 4, left: { ...none(), added: [log(3), log(4)] }, refused: { "film-not-found": 1 } });

    // Trying again: the logs that were left are laid over what the account holds, and only they are sent.
    account.save.mockResolvedValueOnce(allSaved([log(3), log(4)]));
    store.write([...store.read(), ...outcome.left.added]);
    expect(await store.outcome()).toMatchObject({ kept: true, notSaved: 0, total: 2 });
    expect(account.save).toHaveBeenLastCalledWith(TESS, { ...none(), added: [log(3), log(4)] }, expect.any(Function));
    expect(store.read().map((one) => one.id)).toEqual([id(1), id(2), id(3), id(4)]);
  });

  it("does not count as not saved a log whose answer was lost but which the account holds", async () => {
    // The second request got no answer, and yet the account, read again, has its logs.
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1), log(2), log(3)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce(notAllSaved([log(2)], [log(3)]));

    store.write([...store.read(), log(2), log(3)]);
    expect(await store.outcome()).toEqual({ kept: true, notSaved: 0, tryAgain: false, total: 2, left: none(), refused: {} });
    expect(store.read()).toEqual([log(1), log(2), log(3)]);
  });

  it("does not count as not saved a change whose answer was lost but which the account shows", async () => {
    const changed = log(1, { rating: 2 });
    const account = fakeAccount(inAccount([log(1)]), inAccount([changed]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([], []), notSaved: 1, tryAgain: true, left: { ...none(), changed: [{ from: log(1), to: changed }] } });

    store.write([changed]);
    expect(await store.outcome()).toEqual({ kept: true, notSaved: 0, tryAgain: false, total: 1, left: none(), refused: {} });
  });

  it("counts a change to a log that is gone from the account as refused for good, never as saved or as left", async () => {
    const changed = log(1, { rating: 2 });
    // Read again, the account no longer holds the log: another tab removed it.
    const account = fakeAccount(inAccount([log(1)]), inAccount([]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([], []), notSaved: 1, tryAgain: true, left: { ...none(), changed: [{ from: log(1), to: changed }] } });

    store.write([changed]);
    expect(await store.outcome()).toEqual({ kept: false, notSaved: 1, tryAgain: false, total: 1, left: none(), refused: { other: 1 } });
    // What is on screen is the account as it was read again.
    expect(store.read()).toEqual([]);
  });

  it("says so when the server found another person signed in, and when a write was never sent", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([], MARA));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([], [], 2), someoneElse: true });
    store.write([...store.read(), log(2), log(3)]);
    expect(await store.outcome()).toMatchObject({ kept: false, someoneElse: true, dropped: true, notSaved: 2, left: none() });
  });

  it("marks a write as dropped when it waited behind one that failed, so nobody counts its logs as saved", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce(notAllSaved([], [log(2)]));
    store.write([...store.read(), log(2)]);
    store.write([...store.read(), log(3)]);
    expect(await store.outcome()).toMatchObject({ kept: false, dropped: true, notSaved: 0, left: none() });
    expect(account.save).toHaveBeenCalledTimes(1);
  });

  it("passes on that the server asked for a pause, with what is left to send", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(1)]));
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([], [log(2)]), askedToWaitMs: 300_000 });
    store.write([...store.read(), log(2)]);
    expect(await store.outcome()).toMatchObject({ kept: false, tryAgain: true, askedToWaitMs: 300_000, left: { ...none(), added: [log(2)] } });
  });

  it("still holds everything that was left when the account cannot be read again, so nothing is called done", async () => {
    // An undo: two logs to remove, neither confirmed, and then the account does not answer.
    const account = fakeAccount(inAccount([log(1), log(2)]), "failed");
    const { store } = await open(account);
    account.save.mockResolvedValueOnce({ ...notAllSaved([], []), notSaved: 2, tryAgain: true, left: { ...none(), removed: [id(1), id(2)] } });

    store.write([]);
    expect(await store.outcome()).toMatchObject({ kept: false, notSaved: 2, tryAgain: true, left: { ...none(), removed: [id(1), id(2)] } });
    expect(store.status()).toBe("failed");
  });

  it("is kept, with nothing left out, where the browser keeps the log", async () => {
    const { store } = await open(fakeAccount({ keptIn: "browser" }));
    store.write([log(1)]);
    expect(await store.outcome()).toEqual({ kept: true, notSaved: 0, tryAgain: false, total: 0, left: none(), refused: {} });
    expect(store.person()).toBeNull();
    expect(await store.stillTheirs()).toBe(true);
  });
});

describe("how far a write to the account has got", () => {
  it("is nothing until a write is on its way, then what the keeper says, then nothing again", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, seen } = await open(account);
    const answer = later<SavedChanges>();
    let tellProgress: Parameters<AccountKeeper["save"]>[2];
    account.save.mockImplementationOnce((_person, _changes, onProgress) => {
      tellProgress = onProgress;
      return answer.promise;
    });
    expect(store.progress()).toBeNull();

    store.write([...store.read(), log(2), log(3)]);
    await settle();
    expect(store.progress()).toEqual({ done: 0, total: 2 });
    // The very same object until it changes, so a screen that reads it is not drawn again for nothing.
    expect(store.progress()).toBe(store.progress());

    const before = seen.changes;
    tellProgress?.({ done: 1, total: 2 });
    expect(store.progress()).toEqual({ done: 1, total: 2 });
    expect(seen.changes).toBe(before + 1);

    answer.settle(allSaved([log(2), log(3)]));
    expect(await store.kept()).toBe(true);
    expect(store.progress()).toBeNull();
  });

  it("is never said where the browser keeps the log", async () => {
    const { store } = await open(fakeAccount({ keptIn: "browser" }));
    store.write([log(1)]);
    expect(store.progress()).toBeNull();
  });
});

describe("writing a review on a log the account holds", () => {
  const words = { text: "  It wants you to wait with her.  ", spoilers: true, onlyMe: false };

  it("shows the words at once, sends them checked to the one log, and swaps in the row the server saved", async () => {
    const account = fakeAccount(inAccount([log(1), log(2)]));
    const { store, tabs } = await open(account);
    const answer = later<Added>();
    account.change.mockReturnValueOnce(answer.promise);

    const writing = store.writeReview(id(2), words);
    await settle();
    expect(store.read()).toEqual([log(1), log(2, { text: "It wants you to wait with her.", spoilers: true })]);
    expect(store.isSaving()).toBe(true);
    expect(account.change).toHaveBeenCalledWith(TESS, id(2), { text: "It wants you to wait with her.", spoilers: true, onlyMe: false });
    // A review goes to the one log's own route, which has it checked. Nothing goes in a batch.
    expect(account.save).not.toHaveBeenCalled();
    expect(account.add).not.toHaveBeenCalled();

    const saved = log(2, { text: "It wants you to wait with her.", spoilers: true, loggedAt: "2026-12-22T10:00:01.000Z" });
    answer.settle({ ok: true, log: saved });
    expect(await writing).toEqual({ ok: true, log: saved });
    expect(store.read()[1]).toBe(saved);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(1);
  });

  it("covers nothing when nothing is written, and keeps a private one private", async () => {
    const account = fakeAccount(inAccount([log(1, { text: "Before.", spoilers: true })]));
    const { store } = await open(account);
    account.change.mockImplementation(async (_person, _id, change) => ({ ok: true, log: log(1, { text: change.text, ...(change.onlyMe && { onlyMe: true as const }) }) }));

    await store.writeReview(id(1), { text: "   ", spoilers: true, onlyMe: true });
    expect(account.change).toHaveBeenCalledWith(TESS, id(1), { text: "", spoilers: false, onlyMe: true });
    expect(store.read()).toEqual([log(1, { text: "", onlyMe: true })]);
  });

  it("waits for a log that is still on its way to the account", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    const batch = later<SavedChanges>();
    account.save.mockReturnValueOnce(batch.promise);
    account.change.mockResolvedValueOnce({ ok: true, log: log(3, { text: "Now with words." }) });

    store.write([log(3)]);
    const writing = store.writeReview(id(3), { text: "Now with words.", spoilers: false, onlyMe: false });
    await settle();
    expect(account.change).not.toHaveBeenCalled();

    batch.settle(allSaved([log(3)]));
    expect(await writing).toEqual({ ok: true, log: log(3, { text: "Now with words." }) });
    expect(store.read()).toEqual([log(3, { text: "Now with words." })]);
  });

  it("puts the log back as it was when the server refuses, and gives the server's line", async () => {
    const account = fakeAccount(inAccount([log(1, { text: "Before." })]));
    const { store, tabs } = await open(account);
    account.change.mockResolvedValueOnce({ ok: false, reason: "Slow down. Try again in a minute." });

    expect(await store.writeReview(id(1), words)).toEqual({ ok: false, reason: "Slow down. Try again in a minute." });
    expect(store.read()).toEqual([log(1, { text: "Before." })]);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(0);
  });

  it("sends nothing for words that are too long, or for a log it does not have", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store } = await open(account);

    const long = await store.writeReview(id(1), { text: "a".repeat(10_001), spoilers: false, onlyMe: false });
    expect(long).toEqual({ ok: false, reason: "A review can be at most 10000 characters." });
    expect(await store.writeReview(id(9), words)).toEqual({ ok: false, reason: "Your review didn’t save. Try again." });
    expect(account.change).not.toHaveBeenCalled();
    expect(store.read()).toEqual([log(1)]);
  });

  it("reads the next person's logs when the server says someone else is signed in", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(7)], MARA));
    const { store } = await open(account);
    account.change.mockResolvedValueOnce({ ok: false, reason: "Someone else is signed in.", someoneElse: true });

    expect((await store.writeReview(id(1), words)).ok).toBe(false);
    await settle();
    expect(store.read()).toEqual([log(7)]);
    expect(store.person()).toBe(MARA);
  });

  it("is kept by the browser where the browser keeps the log", async () => {
    const account = fakeAccount({ keptIn: "browser" });
    const { store } = await open(account, fakeBrowser([log(1)]));

    expect(await store.writeReview(id(1), words)).toEqual({ ok: true, log: log(1, { text: "It wants you to wait with her.", spoilers: true }) });
    expect(account.change).not.toHaveBeenCalled();
    expect(store.read()).toEqual([log(1, { text: "It wants you to wait with her.", spoilers: true })]);
  });
});

describe("changing one log the account holds", () => {
  it("leaves the log as it reads until the account has saved the change, then swaps in the saved row", async () => {
    const account = fakeAccount(inAccount([log(1), log(2)]));
    const { store, tabs } = await open(account);
    const answer = later<Added>();
    account.change.mockReturnValueOnce(answer.promise);

    const editing = store.edit(id(2), { rating: 2.5, watchedOn: "2026-02-27" });
    await settle();
    // Nothing is shown that the account does not hold yet, so there is nothing to take back.
    expect(store.read()).toEqual([log(1), log(2)]);
    expect(store.isSaving()).toBe(true);
    expect(account.change).toHaveBeenCalledWith(TESS, id(2), { rating: 2.5, watchedOn: "2026-02-27" });
    // A change goes to the one log's own route, which has the review checked. Nothing goes in a batch.
    expect(account.save).not.toHaveBeenCalled();

    const saved = log(2, { rating: 2.5, watchedOn: "2026-02-27", edited: true });
    answer.settle({ ok: true, log: saved });
    expect(await editing).toEqual({ ok: true, log: saved });
    expect(store.read()).toEqual([log(1), saved]);
    expect(store.read()[0]).toEqual(log(1));
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(1);
  });

  it("leaves the log as it was when the account refuses or does not answer, and gives the line", async () => {
    const account = fakeAccount(inAccount([log(1, { text: "Before." })]));
    const { store, tabs } = await open(account);
    account.change.mockResolvedValueOnce({ ok: false, reason: "The site didn’t answer, so this may not be saved. Check your connection and try again." });

    expect(await store.edit(id(1), { text: "After." })).toEqual({ ok: false, reason: "The site didn’t answer, so this may not be saved. Check your connection and try again." });
    expect(store.read()).toEqual([log(1, { text: "Before." })]);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(0);
  });

  it("sends nothing for a change that breaks a rule, or for a log it does not have", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store } = await open(account);

    expect(await store.edit(id(1), { rating: null })).toEqual({ ok: false, reason: "Pick a rating." });
    expect(await store.edit(id(1), { watchedOn: null })).toEqual({ ok: false, reason: "Pick a date." });
    expect(await store.edit(id(1), { watchedOn: "2999-01-01" })).toEqual({ ok: false, reason: "Pick a date that isn’t in the future." });
    expect(await store.edit(id(1), { text: "a".repeat(10_001) })).toEqual({ ok: false, reason: "A review can be at most 10000 characters." });
    expect(await store.edit(id(9), { rating: 1 })).toEqual({ ok: false, reason: "Your changes didn’t save. Try again." });
    expect(account.change).not.toHaveBeenCalled();
    expect(store.read()).toEqual([log(1)]);
  });

  it("waits for a log that is still on its way to the account", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    const batch = later<SavedChanges>();
    account.save.mockReturnValueOnce(batch.promise);
    account.change.mockResolvedValueOnce({ ok: true, log: log(3, { rating: 1 }) });

    store.write([log(3)]);
    const editing = store.edit(id(3), { rating: 1 });
    await settle();
    expect(account.change).not.toHaveBeenCalled();

    batch.settle(allSaved([log(3)]));
    expect(await editing).toEqual({ ok: true, log: log(3, { rating: 1 }) });
    expect(store.read()).toEqual([log(3, { rating: 1 })]);
  });

  it("reads the next person's logs when the server says someone else is signed in", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(7)], MARA));
    const { store } = await open(account);
    account.change.mockResolvedValueOnce({ ok: false, reason: "Someone else is signed in.", someoneElse: true });

    expect((await store.edit(id(1), { rating: 1 })).ok).toBe(false);
    await settle();
    expect(store.read()).toEqual([log(7)]);
  });

  it("is kept by the browser where the browser keeps the log, with the details sorted from the line", async () => {
    const account = fakeAccount({ keptIn: "browser" });
    const { store } = await open(account, fakeBrowser([log(1), log(2)]));

    const edited = log(1, { rating: 3, detailsLine: "on 35mm at the Prism", howWatched: "35mm", where: "the Prism" });
    expect(await store.edit(id(1), { rating: 3, detailsLine: "on 35mm at the Prism" })).toEqual({ ok: true, log: edited });
    expect(account.change).not.toHaveBeenCalled();
    expect(store.read()).toEqual([edited, log(2)]);
    expect(await store.edit(id(1), { rating: null })).toEqual({ ok: false, reason: "Pick a rating." });
  });
});

describe("removing one log the account holds", () => {
  it("keeps the log on screen until the account says it is gone, and then takes it off", async () => {
    const account = fakeAccount(inAccount([log(1), log(2)]));
    const { store, tabs } = await open(account);
    const answer = later<Removed>();
    account.remove.mockReturnValueOnce(answer.promise);

    const removing = store.remove(id(1));
    await settle();
    expect(store.read()).toEqual([log(1), log(2)]);
    expect(store.isSaving()).toBe(true);
    expect(account.remove).toHaveBeenCalledWith(TESS, id(1));
    expect(account.save).not.toHaveBeenCalled();

    answer.settle({ ok: true });
    expect(await removing).toEqual({ ok: true });
    expect(store.read()).toEqual([log(2)]);
    expect(store.isSaving()).toBe(false);
    expect(tabs.announced).toBe(1);
  });

  it("leaves the log where it is when the account refuses or does not answer, and gives the line", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store, tabs } = await open(account);
    account.remove.mockResolvedValueOnce({ ok: false, reason: "Slow down. Try again in a minute." });

    expect(await store.remove(id(1))).toEqual({ ok: false, reason: "Slow down. Try again in a minute." });
    expect(store.read()).toEqual([log(1)]);
    expect(tabs.announced).toBe(0);
  });

  it("empties the log when the last one goes, and asks nothing for a log that is not there", async () => {
    const account = fakeAccount(inAccount([log(1)]));
    const { store } = await open(account);
    account.remove.mockResolvedValue({ ok: true });

    expect(await store.remove(id(9))).toEqual({ ok: true });
    expect(account.remove).not.toHaveBeenCalled();
    expect(await store.remove(id(1))).toEqual({ ok: true });
    expect(store.read()).toBe(NO_LOGS);
  });

  it("waits for a write that is still on its way, so the log is in the account before it is removed", async () => {
    const account = fakeAccount(inAccount([]));
    const { store } = await open(account);
    const batch = later<SavedChanges>();
    account.save.mockReturnValueOnce(batch.promise);
    account.remove.mockResolvedValueOnce({ ok: true });

    store.write([log(3)]);
    const removing = store.remove(id(3));
    await settle();
    expect(account.remove).not.toHaveBeenCalled();
    batch.settle(allSaved([log(3)]));
    expect(await removing).toEqual({ ok: true });
    expect(store.read()).toBe(NO_LOGS);
  });

  it("reads the next person's logs when the server says someone else is signed in", async () => {
    const account = fakeAccount(inAccount([log(1)]), inAccount([log(7)], MARA));
    const { store } = await open(account);
    account.remove.mockResolvedValueOnce({ ok: false, reason: "Someone else is signed in.", someoneElse: true });

    expect((await store.remove(id(1))).ok).toBe(false);
    await settle();
    expect(store.read()).toEqual([log(7)]);
  });

  it("is taken out of the browser's own log where the browser keeps it", async () => {
    const account = fakeAccount({ keptIn: "browser" });
    const { store } = await open(account, fakeBrowser([log(1), log(2)]));

    expect(await store.remove(id(1))).toEqual({ ok: true });
    expect(account.remove).not.toHaveBeenCalled();
    expect(store.read()).toEqual([log(2)]);
  });
});
