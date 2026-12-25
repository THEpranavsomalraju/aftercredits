import { describe, expect, it } from "vitest";
import { LIST_FILMS_MAX, LISTS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { keepWhole, latestWholeImport, undoWhole, type Everything } from "@/lib/import/whole";
import type { FilmList } from "@/lib/lists/model";
import type { SavedFilm } from "@/lib/saved/model";
import { finishRestore, mergeLists, mergeSaved, takeBackRestored } from "./restore";
import type { SourceFilm } from "./types";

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
    expect(merge).toMatchObject({ alreadySaved: 1, noRoom: 0 });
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

describe("mergeLists", () => {
  it("adds a list that is not there, whole", () => {
    const noir = filmList("noir", [entry("motel", "The ending.")]);
    const merge = mergeLists([filmList("mine", [])], [noir]);
    expect(merge.lists).toEqual([filmList("mine", []), noir]);
    expect(merge.added).toEqual([{ listId: "noir", made: true, filmIds: ["motel"] }]);
  });

  it("changes nothing when the same download comes back twice", () => {
    const noir = filmList("noir", [entry("motel")]);
    const once = mergeLists([], [noir]);
    const twice = mergeLists(once.lists, [noir]);
    expect(twice.lists).toBe(once.lists);
    expect(twice).toMatchObject({ added: [], alreadyHere: 1 });
  });

  it("gives a list already there only the films it lacks, and keeps its name, order and notes", () => {
    const mine = filmList("noir", [entry("motel", "My note")], "Noir, renamed");
    const merge = mergeLists([mine], [filmList("noir", [entry("orbit"), entry("motel", "Old note")], "Noir")]);
    expect(merge.lists).toEqual([filmList("noir", [entry("motel", "My note"), entry("orbit")], "Noir, renamed")]);
    expect(merge.added).toEqual([{ listId: "noir", made: false, filmIds: ["orbit"] }]);
  });

  it("holds to the limits on lists and on films in a list", () => {
    const every = Array.from({ length: LISTS_MAX }, (_, n) => filmList(`list-${n}`, []));
    expect(mergeLists(every, [filmList("one-more", [])])).toMatchObject({ lists: every, added: [], noRoom: 1 });

    const full = filmList("big", Array.from({ length: LIST_FILMS_MAX }, (_, n) => entry(`film-${n}`)));
    const merge = mergeLists([full], [filmList("big", [entry("extra")])]);
    expect(merge.lists).toEqual([full]);
    expect(merge.added).toEqual([]);
  });
});

describe("takeBackRestored", () => {
  it("takes out the saved films, the lists and the films a restore put back, and leaves the rest", () => {
    const saved = mergeSaved([savedFilm("mine")], [savedFilm("motel")]);
    const before = [filmList("noir", [entry("motel", "My note")])];
    const lists = mergeLists(before, [filmList("noir", [entry("orbit")]), filmList("westerns", [entry("dust")]), filmList("empty", [])]);
    const restored = { saved: saved.added.map(({ filmId, savedAt }) => ({ filmId, savedAt })), lists: lists.added };

    expect(takeBackRestored(saved.list, lists.lists, restored)).toEqual({ saved: [savedFilm("mine")], lists: before });
  });

  it("leaves a film the person saved again themself, and a restored list they have added to", () => {
    const savedAgain = [savedFilm("motel", { savedAt: NOW })];
    const grown = [filmList("westerns", [entry("dust"), entry("my-own")])];
    const restored = { saved: [{ filmId: "motel", savedAt: THEN }], lists: [{ listId: "westerns", made: true, filmIds: ["dust"] }] };

    const back = takeBackRestored(savedAgain, grown, restored);
    expect(back.saved).toBe(savedAgain);
    expect(back.lists).toEqual([filmList("westerns", [entry("my-own")])]);
  });
});

describe("finishRestore, with keepWhole and undoWhole", () => {
  const nothing: Everything = { logs: [], saved: [], lists: [], trail: { aside: [], imports: [] } };
  const orbit = { tmdbId: 101, title: "Orbit", year: 2019 };
  const entries = [{ id: "log-1", loggedAt: THEN, watchedOn: "2026-03-01", rating: 4, text: "", where: "The Rex", onlyMe: true as const }];
  const films: SourceFilm[] = [{ title: "Orbit", year: 2019, rating: 4, review: null, known: orbit, entries }];
  const whole = { films, diary: [], warnings: [], wanted: [], lists: [] };
  const extras = { wantToWatch: [savedFilm("motel")], lists: [filmList("noir", [entry("dust", "The ending.")])] };

  function restore(before: Everything, importId: string, now: string, withExtras = extras) {
    const choice = { whole, chosen: [orbit], skipped: new Set<number>() };
    const kept = keepWhole(before, choice, importId, now, () => "unused");
    return finishRestore(kept, { extras: withExtras }, importId, now);
  }

  it("brings each log back as the log it was, puts the rest back as it was, and counts it all", () => {
    const { after, summary } = restore(nothing, "a", NOW);

    // The log keeps its own id and the moment it was first made. Only the import is new.
    expect(after.logs).toEqual([{ ...entries[0], film: { filmId: "tmdb-101", ...orbit }, importId: "a" }]);
    // The moment each was first saved or added comes back with it.
    expect(after.saved).toEqual(extras.wantToWatch);
    expect(after.lists).toEqual(extras.lists);
    expect(summary).toMatchObject({ films: { added: 1, logs: 1 }, want: { added: 1 }, lists: { added: 1 } });
    expect(latestWholeImport(after)).toEqual({ importId: "a", films: 1, want: 1, lists: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false, putBack: 0 });
  });

  it("changes nothing the second time", () => {
    const once = restore(nothing, "a", NOW).after;
    const { after, summary } = restore(once, "b", "2026-12-23T10:00:00.000Z");
    expect(after).toEqual(once);
    expect(after.logs).toBe(once.logs);
    expect(summary).toMatchObject({ films: { added: 0, logs: 0, alreadyKept: 1 }, want: { added: 0, alreadySaved: 1 }, lists: { added: 0, alreadyHere: 1 } });
  });

  it("is undone exactly, and what the person had or added themself stays", () => {
    const mine: Everything = { ...nothing, saved: [savedFilm("mine")], lists: [filmList("own", [entry("kite")])] };
    const { after } = restore(mine, "a", NOW);
    const added = { ...after, saved: [...after.saved, savedFilm("later", { savedAt: NOW })] };

    const undone = undoWhole(added, "a");
    expect(undone.logs).toEqual([]);
    expect(undone.saved).toEqual([savedFilm("mine"), savedFilm("later", { savedAt: NOW })]);
    expect(undone.lists).toEqual(mine.lists);
    expect(undone.trail.imports).toEqual([]);
  });

  it("is undone whole from a browser that did not run it, by the account's record of it (#358)", () => {
    const { after } = restore(nothing, "a", NOW);
    const other: Everything = { ...after, trail: nothing.trail };
    expect(latestWholeImport(other, after.trail.imports)).toEqual({ importId: "a", films: 1, want: 1, lists: 1, putBack: 0, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false });
    expect(undoWhole(other, "a", after.trail.imports)).toEqual(nothing);
    // A download that only put films back has no log in the account to name it. The record alone offers its undo.
    const noLogs: Everything = { ...other, logs: [] };
    expect(latestWholeImport(noLogs)).toBeNull();
    expect(latestWholeImport(noLogs, after.trail.imports)).toMatchObject({ importId: "a", films: 0, want: 1, lists: 1 });
  });

  it("leaves a record to undo by even when the download had no films to keep", () => {
    const kept = keepWhole(nothing, { whole: { ...whole, films: [] }, chosen: [], skipped: new Set() }, "a", NOW, () => "unused");
    const { after } = finishRestore(kept, { extras }, "a", NOW);
    expect(latestWholeImport(after)).toEqual({ importId: "a", films: 0, want: 1, lists: 1, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false, putBack: 0 });
    expect(undoWhole(after, "a")).toMatchObject({ saved: [], lists: [] });
  });
});
