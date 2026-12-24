import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reader } from "@/lib/logs/reader";
import type { Favourite } from "./model";
import { createFavouritesStore, FAVOURITES_KEY, NO_FAVOURITES } from "./store";

const favourites: Favourite[] = [
  { filmId: "orbit", title: "Orbit", inCatalogue: true, year: 1974 },
  { filmId: "motel", title: "Motel", inCatalogue: true },
];

/** Stands in for the browser's storage, holding what was kept before the page opened. */
function browser(kept: Record<string, string> = {}) {
  const items = new Map(Object.entries(kept));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe("the favourites store", () => {
  it("reads no favourites when none were ever chosen", () => {
    browser();
    expect(createFavouritesStore().read()).toBe(NO_FAVOURITES);
  });

  it("writes under its own versioned key and reads the same favourites back, in order", () => {
    const items = browser();
    const store = createFavouritesStore();
    store.write(favourites);
    expect(JSON.parse(items.get("favourites:v1") ?? "")).toEqual(favourites);
    expect(store.read()).toEqual(favourites);
    expect(store.read()).toBe(store.read());
  });

  it("reads kept text that is damaged as no favourites", () => {
    browser({ [FAVOURITES_KEY]: "{not json" });
    expect(createFavouritesStore().read()).toEqual([]);
  });

  it("checks what it reads, so a film someone added twice by hand is kept once", () => {
    browser({ [FAVOURITES_KEY]: JSON.stringify([favourites[0], favourites[0], { title: "No id" }, favourites[1]]) });
    expect(createFavouritesStore().read()).toEqual(favourites);
  });

  it("tells subscribers when the favourites change, until they stop listening", () => {
    browser();
    const store = createFavouritesStore();
    const onChange = vi.fn();
    const stop = store.subscribe(onChange);
    store.write(favourites);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    store.write([]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // Two people who share a browser (#284). Each is a page opened while that person is signed in.
  it("never shows the next person to sign in on this browser what the person before kept", async () => {
    const items = browser();
    const signedIn = (id: string): Reader => ({ now: async () => id, watch: () => () => {} });

    const adas = createFavouritesStore(true, signedIn("ada"));
    await adas.ready();
    adas.write(favourites);

    const bens = createFavouritesStore(true, signedIn("ben"));
    await bens.ready();
    expect(bens.read()).toBe(NO_FAVOURITES);
    // Hers is still there for her, under her own id.
    expect([...items.keys()]).toEqual(["favourites:v1:ada"]);
    const again = createFavouritesStore(true, signedIn("ada"));
    await again.ready();
    expect(again.read()).toEqual(favourites);
  });
});
