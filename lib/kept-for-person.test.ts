import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountValue, Sent } from "@/lib/account-store";
import { createKeptForPerson } from "@/lib/kept-for-person";
import type { Reader } from "@/lib/logs/reader";

// The store behind favourites, double bills and the record: the account keeps the value wherever there is a
// database, and otherwise this browser does, by person. Here the value is a list of made-up words.

const KEY = "words:v1";
const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const NOTHING: string[] = [];

const parse = (text: string): string[] => {
  try {
    const kept: unknown = JSON.parse(text);
    return Array.isArray(kept) ? kept.filter((one) => typeof one === "string") : NOTHING;
  } catch {
    return NOTHING;
  }
};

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

/** A made-up account. A write is saved as the server would save it: in capitals. */
function madeUpAccount(held: string[]) {
  const account = {
    held,
    load: vi.fn(async (): Promise<AccountValue<string[]>> => ({ keptIn: "account", person: TESS, value: account.held })),
    send: vi.fn(async (_person: string, _before: string[], after: string[]): Promise<Sent<string[]>> => {
      account.held = after.map((word) => word.toUpperCase());
      return { ok: true, value: account.held };
    }),
  };
  return account;
}

const NO_TABS = { watch: () => () => {}, announce: () => {} };
const signedIn = (id: string): Reader => ({ now: async () => id, watch: () => () => {} });
const store = (account: ReturnType<typeof madeUpAccount>, reader: Reader | null = signedIn(TESS), hasSignIn = true) =>
  createKeptForPerson({ key: KEY, parse, empty: NOTHING, account, channel: "words", hasSignIn, reader, tabs: NO_TABS });

afterEach(() => vi.unstubAllGlobals());

describe("where the account keeps the value", () => {
  it("never opens what this browser kept: not under the plain key, not under this person's id, not under another's", async () => {
    // What a browser kept before the account did. Nobody can say whose any of it is.
    const before = { [KEY]: '["plain"]', [`${KEY}:${TESS}`]: '["hers, from before"]', [`${KEY}:${MARA}`]: '["someone else’s"]' };
    const items = browser(before);
    const getItem = vi.spyOn(localStorage, "getItem");
    const setItem = vi.spyOn(localStorage, "setItem");
    const account = madeUpAccount(["kept"]);
    const words = store(account);
    const stop = words.subscribe(() => {});
    await words.ready();

    expect(words.isReady()).toBe(true);
    expect(words.keptIn()).toBe("account");
    expect(words.read()).toEqual(["kept"]);
    words.write(["kept", "new"]);
    // It shows at once, and then as the account saved it.
    expect(words.read()).toEqual(["kept", "new"]);
    expect(await words.kept()).toBe(true);
    expect(words.read()).toEqual(["KEPT", "NEW"]);
    expect(account.send).toHaveBeenCalledWith(TESS, ["kept"], ["kept", "new"]);
    stop();

    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(Object.fromEntries(items)).toEqual(before);
  });

  it("goes back to what the account holds when a write is not taken", async () => {
    browser();
    const account = madeUpAccount(["kept"]);
    account.send.mockResolvedValueOnce({ ok: false, reason: "That didn’t save." });
    const words = store(account);
    words.subscribe(() => {});
    await words.ready();

    words.write(["kept", "new"]);
    expect(words.read()).toEqual(["kept", "new"]);
    expect(await words.outcome()).toEqual({ kept: false, reason: "That didn’t save." });
    expect(words.read()).toEqual(["kept"]);
  });

  it("is not ready, and shows nothing, when the account could not be read", async () => {
    browser({ [`${KEY}:${TESS}`]: '["hers, from before"]' });
    const account = madeUpAccount([]);
    account.load.mockResolvedValue("failed");
    const words = store(account);
    words.subscribe(() => {});
    await expect(words.ready()).rejects.toThrow();

    expect(words.isReady()).toBe(false);
    expect(words.status()).toBe("failed");
    expect(words.read()).toBe(NOTHING);
  });
});

describe("where the browser keeps the value", () => {
  it("keeps it under the id of the person who is signed in, and never shows another person's", async () => {
    const items = browser({ [KEY]: '["plain"]', [`${KEY}:${MARA}`]: '["someone else’s"]' });
    const account = madeUpAccount([]);
    account.load.mockResolvedValue({ keptIn: "browser" });
    const words = store(account);
    words.subscribe(() => {});
    await words.ready();

    expect(words.isReady()).toBe(true);
    expect(words.keptIn()).toBe("browser");
    expect(words.read()).toBe(NOTHING);
    words.write(["hers"]);
    expect(words.read()).toEqual(["hers"]);
    expect(await words.kept()).toBe(true);
    expect(account.send).not.toHaveBeenCalled();
    expect(Object.fromEntries(items)).toEqual({ [KEY]: '["plain"]', [`${KEY}:${MARA}`]: '["someone else’s"]', [`${KEY}:${TESS}`]: '["hers"]' });
  });

  it("is not ready until this browser's sign-in has said who is signed in", async () => {
    browser({ [`${KEY}:${TESS}`]: '["hers"]' });
    const account = madeUpAccount([]);
    account.load.mockResolvedValue({ keptIn: "browser" });
    let say: (id: string) => void = () => {};
    const reader: Reader = { now: () => new Promise((resolve) => (say = resolve)), watch: () => () => {} };
    const words = store(account, reader);
    words.subscribe(() => {});
    // The server has answered, and the sign-in has not.
    await vi.waitFor(() => expect(words.keptIn()).toBe("browser"));
    expect(words.isReady()).toBe(false);
    expect(words.read()).toBe(NOTHING);

    say(TESS);
    await words.ready();
    expect(words.isReady()).toBe(true);
    expect(words.read()).toEqual(["hers"]);
  });

  it("keeps it under the plain key on a copy with no sign-in keys, and asks no server", async () => {
    const items = browser({ [KEY]: '["plain"]' });
    const account = madeUpAccount([]);
    const words = store(account, null, false);
    expect(words.isReady()).toBe(true);
    expect(words.read()).toEqual(["plain"]);
    words.write(["plain", "more"]);
    expect(items.get(KEY)).toBe('["plain","more"]');
    expect(account.load).not.toHaveBeenCalled();
  });
});
