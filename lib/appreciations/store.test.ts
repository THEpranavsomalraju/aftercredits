import { afterEach, describe, expect, it, vi } from "vitest";
import { NOTHING_SAID, type Appreciated } from "./model";
import { APPRECIATIONS_KEY, createAppreciationsStore } from "./store";

const said: Appreciated[] = [
  { reviewId: "r1", said: ["changed"] },
  { reviewId: "r2", said: ["changed", "noticed"] },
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

describe("the appreciations store", () => {
  it("reads nothing when nothing was ever said", () => {
    browser();
    expect(createAppreciationsStore().read()).toBe(NOTHING_SAID);
  });

  it("writes under its own versioned key and reads the same back, as after a reload", () => {
    const items = browser();
    createAppreciationsStore().write(said);
    expect(JSON.parse(items.get("appreciations:v1") ?? "")).toEqual(said);
    // A new store is what a reloaded page gets.
    expect(createAppreciationsStore().read()).toEqual(said);
  });

  it("reads kept text that is damaged as nothing", () => {
    browser({ [APPRECIATIONS_KEY]: "{not json" });
    expect(createAppreciationsStore().read()).toEqual([]);
  });

  it("checks what it reads, so an entry changed by hand is dropped", () => {
    browser({ [APPRECIATIONS_KEY]: JSON.stringify([said[0], { reviewId: "r9", said: ["liked"] }]) });
    expect(createAppreciationsStore().read()).toEqual([said[0]]);
  });

  it("tells subscribers when something changes, until they stop listening", () => {
    browser();
    const store = createAppreciationsStore();
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.write(said);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    store.write([]);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
