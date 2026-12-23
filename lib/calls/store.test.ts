import { afterEach, describe, expect, it, vi } from "vitest";
import { NO_ENTRIES, placeCall } from "./model";
import { createRecordStore, RECORD_KEY } from "./store";

const MONDAY = "2026-12-21T10:00:00.000Z";
const kite = { filmId: "kite", title: "Paper Kite" };
const entries = placeCall(NO_ENTRIES, kite, 4, { value: 3.5, usual: 3.6, from: "everyone" }, MONDAY);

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

describe("the record store", () => {
  it("reads nothing when nothing was ever kept", () => {
    browser();
    expect(createRecordStore().read()).toBe(NO_ENTRIES);
  });

  it("writes under its own versioned key and reads the same record back", () => {
    const items = browser();
    const store = createRecordStore();
    store.write(entries);
    expect(JSON.parse(items.get("record:v1") ?? "")).toEqual(entries);
    expect(store.read()).toEqual(entries);
    expect(store.read()).toBe(store.read());
  });

  it("reads kept text that is damaged as nothing", () => {
    browser({ [RECORD_KEY]: "{not json" });
    expect(createRecordStore().read()).toEqual([]);
  });

  it("checks what it reads, so a call edited by hand to a rating nobody can give is dropped", () => {
    browser({ [RECORD_KEY]: JSON.stringify([{ ...entries[0], mine: 7 }]) });
    expect(createRecordStore().read()).toEqual([]);
  });

  it("tells whoever subscribed when the record changes", () => {
    browser();
    const store = createRecordStore();
    const onChange = vi.fn();
    const stop = store.subscribe(onChange);
    store.write(entries);
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    store.write(NO_ENTRIES);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
