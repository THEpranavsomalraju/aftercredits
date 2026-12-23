import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reader } from "@/lib/logs/reader";
import { cannotKeepFilms, type AccountLists, type ListsKeeper, type SentLists } from "./account";
import type { ListChanges } from "./changes";
import { addFilm, createList, deleteList, renameList, type FilmList } from "./model";
import { createListsStore, createMyLists, LISTS_KEY, listsAreRead, listsKeptIn, NO_LISTS, type OtherTabs } from "./store";

// The store that decides where a person's lists are kept. Every person, film and list here is made up, and the
// account is a made-up keeper.

const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const MARA = "7f0c3a52-1111-4222-8333-444455557777";
const NOW = "2026-12-22T10:00:00.000Z";
const NOIR = "00000000-0000-4000-8000-000000000001";
const HEIST = "00000000-0000-4000-8000-000000000002";
const film = (tmdbId: number) => ({ filmId: `tmdb-${tmdbId}`, title: `Film ${tmdbId}`, inCatalogue: true, tmdbId });

const noir: FilmList[] = addFilm(createList([], { id: NOIR, name: "Noir" }, NOW), NOIR, film(5), NOW);
/** What a browser held from before: someone's lists, perhaps another person's. */
const LEFT_IN_BROWSER = JSON.stringify(createList([], { id: HEIST, name: "Somebody else’s heists" }, NOW));

/** The browser's storage, counting every time the lists' key is read or written. */
function browser(kept: Record<string, string> = {}) {
  const items = new Map(Object.entries(kept));
  const touched: string[] = [];
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (touched.push(`get ${key}`), items.get(key) ?? null),
    setItem: (key: string, value: string) => (touched.push(`set ${key}`), void items.set(key, value)),
    removeItem: (key: string) => (touched.push(`remove ${key}`), void items.delete(key)),
  });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  return { items, touched };
}

/** An account that holds lists, takes every change, and answers with each list as it was sent. `answers` replaces what it says. */
function account(start: FilmList[] = noir, person = TESS) {
  const state = { held: start, person, sent: [] as { person: string; changes: ListChanges }[], loads: 0 };
  const answers: { load: (() => Promise<AccountLists>)[]; send: ((changes: ListChanges) => Promise<SentLists>)[] } = { load: [], send: [] };
  const keeper: ListsKeeper = {
    async load() {
      state.loads++;
      const next = answers.load.shift();
      return next ? next() : { keptIn: "account", person: state.person, lists: state.held };
    },
    async send(as, changes) {
      state.sent.push({ person: as, changes });
      const next = answers.send.shift();
      if (next) return next(changes);
      // The server's rows are new objects, with a name it tidied itself.
      const saved = new Map([...changes.made, ...changes.changed.map((change) => ({ id: change.id }) as FilmList)].map((list) => [list.id.toLowerCase(), list]));
      return { ok: true, saved: new Map([...saved].filter(([, list]) => "name" in list)) };
    },
  };
  return { keeper, state, answers };
}

const noTabs = (): OtherTabs & { announced: number; saved: () => void } => {
  let onSaved = () => {};
  const tabs = {
    announced: 0,
    watch: (listener: () => void) => ((onSaved = listener), () => {}),
    announce: () => void tabs.announced++,
    saved: () => onSaved(),
  };
  return tabs;
};

/** A sign-in that says nothing until `says` is called. */
function signIn(): Reader & { says: (id: string | null) => void } {
  let tell: (id: string | null) => void = () => {};
  return { now: async () => "unknown", watch: (onPerson) => ((tell = onPerson), () => {}), says: (id) => tell(id) };
}

/** Lets every promise that is ready run. */
const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

beforeEach(() => void browser({ [LISTS_KEY]: LEFT_IN_BROWSER }));
afterEach(() => vi.unstubAllGlobals());

