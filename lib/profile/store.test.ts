import { afterEach, describe, expect, it, vi } from "vitest";
import { LINK_REASONS } from "./link";
import { createProfileStore, PROFILE_KEY, saveProfileDetails } from "./store";
import * as username from "./username";

const typed = { username: "mara", displayName: "Mara Okafor", about: "Slow films, long takes." };
// What is kept: the three extras are filled in when nothing was said about them.
const mara = { ...typed, link: "", pronouns: "", showCounts: true };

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
  vi.restoreAllMocks();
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

describe("keeping a profile", () => {
  it("keeps what was typed, tidied", async () => {
    browser();
    const store = createProfileStore();
    const result = await saveProfileDetails({ username: " Mara ", displayName: " Mara  Okafor ", about: "" }, store);
    expect(result).toEqual({ ok: true, details: { ...mara, about: "" } });
    expect(store.read()).toEqual({ ...mara, about: "" });
  });

  it("reads a profile kept before the extras existed, with no link, no pronouns and the counts showing", () => {
    browser({ [PROFILE_KEY]: JSON.stringify(typed) });
    expect(createProfileStore().read()).toEqual(mara);
  });

  it("keeps a link, pronouns and the choice to hide the counts", async () => {
    browser();
    const store = createProfileStore();
    const result = await saveProfileDetails({ ...typed, link: " mara.example/writing ", pronouns: " she / her ", showCounts: false }, store);
    expect(result.ok).toBe(true);
    expect(store.read()).toEqual({ ...typed, link: "https://mara.example/writing", pronouns: "she / her", showCounts: false });
  });

  it("keeps nothing, and gives the reason, when the link is refused", async () => {
    browser();
    const store = createProfileStore();
    expect(await saveProfileDetails({ ...typed, link: "http://mara.example" }, store)).toEqual({ ok: false, reason: LINK_REASONS.notHttps });
    expect(store.read()).toBeNull();
  });

  it("keeps nothing, and gives the reason, when a rule is broken", async () => {
    browser();
    const store = createProfileStore();
    expect(await saveProfileDetails({ ...mara, username: "admin" }, store)).toEqual({ ok: false, reason: username.USERNAME_REASONS.reserved });
    expect(await saveProfileDetails({ ...mara, displayName: " " }, store)).toEqual({ ok: false, reason: "Add a name." });
    expect(await saveProfileDetails("mara", store)).toMatchObject({ ok: false });
    expect(store.read()).toBeNull();
  });

  it("keeps nothing when someone else has the username", async () => {
    browser();
    vi.spyOn(username, "isUsernameTaken").mockResolvedValue(true);
    const store = createProfileStore();
    expect(await saveProfileDetails(mara, store)).toEqual({ ok: false, reason: username.USERNAME_REASONS.taken });
    expect(store.read()).toBeNull();
  });

  it("never tells a person their own username is taken", async () => {
    browser({ [PROFILE_KEY]: JSON.stringify(mara) });
    const taken = vi.spyOn(username, "isUsernameTaken").mockResolvedValue(true);
    const store = createProfileStore();
    const result = await saveProfileDetails({ ...mara, about: "New line." }, store);
    expect(result.ok).toBe(true);
    expect(taken).not.toHaveBeenCalled();
    expect(store.read()?.about).toBe("New line.");
  });
});
