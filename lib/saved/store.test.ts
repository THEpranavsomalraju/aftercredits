import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountValue, Sent } from "@/lib/account-store";
import type { SavedFilm } from "./model";
import { createMySaved, createSavedStore, forgetSavedFilm, NOTHING_SAVED, SAVED_KEY } from "./store";

const orbit: SavedFilm = { filmId: "orbit", savedAt: "2026-01-01T10:00:00.000Z", title: "Orbit", inCatalogue: true };
const motel: SavedFilm = { filmId: "motel", savedAt: "2026-01-02T10:00:00.000Z", title: "Motel", inCatalogue: true };
/** Films as an account holds them: known by their TMDB ids. */
const stalker: SavedFilm = { filmId: "tmdb-1398", tmdbId: 1398, savedAt: "2026-01-03T10:00:00.000Z", title: "Stalker", inCatalogue: true };
const solaris: SavedFilm = { filmId: "tmdb-593", tmdbId: 593, savedAt: "2026-01-04T10:00:00.000Z", title: "Solaris", inCatalogue: true };
const TESS = "11111111-1111-4111-8111-111111111111";

/** Stands in for the browser: its storage, and the event another tab's change sends. */
function browser(kept?: string) {
  const items = new Map<string, string>(kept === undefined ? [] : [[SAVED_KEY, kept]]);
  const storageListeners = new Set<(event: { key: string | null }) => void>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  vi.stubGlobal("window", {
    addEventListener: (_: string, listener: (event: { key: string | null }) => void) => storageListeners.add(listener),
    removeEventListener: (_: string, listener: (event: { key: string | null }) => void) => storageListeners.delete(listener),
  });
  return {
    items,
    storageListeners,
    /** What happens in this tab when another tab writes. */
    otherTabWrites(key: string, value: string) {
      items.set(key, value);
      for (const listener of storageListeners) listener({ key });
    },
  };
}

/** A browser whose storage throws on every use, as some private windows do. */
function browserWithoutStorage() {
  const refuse = () => {
    throw new Error("Storage is turned off.");
  };
  vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
}

afterEach(() => vi.unstubAllGlobals());

