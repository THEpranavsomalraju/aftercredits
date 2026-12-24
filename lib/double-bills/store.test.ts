import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reader } from "@/lib/logs/reader";
import { addBill } from "./model";
import { createDoubleBillsStore, DOUBLE_BILLS_KEY, NO_BILLS } from "./store";

const NOW = "2026-12-22T10:00:00.000Z";
const bills = addBill(
  [],
  {
    id: "night-one",
    first: { filmId: "orbit", title: "Orbit", inCatalogue: true },
    second: { filmId: "motel", title: "Motel", inCatalogue: true },
    line: "Two rooms nobody leaves.",
  },
  NOW,
);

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

describe("the double bills store", () => {
  it("reads no bills when none were ever made", () => {
    browser();
    expect(createDoubleBillsStore().read()).toBe(NO_BILLS);
  });

  it("writes under its own versioned key and reads the same bills back", () => {
    const items = browser();
    const store = createDoubleBillsStore();
    store.write(bills);
    expect(JSON.parse(items.get("double-bills:v1") ?? "")).toEqual(bills);
    expect(store.read()).toEqual(bills);
    expect(store.read()).toBe(store.read());
  });

  it("reads kept text that is damaged as no bills", () => {
    browser({ [DOUBLE_BILLS_KEY]: "{not json" });
    expect(createDoubleBillsStore().read()).toEqual([]);
  });

  it("checks what it reads, so a bill someone edited by hand into a self-pair is dropped", () => {
    const self = { ...bills[0], second: bills[0].first };
    browser({ [DOUBLE_BILLS_KEY]: JSON.stringify([self, bills[0]]) });
    expect(createDoubleBillsStore().read()).toEqual(bills);
  });

  it("tells subscribers when the bills change, until they stop listening", () => {
    browser();
    const store = createDoubleBillsStore();
    const onChange = vi.fn();
    const stop = store.subscribe(onChange);
    store.write(bills);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    store.write([]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // Two people who share a browser (#284). Each is a page opened while that person is signed in.
  it("never shows the next person to sign in on this browser what the person before kept", async () => {
    const items = browser();
    const signedIn = (id: string): Reader => ({ now: async () => id, watch: () => () => {} });

    const adas = createDoubleBillsStore(true, signedIn("ada"));
    await adas.ready();
    adas.write(bills);

    const bens = createDoubleBillsStore(true, signedIn("ben"));
    await bens.ready();
    expect(bens.read()).toBe(NO_BILLS);
    // Hers is still there for her, under her own id.
    expect([...items.keys()]).toEqual(["double-bills:v1:ada"]);
    const again = createDoubleBillsStore(true, signedIn("ada"));
    await again.ready();
    expect(again.read()).toEqual(bills);
  });
});
