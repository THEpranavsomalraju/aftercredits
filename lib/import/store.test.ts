import { afterEach, describe, expect, it, vi } from "vitest";
import { createTrailStore, NO_TRAIL, TRAIL_KEY } from "./store";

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

describe("the trail store", () => {
  it("reads an empty trail when nothing was ever imported", () => {
    browser();
    expect(createTrailStore().read()).toBe(NO_TRAIL);
  });

  it("writes under its own versioned key and reads the same trail back", () => {
    const items = browser();
    const store = createTrailStore();
    const trail = {
      aside: [{ id: "halogen|2022", importId: "first", title: "Halogen", year: 2022, logged: true, entries: [{ watchedOn: "2024-03-02", rating: 4, text: "Too bright.", unpublished: true as const }], wanted: false, lists: [] }],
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
