import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_CALLS, placeCall } from "./model";
import { CALLS_KEY, createCallStore, settleCallOn } from "./store";

const MONDAY = "2026-12-21T10:00:00.000Z";
const TUESDAY = "2026-12-22T10:00:00.000Z";
const kite = { filmId: "kite", title: "Paper Kite" };
const calls = placeCall(NO_CALLS, kite, 4, { value: 3.5, usual: 3.6, from: "everyone" }, MONDAY);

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

describe("the call store", () => {
  it("reads no calls when none were ever made", () => {
    browser();
    expect(createCallStore().read()).toBe(NO_CALLS);
  });

  it("writes under its own versioned key and reads the same calls back", () => {
    const items = browser();
    const store = createCallStore();
    store.write(calls);
    expect(JSON.parse(items.get("calls:v1") ?? "")).toEqual(calls);
    expect(store.read()).toEqual(calls);
    expect(store.read()).toBe(store.read());
  });

  it("reads kept text that is damaged as no calls", () => {
    browser({ [CALLS_KEY]: "{not json" });
    expect(createCallStore().read()).toEqual([]);
  });

  it("checks what it reads, so a call edited by hand to a rating nobody can give is dropped", () => {
    browser({ [CALLS_KEY]: JSON.stringify([{ ...calls[0], mine: 7 }]) });
    expect(createCallStore().read()).toEqual([]);
  });

  it("tells whoever subscribed when the calls change", () => {
    browser();
    const store = createCallStore();
    const onChange = vi.fn();
    const stop = store.subscribe(onChange);
    store.write(calls);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    store.write(NO_CALLS);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("settleCallOn", () => {
  it("settles the open call on the film, keeps it, and gives it back", () => {
    browser({ [CALLS_KEY]: JSON.stringify(calls) });
    const store = createCallStore();
    const settled = settleCallOn({ filmId: "kite" }, 4.5, TUESDAY, store);
    expect(settled?.settled).toEqual({ gave: 4.5, at: TUESDAY });
    expect(settled?.site?.value).toBe(3.5);
    expect(store.read()[0].settled).toEqual({ gave: 4.5, at: TUESDAY });
  });

  it("does nothing for a film with no call, or one already settled", () => {
    browser({ [CALLS_KEY]: JSON.stringify(calls) });
    const store = createCallStore();
    expect(settleCallOn({ filmId: "pears" }, 4, TUESDAY, store)).toBeNull();
    settleCallOn({ filmId: "kite" }, 4.5, TUESDAY, store);
    expect(settleCallOn({ filmId: "kite" }, 1, TUESDAY, store)).toBeNull();
    expect(store.read()[0].settled?.gave).toBe(4.5);
  });
});
