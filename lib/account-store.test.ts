import { describe, expect, it, vi } from "vitest";
import { createAccountOrBrowserStore, NOT_SAVED, type Account, type AccountValue, type Sent } from "./account-store";
import type { Store } from "./browser-store";
import type { Reader } from "./logs/reader";
import type { OtherTabs } from "./other-tabs";

// The switch between a person's account and this browser, with a made-up account. The value is a list of words.

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const NOTHING: string[] = [];
const FULL = "It’s full. Remove one first.";

/** Lets a test decide when an answer arrives. */
function later<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((done) => (resolve = done));
  return { promise, resolve };
}

/** A made-up account that holds `held` for Tess. A test can make the next read or write answer something else. */
function madeUpAccount(held: string[] = []) {
  const account = {
    held,
    person: TESS,
    sent: [] as { person: string; before: string[]; after: string[] }[],
    load: vi.fn(async (): Promise<AccountValue<string[]>> => ({ keptIn: "account", person: account.person, value: [...account.held] })),
    send: vi.fn(async (person: string, before: string[], after: string[]): Promise<Sent<string[]>> => {
      account.sent.push({ person, before, after });
      // The server saves each word in capitals, so what it saved can be told from what was sent.
      account.held = after.map((word) => word.toUpperCase());
      return { ok: true, value: [...account.held] };
    }),
  };
  return account satisfies Account<string[]>;
}

function tabs() {
  const listeners = new Set<() => void>();
  const made: OtherTabs & { announced: number; anotherTabSaved: () => void } = {
    announced: 0,
    watch(onSaved) {
      listeners.add(onSaved);
      return () => listeners.delete(onSaved);
    },
    announce: () => void made.announced++,
    anotherTabSaved: () => listeners.forEach((listener) => listener()),
  };
  return made;
}

