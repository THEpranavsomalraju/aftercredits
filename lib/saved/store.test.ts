import { afterEach, describe, expect, it, vi } from "vitest";
import type { SavedFilm } from "./model";
import { createBrowserStore, forgetSavedFilm, NOTHING_SAVED, SAVED_KEY } from "./store";

const orbit: SavedFilm = { filmId: "orbit", savedAt: "2026-01-01T10:00:00.000Z", title: "Orbit", inCatalogue: true };
const motel: SavedFilm = { filmId: "motel", savedAt: "2026-01-02T10:00:00.000Z", title: "Motel", inCatalogue: true };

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
    expect(createBrowserStore().read()).toBe(NOTHING_SAVED);
  });

  it("writes under the versioned key and reads the same list back", () => {
    const { items } = browser();
    const store = createBrowserStore();
    store.write([orbit]);
    expect(JSON.parse(items.get("want-to-watch:v1") ?? "")).toEqual([orbit]);
    expect(store.read()).toEqual([orbit]);
  });

  it("hands back the very same array until the list changes", () => {
    browser(JSON.stringify([orbit]));
    const store = createBrowserStore();
    const first = store.read();
    expect(store.read()).toBe(first);
    store.write([orbit, motel]);
    expect(store.read()).not.toBe(first);
  });

  it("reads kept text that is damaged as an empty list, and drops entries that are not saved films", () => {
    browser("{not json");
    expect(createBrowserStore().read()).toEqual([]);
    browser(JSON.stringify([orbit, { filmId: "", title: 4 }]));
    expect(createBrowserStore().read()).toEqual([orbit]);
  });

  it("tells every subscriber about a write, until they stop listening", () => {
    browser();
    const store = createBrowserStore();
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
    const store = createBrowserStore();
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
    const store = createBrowserStore();
    const stopA = store.subscribe(() => {});
    const stopB = store.subscribe(() => {});
    expect(tab.storageListeners.size).toBe(1);
    stopA();
    stopB();
    expect(tab.storageListeners.size).toBe(0);
  });

  it("still works for the open page when storage is turned off", () => {
    browserWithoutStorage();
    const store = createBrowserStore();
    const onChange = vi.fn();
    store.subscribe(onChange);

    expect(store.read()).toEqual([]);
    store.write([orbit]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(store.read()).toEqual([orbit]);
    expect(store.read()).toBe(store.read());
  });
});

describe("forgetSavedFilm", () => {
  it("takes a logged film off the list", () => {
    browser(JSON.stringify([orbit, motel]));
    const store = createBrowserStore();
    forgetSavedFilm("orbit", store);
    expect(store.read()).toEqual([motel]);
  });

  it("writes nothing when the film was not on the list", () => {
    browser(JSON.stringify([motel]));
    const store = createBrowserStore();
    const onChange = vi.fn();
    store.subscribe(onChange);
    forgetSavedFilm("orbit", store);
    expect(onChange).not.toHaveBeenCalled();
  });
});
