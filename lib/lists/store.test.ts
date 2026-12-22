import { afterEach, describe, expect, it, vi } from "vitest";
import { addFilm, createList } from "@/lib/lists/model";
import { createSavedStore, SAVED_KEY } from "@/lib/saved/store";
import type { SavedFilm } from "@/lib/saved/model";
import { createListsStore, LISTS_KEY, NO_LISTS } from "./store";

const NOW = "2026-12-22T10:00:00.000Z";
const orbit: SavedFilm = { filmId: "orbit", savedAt: NOW, title: "Orbit", inCatalogue: true };
const lists = addFilm(createList([], { id: "noir", name: "Noir" }, NOW), "noir", { filmId: "motel", title: "Motel", inCatalogue: true }, NOW);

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

describe("the lists store", () => {
  it("reads no lists when none were ever made", () => {
    browser();
    expect(createListsStore().read()).toBe(NO_LISTS);
  });

  it("writes under its own versioned key and reads the same lists back", () => {
    const items = browser();
    const store = createListsStore();
    store.write(lists);
    expect(JSON.parse(items.get("lists:v1") ?? "")).toEqual(lists);
    expect(store.read()).toEqual(lists);
    expect(store.read()).toBe(store.read());
  });

  it("reads kept text that is damaged as no lists", () => {
    browser({ [LISTS_KEY]: "{not json" });
    expect(createListsStore().read()).toEqual([]);
  });

  it("tells its subscribers about a write", () => {
    browser();
    const store = createListsStore();
    const onChange = vi.fn();
    store.subscribe(onChange);
    store.write(lists);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("the lists and “Want to watch” side by side", () => {
  it("still reads what “Want to watch” kept before lists existed, under the same key", () => {
    browser({ "want-to-watch:v1": JSON.stringify([orbit]) });
    expect(createSavedStore().read()).toEqual([orbit]);
    expect(createListsStore().read()).toEqual([]);
  });

  it("keeps the two apart: writing one never changes the other", () => {
    const items = browser({ [SAVED_KEY]: JSON.stringify([orbit]) });
    const saved = createSavedStore();
    const listsStore = createListsStore();

    listsStore.write(lists);
    expect(saved.read()).toEqual([orbit]);

    saved.write([]);
    expect(listsStore.read()).toEqual(lists);
    expect([...items.keys()].sort()).toEqual(["lists:v1", "want-to-watch:v1"]);
  });

  it("does not wake one store's subscribers for the other's write", () => {
    browser();
    const onSavedChange = vi.fn();
    createSavedStore().subscribe(onSavedChange);
    createListsStore().write(lists);
    expect(onSavedChange).not.toHaveBeenCalled();
  });
});