describe("where the lists are kept", () => {
  it("keeps them in the browser, at once, on a laptop with no sign-in keys", () => {
    const { items } = browser();
    const { keeper, state } = account();
    const store = createMyLists(false, keeper, createListsStore, noTabs(), null);
    store.subscribe(() => {});

    expect(store.status()).toBe("ready");
    expect(store.keptIn()).toBe("browser");
    store.write(noir);
    expect(JSON.parse(items.get(LISTS_KEY) ?? "")).toEqual(noir);
    expect(store.read()).toEqual(noir);
    expect(state.loads).toBe(0);
  });

  it("keeps them in the browser when the server says this copy has no database", async () => {
    const { items } = browser();
    const { keeper, answers, state } = account();
    answers.load.push(async () => ({ keptIn: "browser" }));
    const store = createMyLists(true, keeper, createListsStore, noTabs(), signIn());
    store.subscribe(() => {});
    expect(store.status()).toBe("loading");
    await store.ready();

    expect(store.keptIn()).toBe("browser");
    store.write(noir);
    expect(JSON.parse(items.get(LISTS_KEY) ?? "")).toEqual(noir);
    expect(state.sent).toEqual([]);
    expect(await store.kept()).toBe(true);
  });

  it("shows what the account holds, and never reads or writes what the browser kept", async () => {
    const { touched, items } = browser({ [LISTS_KEY]: LEFT_IN_BROWSER });
    const { keeper } = account();
    const inBrowser = vi.fn(createListsStore);
    const store = createMyLists(true, keeper, inBrowser, noTabs(), signIn());
    const onChange = vi.fn();
    store.subscribe(onChange);
    expect(store.read()).toBe(NO_LISTS);
    await store.ready();

    expect(store.keptIn()).toBe("account");
    expect(store.read()).toEqual(noir);
    expect(onChange).toHaveBeenCalled();

    store.write(renameList(store.read(), NOIR, "Night films", NOW));
    store.write(deleteList(store.read(), NOIR));
    expect(await store.kept()).toBe(true);

    expect(inBrowser).not.toHaveBeenCalled();
    expect(touched).toEqual([]);
    expect(items.get(LISTS_KEY)).toBe(LEFT_IN_BROWSER);
  });

  it("tells a plain browser store from one that may still be reading", async () => {
    const { keeper } = account();
    const store = createMyLists(true, keeper, createListsStore, noTabs(), signIn());
    expect([listsAreRead(createListsStore()), listsKeptIn(createListsStore())]).toEqual([true, "browser"]);
    expect([listsAreRead(store), listsKeptIn(store)]).toEqual([false, null]);
    store.subscribe(() => {});
    await store.ready();
    expect([listsAreRead(store), listsKeptIn(store)]).toEqual([true, "account"]);
  });
});

describe("an account that cannot be read", () => {
  it("is failed and shows nothing, never no lists, takes no write, and reads again on retry", async () => {
    const { keeper, answers, state } = account();
    answers.load.push(async () => "failed");
    const store = createMyLists(true, keeper, createListsStore, noTabs(), signIn());
    store.subscribe(() => {});
    await expect(store.ready()).rejects.toThrow();

    expect(store.status()).toBe("failed");
    expect(store.keptIn()).toBeNull();
    store.write(noir);
    expect(store.read()).toBe(NO_LISTS);
    expect(state.sent).toEqual([]);

    store.retry();
    expect(store.status()).toBe("loading");
    await store.ready();
    expect(store.status()).toBe("ready");
    expect(store.read()).toEqual(noir);
  });
});