describe("the browser store", () => {
  it("reads an empty list when nothing was ever saved", () => {
    browser();
    expect(createSavedStore().read()).toBe(NOTHING_SAVED);
  });

  it("writes under the versioned key and reads the same list back", () => {
    const { items } = browser();
    const store = createSavedStore();
    store.write([orbit]);
    expect(JSON.parse(items.get("want-to-watch:v1") ?? "")).toEqual([orbit]);
    expect(store.read()).toEqual([orbit]);
  });

  it("hands back the very same array until the list changes", () => {
    browser(JSON.stringify([orbit]));
    const store = createSavedStore();
    const first = store.read();
    expect(store.read()).toBe(first);
    store.write([orbit, motel]);
    expect(store.read()).not.toBe(first);
  });

  it("reads kept text that is damaged as an empty list, and drops entries that are not saved films", () => {
    browser("{not json");
    expect(createSavedStore().read()).toEqual([]);
    browser(JSON.stringify([orbit, { filmId: "", title: 4 }]));
    expect(createSavedStore().read()).toEqual([orbit]);
  });

  it("tells every subscriber about a write, until they stop listening", () => {
    browser();
    const store = createSavedStore();
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = store.subscribe(first);
    store.subscribe(second);

    store.write([orbit]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    stopFirst();
    store.write([]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("picks up a change made in another tab, and ignores other keys", () => {
    const tab = browser();
    const store = createSavedStore();
    const onChange = vi.fn();
    store.subscribe(onChange);

    tab.otherTabWrites("log-draft", "{}");
    expect(onChange).not.toHaveBeenCalled();

    tab.otherTabWrites(SAVED_KEY, JSON.stringify([motel]));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(store.read()).toEqual([motel]);
  });

  it("listens to the browser only while someone is subscribed", () => {
    const tab = browser();
    const store = createSavedStore();
    const stopA = store.subscribe(() => {});
    const stopB = store.subscribe(() => {});
    expect(tab.storageListeners.size).toBe(1);
    stopA();
    stopB();
    expect(tab.storageListeners.size).toBe(0);
  });

  it("still works for the open page when storage is turned off", () => {
    browserWithoutStorage();
    const store = createSavedStore();
    const onChange = vi.fn();
    store.subscribe(onChange);

    expect(store.read()).toEqual([]);
    store.write([orbit]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(store.read()).toEqual([orbit]);
    expect(store.read()).toBe(store.read());
  });
});

/** A made-up account that holds Tess's list. A write is saved as the server would save it: with the film's year. */
function madeUpAccount(held: SavedFilm[]) {
  const account = {
    held,
    load: vi.fn(async (): Promise<AccountValue<SavedFilm[]>> => ({ keptIn: "account", person: TESS, value: account.held })),
    send: vi.fn(async (_person: string, _before: SavedFilm[], after: SavedFilm[]): Promise<Sent<SavedFilm[]>> => {
      account.held = after.map((film) => ({ ...film, year: 1979 }));
      return { ok: true, value: account.held };
    }),
  };
  return account;
}

const NO_TABS = { watch: () => () => {}, announce: () => {} };
const neverMade = (): never => {
  throw new Error("The browser's own list must never be opened where the account keeps the list.");
};

describe("createMySaved, where the account keeps the list", () => {
  it("never reads or writes what this browser kept under want-to-watch:v1", async () => {
    // Someone's list from before accounts kept it. It may be another person's.
    const tab = browser(JSON.stringify([motel]));
    const getItem = vi.spyOn(localStorage, "getItem");
    const setItem = vi.spyOn(localStorage, "setItem");
    const account = madeUpAccount([stalker]);
    const store = createMySaved(true, account, createSavedStore, NO_TABS, null);
    const stop = store.subscribe(() => {});
    await store.ready();

    expect(store.read()).toEqual([stalker]);
    store.write([stalker, solaris]);
    expect(await store.kept()).toBe(true);
    await forgetSavedFilm(stalker, store);
    stop();

    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(tab.storageListeners.size).toBe(0);
    expect(tab.items.get(SAVED_KEY)).toBe(JSON.stringify([motel]));
  });

  it("uses this browser's list when the server says the browser keeps it", async () => {
    browser(JSON.stringify([motel]));
    const account = madeUpAccount([]);
    account.load.mockResolvedValue({ keptIn: "browser" });
    const store = createMySaved(true, account, createSavedStore, NO_TABS, null);
    store.subscribe(() => {});
    await store.ready();
    expect(store.read()).toEqual([motel]);
  });
});

describe("forgetSavedFilm", () => {
  it("takes a logged film off the list", async () => {
    browser(JSON.stringify([orbit, motel]));
    const store = createMySaved(false);
    await forgetSavedFilm({ filmId: "orbit" }, store);
    expect(store.read()).toEqual([motel]);
  });

  it("writes nothing when the film was not on the list", async () => {
    browser(JSON.stringify([motel]));
    const store = createMySaved(false);
    const onChange = vi.fn();
    store.subscribe(onChange);
    await forgetSavedFilm({ filmId: "orbit" }, store);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reads the account's list first when no screen has, and takes the film off there by its TMDB id", async () => {
    const account = madeUpAccount([stalker, solaris]);
    const store = createMySaved(true, account, neverMade, NO_TABS, null);
    // The film's own page knows it by another id than the account does.
    await forgetSavedFilm({ filmId: "stalker", tmdbId: stalker.tmdbId }, store);
    expect(account.send).toHaveBeenCalledWith(TESS, [stalker, solaris], [solaris]);
    expect(account.held).toEqual([{ ...solaris, year: 1979 }]);
  });

  it("leaves the list alone when it could not be read", async () => {
    const account = madeUpAccount([stalker]);
    account.load.mockResolvedValue("failed");
    await forgetSavedFilm(stalker, createMySaved(true, account, neverMade, NO_TABS, null));
    expect(account.send).not.toHaveBeenCalled();
  });
});
