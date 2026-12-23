import { afterEach, describe, expect, it, vi } from "vitest";
import { createProfileStore, PROFILE_KEY } from "./store";

const mara = { username: "mara", displayName: "Mara Okafor", about: "Slow films, long takes." };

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the profile store", () => {
  it("reads no profile when none was ever set up", () => {
    browser();
    expect(createProfileStore().read()).toBeNull();
  });

  it("writes under its own versioned key and reads the same profile back", () => {
    const items = browser();
    const store = createProfileStore();
    store.write(mara);
    expect(JSON.parse(items.get("profile:v1") ?? "")).toEqual(mara);
    expect(store.read()).toEqual(mara);
    expect(store.read()).toBe(store.read());
  });

  it("reads kept text that is damaged, or breaks a rule, as no profile", () => {
    browser({ [PROFILE_KEY]: "{not json" });
    expect(createProfileStore().read()).toBeNull();
    browser({ [PROFILE_KEY]: JSON.stringify({ ...mara, username: "admin" }) });
    expect(createProfileStore().read()).toBeNull();
  });

  it("tells its subscribers about a write", () => {
    browser();
    const store = createProfileStore();
    const onChange = vi.fn();
    store.subscribe(onChange);
    store.write(mara);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
