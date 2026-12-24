import { afterEach, describe, expect, it, vi } from "vitest";
import type { Reader } from "@/lib/logs/reader";
import { createPersonStore, personKey } from "./person-store";

const KEY = "things:v1";
const parse = (text: string): string[] => {
  try {
    return JSON.parse(text) as string[];
  } catch {
    return NOTHING;
  }
};
const NOTHING: string[] = [];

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

/** A sign-in that says `first` is signed in, and can be told that someone else is now. */
function signIn(first: string | null | "unknown") {
  let now = first;
  let tell: (id: string | null) => void = () => {};
  const reader: Reader = {
    now: async () => now,
    watch(onPerson) {
      tell = onPerson;
      return () => void (tell = () => {});
    },
  };
  return {
    reader,
    becomes(id: string | null) {
      now = id;
      tell(id);
    },
  };
}

const store = (reader: Reader | null) => createPersonStore(KEY, parse, NOTHING, reader !== null, reader);

afterEach(() => vi.unstubAllGlobals());

describe("a store kept for the signed-in person", () => {
  it("never shows the next person to sign in what the person before kept", async () => {
    const items = browser();
    const { reader, becomes } = signIn("ada");
    const things = store(reader);
    const stop = things.subscribe(() => {});
    await things.ready();
    things.write(["ada's call"]);
    expect(things.read()).toEqual(["ada's call"]);

    becomes("ben");
    expect(things.read()).toBe(NOTHING);
    things.write(["ben's call"]);

    becomes("ada");
    expect(things.read()).toEqual(["ada's call"]);
    expect(JSON.parse(items.get(personKey(KEY, "ben")) ?? "")).toEqual(["ben's call"]);
    stop();
  });

  it("shows nothing of one person to another who signs in after the page was closed", async () => {
    browser({ [personKey(KEY, "ada")]: JSON.stringify(["ada's call"]) });
    const things = store(signIn("ben").reader);
    await things.ready();
    expect(things.read()).toBe(NOTHING);
  });

  it("never shows, copies or deletes what was kept under no id", async () => {
    const before = JSON.stringify(["whose?"]);
    const items = browser({ [KEY]: before });
    const things = store(signIn("ada").reader);
    await things.ready();
    expect(things.read()).toBe(NOTHING);
    things.write(["ada's call"]);
    expect(items.get(KEY)).toBe(before);
    expect([...items.keys()].sort()).toEqual([KEY, personKey(KEY, "ada")].sort());
  });

  it("reads as empty and keeps nothing until it is known who is signed in", async () => {
    const items = browser({ [personKey(KEY, "ada")]: JSON.stringify(["ada's call"]) });
    const things = store(signIn("ada").reader);
    expect(things.isReady()).toBe(false);
    expect(things.read()).toBe(NOTHING);
    things.write(["too early"]);
    await things.ready();
    expect(things.isReady()).toBe(true);
    expect(things.read()).toEqual(["ada's call"]);
    expect(items.size).toBe(1);
  });

  it("stores nothing for nobody, and forgets what nobody wrote when someone signs in", async () => {
    const items = browser();
    const { reader, becomes } = signIn(null);
    const things = store(reader);
    const stop = things.subscribe(() => {});
    await things.ready();
    things.write(["nobody's call"]);
    expect(things.read()).toEqual(["nobody's call"]);
    expect(items.size).toBe(0);

    becomes("ada");
    expect(things.read()).toBe(NOTHING);
    becomes(null);
    expect(things.read()).toBe(NOTHING);
    stop();
  });

  it("takes nobody to be signed in when the sign-in cannot say", async () => {
    const items = browser({ [personKey(KEY, "ada")]: JSON.stringify(["ada's call"]) });
    const things = store(signIn("unknown").reader);
    await things.ready();
    expect(things.isReady()).toBe(true);
    expect(things.read()).toBe(NOTHING);
    things.write(["someone's"]);
    expect(items.size).toBe(1);
  });

  it("tells whoever subscribed when the value or the person changes, and hands back the same value until then", async () => {
    browser();
    const { reader, becomes } = signIn("ada");
    const things = store(reader);
    const onChange = vi.fn();
    const stop = things.subscribe(onChange);
    await things.ready();
    expect(onChange).toHaveBeenCalledTimes(1);
    things.write(["one"]);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(things.read()).toBe(things.read());
    becomes("ben");
    expect(onChange).toHaveBeenCalledTimes(3);
    stop();
    becomes("ada");
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it("asks again who is signed in once every screen has stopped listening", async () => {
    browser({ [personKey(KEY, "ada")]: JSON.stringify(["ada's call"]) });
    const { reader, becomes } = signIn("ada");
    const things = store(reader);
    const stop = things.subscribe(() => {});
    await things.ready();
    stop();
    becomes("ben");
    expect(things.isReady()).toBe(false);
    expect(things.read()).toBe(NOTHING);
    await things.ready();
    expect(things.read()).toBe(NOTHING);
  });

  it("keeps the value under the plain key on a copy of the site with no sign-in", () => {
    const items = browser({ [KEY]: JSON.stringify(["kept before"]) });
    const things = store(null);
    expect(things.isReady()).toBe(true);
    expect(things.read()).toEqual(["kept before"]);
    things.write(["kept now"]);
    expect(JSON.parse(items.get(KEY) ?? "")).toEqual(["kept now"]);
  });
});