/** A store that keeps its value in memory, standing in for this browser's. */
function inMemory(kept: string[] = NOTHING): Store<string[]> {
  let value = kept;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    write(next) {
      value = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}

function open(account: Account<string[]>, parts: { browser?: () => Store<string[]>; tabs?: OtherTabs; reader?: Reader | null; hasSignIn?: boolean } = {}) {
  const neverMade = (): Store<string[]> => {
    throw new Error("The browser's own copy must never be opened where the account keeps the value.");
  };
  const store = createAccountOrBrowserStore({
    hasSignIn: parts.hasSignIn ?? true,
    account,
    browser: parts.browser ?? neverMade,
    empty: NOTHING,
    tabs: parts.tabs ?? tabs(),
    reader: parts.reader ?? null,
  });
  const onChange = vi.fn();
  const stop = store.subscribe(onChange);
  return { store, onChange, stop };
}

describe("where the account keeps the value", () => {
  it("shows nothing until the server has answered, and then what the account holds", async () => {
    const { store, onChange } = open(madeUpAccount(["orbit"]));
    expect(store.read()).toBe(NOTHING);
    expect(store.isReady()).toBe(false);
    expect(store.status()).toBe("loading");
    expect(store.keptIn()).toBeNull();

    await store.ready();
    expect(store.read()).toEqual(["orbit"]);
    expect(store.isReady()).toBe(true);
    expect(store.status()).toBe("ready");
    expect(store.keptIn()).toBe("account");
    expect(onChange).toHaveBeenCalled();
    // The very same list until it changes.
    expect(store.read()).toBe(store.read());
  });

  it("never opens the browser's own copy", async () => {
    const browser = vi.fn(inMemory);
    const { store } = open(madeUpAccount(), { browser });
    await store.ready();
    store.write(["orbit"]);
    await store.kept();
    expect(browser).not.toHaveBeenCalled();
  });

  it("shows a write at once, sends the difference from what the account holds, and then shows the saved rows", async () => {
    const account = madeUpAccount(["ORBIT"]);
    const answer = later<Sent<string[]>>();
    account.send.mockImplementationOnce(async () => answer.promise);
    const { store } = open(account);
    await store.ready();

    store.write(["ORBIT", "motel"]);
    expect(store.read()).toEqual(["ORBIT", "motel"]);
    expect(account.send).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(account.send).toHaveBeenCalledWith(TESS, ["ORBIT"], ["ORBIT", "motel"]);

    answer.resolve({ ok: true, value: ["ORBIT", "MOTEL"] });
    expect(await store.outcome()).toEqual({ kept: true });
    expect(store.read()).toEqual(["ORBIT", "MOTEL"]);
  });

  it("sends one write after another, each as the difference from what the one before it saved", async () => {
    const account = madeUpAccount();
    const { store } = open(account);
    await store.ready();

    store.write(["orbit"]);
    store.write(["orbit", "motel"]);
    expect(await store.kept()).toBe(true);
    expect(account.sent).toEqual([
      { person: TESS, before: [], after: ["orbit"] },
      { person: TESS, before: ["ORBIT"], after: ["orbit", "motel"] },
    ]);
    expect(store.read()).toEqual(["ORBIT", "MOTEL"]);
  });

  it("takes a refused write back off the screen, shows what the account holds, and gives the reason", async () => {
    const account = madeUpAccount(["orbit"]);
    const { store } = open(account);
    await store.ready();
    account.send.mockResolvedValueOnce({ ok: false, reason: FULL });

    store.write(["orbit", "motel"]);
    expect(store.read()).toEqual(["orbit", "motel"]);
    expect(await store.outcome()).toEqual({ kept: false, reason: FULL });
    expect(await store.kept()).toBe(false);
    // Read again from the account, not worked out here.
    expect(account.load).toHaveBeenCalledTimes(2);
    expect(store.read()).toEqual(["orbit"]);
    expect(store.status()).toBe("ready");
  });

  it("drops a write that was waiting behind one the account refused", async () => {
    const account = madeUpAccount(["orbit"]);
    const { store } = open(account);
    await store.ready();
    account.send.mockResolvedValueOnce({ ok: false, reason: FULL });

    store.write(["orbit", "motel"]);
    store.write(["orbit", "motel", "pier"]);
    expect(await store.outcome()).toEqual({ kept: false, reason: NOT_SAVED });
    expect(account.send).toHaveBeenCalledTimes(1);
    expect(store.read()).toEqual(["orbit"]);
  });

  it("shows nothing, and writes nothing, when the account cannot be read after a refused write", async () => {
    const account = madeUpAccount(["orbit"]);
    const { store } = open(account);
    await store.ready();
    account.send.mockResolvedValueOnce({ ok: false, reason: FULL });
    account.load.mockResolvedValueOnce("failed");

    store.write(["orbit", "motel"]);
    expect(await store.kept()).toBe(false);
    expect(store.status()).toBe("failed");
    expect(store.read()).toEqual([]);
  });

  it("is failed, not empty, when the server cannot say what the person has, and asks again on retry", async () => {
    const account = madeUpAccount(["orbit"]);
    account.load.mockResolvedValueOnce("failed");
    const { store } = open(account);
    await expect(store.ready()).rejects.toThrow();
    expect(store.status()).toBe("failed");
    expect(store.isReady()).toBe(false);
    expect(store.read()).toBe(NOTHING);

    // Nothing can be written to a value that was not read.
    store.write(["motel"]);
    expect(await store.outcome()).toEqual({ kept: false, reason: NOT_SAVED });
    expect(account.send).not.toHaveBeenCalled();

    store.retry();
    expect(store.status()).toBe("loading");
    await store.ready();
    expect(store.read()).toEqual(["orbit"]);
  });

  it("ignores an answer that comes back after a newer question", async () => {
    const account = madeUpAccount(["orbit"]);
    const slow = later<AccountValue<string[]>>();
    account.load.mockImplementationOnce(async () => slow.promise);
    const { store, stop } = open(account);
    // The page is left and opened again before the first answer came.
    stop();
    store.subscribe(() => {});
    await store.ready();
    expect(store.read()).toEqual(["orbit"]);

    slow.resolve({ keptIn: "account", person: MARA, value: ["mara's"] });
    await Promise.resolve();
    expect(store.read()).toEqual(["orbit"]);
  });

  it("reads the account again when another tab saved, and tells the other tabs when this one did", async () => {
    const account = madeUpAccount(["orbit"]);
    const others = tabs();
    const { store } = open(account, { tabs: others });
    await store.ready();

    account.held = ["orbit", "motel"];
    others.anotherTabSaved();
    await vi.waitFor(() => expect(store.read()).toEqual(["orbit", "motel"]));

    store.write(["orbit"]);
    await store.kept();
    expect(others.announced).toBe(1);
  });

  it("forgets everything when the last screen stops listening", async () => {
    const account = madeUpAccount(["orbit"]);
    const { store, stop } = open(account);
    await store.ready();
    stop();
    expect(store.read()).toBe(NOTHING);
    expect(store.keptIn()).toBeNull();
  });

  it("starts again, with nothing on screen meanwhile, when the server says someone else is signed in", async () => {
    const account = madeUpAccount(["orbit"]);
    const { store } = open(account);
    await store.ready();
    account.send.mockImplementationOnce(async () => {
      account.person = MARA;
      account.held = ["mara's"];
      return { ok: false, reason: "You’re signed in as someone else in this browser now. Reload the page.", someoneElse: true };
    });

    store.write(["orbit", "motel"]);
    expect(await store.kept()).toBe(false);
    await store.ready();
    expect(store.read()).toEqual(["mara's"]);
  });

  it("starts again when this browser's sign-in names another person", async () => {
    const account = madeUpAccount(["orbit"]);
    let tell: (id: string | null) => void = () => {};
    const reader: Reader = { now: async () => TESS, watch: (onPerson) => ((tell = onPerson), () => {}) };
    const { store } = open(account, { reader });
    await store.ready();

    tell(TESS);
    expect(store.read()).toEqual(["orbit"]);

    account.person = MARA;
    account.held = ["mara's"];
    tell(MARA);
    // Tess's list goes at once, before the server has answered.
    expect(store.read()).toBe(NOTHING);
    await store.ready();
    expect(store.read()).toEqual(["mara's"]);
  });
});

describe("where the browser keeps the value", () => {
  it("uses the browser's own store once the server says so", async () => {
    const account = madeUpAccount();
    account.load.mockResolvedValue({ keptIn: "browser" });
    const kept = inMemory(["orbit"]);
    const { store, onChange } = open(account, { browser: () => kept });
    await store.ready();
    expect(store.keptIn()).toBe("browser");
    expect(store.read()).toEqual(["orbit"]);

    store.write(["orbit", "motel"]);
    expect(kept.read()).toEqual(["orbit", "motel"]);
    expect(await store.outcome()).toEqual({ kept: true });
    expect(account.send).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();
  });

  it("asks nobody on a copy with no sign-in keys, and is ready from the start", () => {
    const account = madeUpAccount();
    const kept = inMemory(["orbit"]);
    const store = createAccountOrBrowserStore({ hasSignIn: false, account, browser: () => kept, empty: NOTHING, tabs: tabs(), reader: null });
    expect(store.isReady()).toBe(true);
    expect(store.read()).toEqual(["orbit"]);
    store.write(["motel"]);
    expect(kept.read()).toEqual(["motel"]);

    const stop = store.subscribe(() => {});
    stop();
    expect(store.read()).toEqual(["motel"]);
    expect(account.load).not.toHaveBeenCalled();
  });
});