describe("writing to the account", () => {
  async function ready(start: FilmList[] = noir) {
    const made = account(start);
    const tabs = noTabs();
    const reader = signIn();
    const store = createMyLists(true, made.keeper, createListsStore, tabs, reader);
    const onChange = vi.fn();
    const stop = store.subscribe(onChange);
    await store.ready();
    return { ...made, store, tabs, reader, onChange, stop };
  }

  it("shows a change at once, sends what differs as the person the lists were read for, and then shows the saved row", async () => {
    const { store, state, answers, tabs } = await ready();
    const fromServer: FilmList = { ...noir[0], name: "Night films", updatedAt: "2026-12-22T10:00:01.000Z" };
    answers.send.push(async () => ({ ok: true, saved: new Map([[NOIR, fromServer]]) }));

    store.write(renameList(store.read(), NOIR, "Night films", NOW));
    expect(store.read()[0].name).toBe("Night films");
    expect(await store.kept()).toBe(true);

    expect(state.sent).toEqual([{ person: TESS, changes: { made: [], removed: [], changed: [{ id: NOIR, details: { name: "Night films" }, films: null }] } }]);
    expect(store.read()).toEqual([fromServer]);
    expect(store.read()[0]).toBe(fromServer);
    expect(store.notSaved()).toBeNull();
    expect(tabs.announced).toBe(1);
  });

  it("takes back a refused write, shows what the account holds, and gives the reason", async () => {
    const { store, answers, state } = await ready();
    const full = "You have as many lists as an account holds. Delete one first.";
    answers.send.push(async () => ({ ok: false, reason: full, sentSome: false }));

    store.write(createList(store.read(), { id: HEIST, name: "Heists" }, NOW));
    expect(store.read().map((list) => list.name)).toEqual(["Heists", "Noir"]);
    expect(await store.kept()).toBe(false);

    expect(store.read()).toEqual(noir);
    expect(store.notSaved()).toBe(full);
    expect(store.status()).toBe("ready");
    // Read once to start with, and once more to see what was really saved.
    expect(state.loads).toBe(2);

    // The next write that is kept takes the line away.
    store.write(renameList(store.read(), NOIR, "Night films", NOW));
    expect(await store.kept()).toBe(true);
    expect(store.notSaved()).toBeNull();
  });

  it("counts a write of the lists as the account already holds them as kept, sends nothing, and takes the reason away", async () => {
    const { store, answers, state } = await ready();
    answers.send.push(async () => ({ ok: false, reason: "That film wasn’t found, so it wasn’t added.", sentSome: true }));
    store.write(addFilm(store.read(), NOIR, film(6), NOW));
    expect(await store.kept()).toBe(false);
    const sent = state.sent.length;

    // The list window saves the list again, as it is kept now.
    store.write(store.read());
    expect(await store.kept()).toBe(true);
    expect(store.notSaved()).toBeNull();
    expect(state.sent).toHaveLength(sent);
  });

  it("is failed, and shows no lists, when the account cannot be read after a write that was not saved", async () => {
    const { store, answers } = await ready();
    answers.send.push(async () => ({ ok: false, reason: "The site didn’t answer.", sentSome: false }));
    answers.load.push(async () => "failed");

    store.write(deleteList(store.read(), NOIR));
    expect(await store.kept()).toBe(false);
    expect(store.status()).toBe("failed");
    expect(store.read()).toBe(NO_LISTS);
  });

  it("sends one request after another, and a change made meanwhile goes in the next one", async () => {
    const { store, state, answers } = await ready();
    let answer: (sent: SentLists) => void = () => {};
    answers.send.push(() => new Promise((resolve) => (answer = resolve)));

    store.write(renameList(store.read(), NOIR, "Night films", NOW));
    await settle();
    store.write(addFilm(store.read(), NOIR, film(6), NOW));
    store.write(addFilm(store.read(), NOIR, film(7), NOW));
    await settle();
    expect(state.sent).toHaveLength(1);

    answer({ ok: true, saved: new Map([[NOIR, { ...noir[0], name: "Night films" }]]) });
    expect(await store.kept()).toBe(true);

    // Both films in one request, and the name is not sent again.
    expect(state.sent).toHaveLength(2);
    expect(state.sent[1].changes.changed).toEqual([{ id: NOIR, details: null, films: [5, 6, 7].map((tmdbId) => ({ tmdbId, note: "", addedAt: NOW })) }]);
    expect(store.read()[0].entries.map((entry) => entry.film.tmdbId)).toEqual([5, 6, 7]);
  });

  it("leaves out a film an account cannot keep, and says so", async () => {
    const { store, state } = await ready();
    store.write(addFilm(store.read(), NOIR, { filmId: "orbit", title: "Orbit", inCatalogue: true }, NOW));

    expect(store.notSaved()).toBe(cannotKeepFilms(1));
    expect(store.read()).toEqual(noir);
    expect(await store.kept()).toBe(true);
    expect(state.sent).toEqual([]);
  });

  it("starts again for whoever is signed in when the server says the person changed, and shows nothing of the person before", async () => {
    const { store, state, answers } = await ready();
    const maras = createList([], { id: HEIST, name: "Mara’s heists" }, NOW);
    answers.send.push(async () => {
      state.held = maras;
      state.person = MARA;
      return { ok: false, reason: "You’re signed in as someone else in this browser now. Reload the page.", sentSome: false, someoneElse: true };
    });

    store.write(renameList(store.read(), NOIR, "Night films", NOW));
    await settle();
    await store.ready();

    expect(store.read()).toEqual(maras);
    // What comes next is written as Mara.
    store.write(deleteList(store.read(), HEIST));
    await store.kept();
    expect(state.sent[1]).toEqual({ person: MARA, changes: { made: [], removed: [HEIST], changed: [] } });
  });

  it("takes the lists off the screen at once when the sign-in names another person", async () => {
    const { store, state, reader } = await ready();
    reader.says(TESS);
    expect(store.read()).toEqual(noir);

    state.held = NO_LISTS;
    state.person = MARA;
    reader.says(MARA);
    expect(store.read()).toBe(NO_LISTS);
    expect(store.status()).toBe("loading");
    await store.ready();
    expect(store.read()).toBe(NO_LISTS);
    expect(store.status()).toBe("ready");
  });

  it("reads the account again when another tab saved, and waits when this one is sending", async () => {
    const { store, state, tabs, answers } = await ready();
    const fromOtherTab = renameList(noir, NOIR, "Renamed elsewhere", NOW);
    state.held = fromOtherTab;
    tabs.saved();
    await settle();
    expect(store.read()).toEqual(fromOtherTab);

    let answer: (sent: SentLists) => void = () => {};
    answers.send.push(() => new Promise((resolve) => (answer = resolve)));
    store.write(addFilm(store.read(), NOIR, film(6), NOW));
    await settle();
    const loads = state.loads;
    tabs.saved();
    await settle();
    expect(state.loads).toBe(loads);

    state.held = addFilm(fromOtherTab, NOIR, film(6), NOW);
    answer({ ok: true, saved: new Map() });
    await store.kept();
    await settle();
    expect(state.loads).toBe(loads + 1);
    expect(store.read()).toEqual(state.held);
  });

  it("ignores an answer that comes after the screens stopped listening, and still sends what was written", async () => {
    const { store, state, answers, stop } = await ready();
    let answer: (sent: SentLists) => void = () => {};
    answers.send.push(() => new Promise((resolve) => (answer = resolve)));

    store.write(deleteList(store.read(), NOIR));
    await settle();
    expect(state.sent).toHaveLength(1);
    // The screen that deleted the list closes, and the next one opens before the server has answered.
    stop();
    expect(store.read()).toBe(NO_LISTS);
    expect(store.status()).toBe("loading");
    store.subscribe(() => {});
    await settle();
    // The account is not read while a write is on its way, or the deleted list would come back.
    expect(state.loads).toBe(1);

    state.held = NO_LISTS;
    answer({ ok: true, saved: new Map() });
    await store.ready();
    expect(state.loads).toBe(2);
    expect(store.read()).toBe(NO_LISTS);
    expect(store.status()).toBe("ready");
  });

  it("says why on the next screen when a write it left behind was refused", async () => {
    const { store, answers, stop } = await ready();
    let answer: (sent: SentLists) => void = () => {};
    answers.send.push(() => new Promise((resolve) => (answer = resolve)));

    store.write(deleteList(store.read(), NOIR));
    await settle();
    stop();
    store.subscribe(() => {});
    answer({ ok: false, reason: "The site didn’t answer, so this may not be saved.", sentSome: false });
    await store.ready();

    expect(store.read()).toEqual(noir);
    expect(store.notSaved()).toBe("The site didn’t answer, so this may not be saved.");
  });
});
