import { afterEach, describe, expect, it, vi } from "vitest";
import { keepFilms } from "./model";
import { createImportStore, createTrailStore, IMPORT_KEY, isKeptOnDevice, NO_TRAIL, NOTHING_KEPT, TRAIL_KEY } from "./store";

// Every film here is made up.
const kept = keepFilms([], [{ tmdbId: 1, title: "A Quiet Orbit", year: 2019, rating: 4.5 }], "first", "2026-12-22T10:00:00.000Z").kept;

/** Stands in for the browser's storage, holding what was kept before the page opened. */
function browser(stored: Record<string, string> = {}) {
  const items = new Map(Object.entries(stored));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  return items;
}

afterEach(() => vi.unstubAllGlobals());

describe("the import store", () => {
  it("reads nothing when nothing was ever imported", () => {
    browser();
    expect(createImportStore().read()).toBe(NOTHING_KEPT);
    expect(isKeptOnDevice()).toBe(false);
  });

  it("writes under its own versioned key and reads the same films back", () => {
    const items = browser();
    const store = createImportStore();
    store.write(kept);
    expect(JSON.parse(items.get("imported-films:v1") ?? "")).toEqual(kept);
    expect(store.read()).toEqual(kept);
    expect(store.read()).toBe(store.read());
    expect(isKeptOnDevice()).toBe(true);
  });

  it("reads kept text that is damaged as nothing", () => {
    browser({ [IMPORT_KEY]: "{not json" });
    expect(createImportStore().read()).toEqual([]);
  });

  it("still holds the films for the page when the browser will not store them, and says they are not on the device", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new Error("storage is full");
      },
    });
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    const store = createImportStore();
    store.write(kept);
    expect(store.read()).toEqual(kept);
    expect(isKeptOnDevice()).toBe(false);
  });
});

describe("the trail store", () => {
  it("reads an empty trail when nothing was ever imported", () => {
    browser();
    expect(createTrailStore().read()).toBe(NO_TRAIL);
  });

  it("writes under its own versioned key and reads the same trail back", () => {
    const items = browser();
    const store = createTrailStore();
    const trail = {
      aside: [{ id: "halogen|2022", importId: "first", title: "Halogen", year: 2022, logged: true, wanted: false, lists: [] }],
      imports: [{ importId: "first", at: "2026-12-22T10:00:00.000Z", savedFilmIds: [], lists: [], before: [] }],
    };
    store.write(trail);
    expect(JSON.parse(items.get("import-trail:v1") ?? "")).toEqual(trail);
    expect(store.read()).toEqual(trail);
  });

  it("reads kept text that is damaged as an empty trail", () => {
    browser({ [TRAIL_KEY]: "{not json" });
    expect(createTrailStore().read()).toEqual({ aside: [], imports: [] });
  });
});
