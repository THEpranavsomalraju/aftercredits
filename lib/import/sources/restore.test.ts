import { afterEach, describe, expect, it, vi } from "vitest";
import { LIST_FILMS_MAX, LISTS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import type { FilmList } from "@/lib/lists/model";
import { createListsStore } from "@/lib/lists/store";
import type { SavedFilm } from "@/lib/saved/model";
import { createSavedStore } from "@/lib/saved/store";
import { mergeLists, mergeSaved, restoreExtras, restoredAnything, takeBackLists, takeBackSaved, undoRestore } from "./restore";

// Made-up films and lists.
const THEN = "2026-11-01T10:00:00.000Z";
const NOW = "2026-12-22T10:00:00.000Z";

const savedFilm = (filmId: string, more: Partial<SavedFilm> = {}): SavedFilm => ({ filmId, savedAt: THEN, title: filmId, inCatalogue: true, ...more });
const entry = (filmId: string, note = "") => ({ film: { filmId, title: filmId, inCatalogue: true }, note, addedAt: THEN });
const filmList = (id: string, entries: FilmList["entries"], name = id): FilmList => ({
  id,
  name,
  description: "",
  ranked: false,
  createdAt: THEN,
  updatedAt: THEN,
  entries,
});

describe("mergeSaved", () => {
  it("adds the films that are not there, with the moment they were first saved", () => {
    const merge = mergeSaved([savedFilm("orbit", { savedAt: NOW })], [savedFilm("orbit"), savedFilm("motel")]);
    expect(merge.list).toEqual([savedFilm("orbit", { savedAt: NOW }), savedFilm("motel")]);
    expect(merge.added).toEqual([savedFilm("motel")]);
    expect(merge.noRoom).toBe(0);
  });

  it("knows the same film by its TMDB id too, and hands back the same list when nothing is new", () => {
    const current = [savedFilm("tmdb-7", { tmdbId: 7 })];
    const merge = mergeSaved(current, [savedFilm("seven", { tmdbId: 7 })]);
    expect(merge.list).toBe(current);
    expect(merge.added).toEqual([]);
  });

  it("stops at the limit and counts what did not fit", () => {
    const full = Array.from({ length: SAVED_FILMS_MAX - 1 }, (_, n) => savedFilm(`film-${n}`));
    const merge = mergeSaved(full, [savedFilm("a"), savedFilm("b"), savedFilm("c")]);
    expect(merge.list).toHaveLength(SAVED_FILMS_MAX);
    expect(merge.added).toEqual([savedFilm("a")]);
    expect(merge.noRoom).toBe(2);
  });
});

describe("takeBackSaved", () => {
  it("takes out only what the merge added", () => {
    const merge = mergeSaved([savedFilm("orbit")], [savedFilm("motel")]);
    expect(takeBackSaved(merge.list, merge.added)).toEqual([savedFilm("orbit")]);
  });

  it("leaves a film the person saved again themself", () => {
    const savedAgain = [savedFilm("motel", { savedAt: NOW })];
    expect(takeBackSaved(savedAgain, [savedFilm("motel")])).toBe(savedAgain);
  });
});

describe("mergeLists", () => {
  it("adds a list that is not there, whole", () => {
    const noir = filmList("noir", [entry("motel", "The ending.")]);
    const merge = mergeLists([filmList("mine", [])], [noir]);
    expect(merge.lists).toEqual([filmList("mine", []), noir]);
    expect(merge.addedLists).toEqual(["noir"]);
    expect(merge.addedFilms).toEqual([]);
  });

  it("changes nothing when the same download comes back twice", () => {
    const noir = filmList("noir", [entry("motel")]);
    const once = mergeLists([], [noir]);
    const twice = mergeLists(once.lists, [noir]);
    expect(twice.lists).toBe(once.lists);
    expect(twice.addedLists).toEqual([]);
    expect(twice.addedFilms).toEqual([]);
  });

  it("gives a list already there only the films it lacks, and keeps its name, order and notes", () => {
    const mine = filmList("noir", [entry("motel", "My note")], "Noir, renamed");
    const merge = mergeLists([mine], [filmList("noir", [entry("orbit"), entry("motel", "Old note")], "Noir")]);
    expect(merge.lists).toEqual([filmList("noir", [entry("motel", "My note"), entry("orbit")], "Noir, renamed")]);
    expect(merge.addedFilms).toEqual([{ listId: "noir", film: { filmId: "orbit", tmdbId: undefined } }]);
  });

  it("holds to the limits on lists and on films in a list", () => {
    const every = Array.from({ length: LISTS_MAX }, (_, n) => filmList(`list-${n}`, []));
    expect(mergeLists(every, [filmList("one-more", [])])).toMatchObject({ lists: every, addedLists: [], noRoom: 1 });

    const full = filmList("big", Array.from({ length: LIST_FILMS_MAX }, (_, n) => entry(`film-${n}`)));
    const merge = mergeLists([full], [filmList("big", [entry("extra")])]);
    expect(merge.lists).toEqual([full]);
    expect(merge.addedFilms).toEqual([]);
  });
});

describe("takeBackLists", () => {
  it("takes out the lists and the films a merge added, and leaves the rest", () => {
    const before = [filmList("noir", [entry("motel", "My note")])];
    const merge = mergeLists(before, [filmList("noir", [entry("orbit")]), filmList("westerns", [entry("dust")])]);
    expect(takeBackLists(merge.lists, merge)).toEqual(before);
  });

  it("hands back the same lists when the merge added nothing", () => {
    const lists = [filmList("noir", [])];
    expect(takeBackLists(lists, { addedLists: [], addedFilms: [] })).toBe(lists);
  });
});

describe("restoreExtras and undoRestore", () => {
  /** Stands in for the browser's storage. */
  function browser() {
    const items = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    });
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    return { saved: createSavedStore(), lists: createListsStore() };
  }

  afterEach(() => vi.unstubAllGlobals());

  it("puts both back into the stores, once, and can take them out again", () => {
    const stores = browser();
    stores.saved.write([savedFilm("mine")]);
    const extras = { wantToWatch: [savedFilm("motel")], lists: [filmList("noir", [entry("orbit")])] };

    const restored = restoreExtras(extras, stores);
    expect(restoredAnything(restored)).toBe(true);
    expect(stores.saved.read().map((film) => film.filmId).sort()).toEqual(["mine", "motel"]);
    expect(stores.lists.read()).toEqual(extras.lists);

    const again = restoreExtras(extras, stores);
    expect(restoredAnything(again)).toBe(false);
    expect(stores.saved.read()).toHaveLength(2);
    expect(stores.lists.read()).toHaveLength(1);

    undoRestore(restored, stores);
    expect(stores.saved.read()).toEqual([savedFilm("mine")]);
    expect(stores.lists.read()).toEqual([]);
  });
});
