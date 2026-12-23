import { afterEach, describe, expect, it, vi } from "vitest";
import type { FilmToSave } from "@/lib/saved/model";
import { createFavouritesStore, FAVOURITES_KEY, NO_FAVOURITES } from "./store";

const films: FilmToSave[] = [
  { filmId: "orbit", title: "Orbit", inCatalogue: true },
  { filmId: "motel", title: "Motel", inCatalogue: true },
];

/** Stands in for the browser's storage, holding what was kept before the page opened. */
function browser(kept: Record<string, string> = {}) {
  const items = new Map(Object.entries(kept));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe("the favourites store", () => {
  it("reads no films when none were ever picked", () => {
    browser();
    expect(createFavouritesStore().read()).toBe(NO_FAVOURITES);
  });

  it("writes under its own versioned key and reads the same films back", () => {
    const items = browser();
    const store = createFavouritesStore();
    store.write(films);
    expect(JSON.parse(items.get("favourites:v1") ?? "")).toEqual(films);
    expect(store.read()).toEqual(films);
    expect(store.read()).toBe(store.read());
  });

  it("checks what it reads, so a film kept twice shows once", () => {
    browser({ [FAVOURITES_KEY]: JSON.stringify([...films, films[0]]) });
    expect(createFavouritesStore().read()).toEqual(films);
  });
});
