import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_RESPONSES, type ReviewResponse } from "./model";
import { createResponsesStore, RESPONSES_KEY } from "./store";

const said: ReviewResponse[] = [
  { reviewId: "r1", kind: "thanks", writer: "marlowe" },
  { reviewId: "r2", kind: "less", writer: "bo" },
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

describe("the responses store", () => {
  it("reads nothing when nothing was ever said", () => {
    browser();
    expect(createResponsesStore().read()).toBe(NO_RESPONSES);
  });

  it("writes under the key the old picker used and reads the same back, as after a reload", () => {
    const items = browser();
    createResponsesStore().write(said);
    expect(JSON.parse(items.get("appreciations:v1") ?? "")).toEqual(said);
    // A new store is what a reloaded page gets.
    expect(createResponsesStore().read()).toEqual(said);
  });

  it("reads what the old picker kept as plain thanks", () => {
    browser({ [RESPONSES_KEY]: JSON.stringify([{ reviewId: "r1", said: ["changed"] }, { reviewId: "r2", said: ["changed", "noticed"] }]) });
    expect(createResponsesStore().read()).toEqual([
      { reviewId: "r1", kind: "thanks" },
      { reviewId: "r2", kind: "thanks" },
    ]);
  });

  it("reads kept text that is damaged as nothing", () => {
    browser({ [RESPONSES_KEY]: "{not json" });
    expect(createResponsesStore().read()).toEqual([]);
  });

  it("checks what it reads, so an entry changed by hand is dropped", () => {
    browser({ [RESPONSES_KEY]: JSON.stringify([said[0], { reviewId: "r9", kind: "liked" }]) });
    expect(createResponsesStore().read()).toEqual([said[0]]);
  });

  it("tells subscribers when something changes, until they stop listening", () => {
    browser();
    const store = createResponsesStore();
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.write(said);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    store.write([]);
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
