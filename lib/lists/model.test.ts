import { describe, expect, it } from "vitest";
import {
  LIST_DESCRIPTION_MAX_CHARS,
  LIST_FILMS_MAX,
  LIST_NAME_MAX_CHARS,
  LIST_NOTE_MAX_CHARS,
  LISTS_MAX,
} from "@/lib/config";
import type { FilmToSave } from "@/lib/saved/model";
import {
  addFilm,
  createList,
  deleteList,
  describeList,
  dropPosition,
  findList,
  hasEveryList,
  hasFilm,
  isListFull,
  moveFilm,
  moveFilmDown,
  moveFilmUp,
  parseLists,
  positionOf,
  removeFilm,
  renameList,
  setNote,
  setRanked,
  tidyName,
  watchedCount,
  type FilmList,
} from "./model";

const MONDAY = "2026-12-21T10:00:00.000Z";
const TUESDAY = "2026-12-22T10:00:00.000Z";

// Made-up films. Each test changes only the parts it is about.
function film(filmId: string, parts: Partial<FilmToSave> = {}): FilmToSave {
  return { filmId, title: `Film ${filmId}`, inCatalogue: true, year: 2001, ...parts };
}

/** Lists holding one list, "noir", made on Monday with these films in this order. */
function listsWith(...filmIds: string[]): FilmList[] {
  let lists = createList([], { id: "noir", name: "Noir" }, MONDAY);
  for (const filmId of filmIds) lists = addFilm(lists, "noir", film(filmId), MONDAY);
  return lists;
}

/** The film ids of the "noir" list, in order. */
const order = (lists: FilmList[]) => lists[0].entries.map((entry) => entry.film.filmId);

describe("tidyName", () => {
  it("puts a name on one line with no space at either end", () => {
    expect(tidyName("  Slow \n  cinema  ")).toBe("Slow cinema");
    expect(tidyName("   ")).toBe("");
  });

  it("cuts a name to the longest allowed", () => {
    expect(tidyName("a".repeat(LIST_NAME_MAX_CHARS + 20))).toHaveLength(LIST_NAME_MAX_CHARS);
  });
});

describe("createList", () => {
  it("makes an empty, unranked list in front of the others", () => {
    const first = createList([], { id: "a", name: "First" }, MONDAY);
    const both = createList(first, { id: "b", name: "  Second ", description: " Films for rain. " }, TUESDAY);
    expect(both.map((list) => list.id)).toEqual(["b", "a"]);
    expect(both[0]).toEqual({
      id: "b",
      name: "Second",
      description: "Films for rain.",
      ranked: false,
      createdAt: TUESDAY,
      updatedAt: TUESDAY,
      entries: [],
    });
  });

  it("can make a ranked list", () => {
    expect(createList([], { id: "a", name: "Top ten", ranked: true }, MONDAY)[0].ranked).toBe(true);
  });

  it("changes nothing for an empty name, a taken id, or an id that is not a list id", () => {
    const lists = listsWith();
    expect(createList(lists, { id: "b", name: "   " }, MONDAY)).toBe(lists);
    expect(createList(lists, { id: "noir", name: "Again" }, MONDAY)).toBe(lists);
    expect(createList(lists, { id: "../profile", name: "Sneaky" }, MONDAY)).toBe(lists);
  });

  it("cuts a description to the longest allowed", () => {
    const [list] = createList([], { id: "a", name: "A", description: "d".repeat(LIST_DESCRIPTION_MAX_CHARS + 5) }, MONDAY);
    expect(list.description).toHaveLength(LIST_DESCRIPTION_MAX_CHARS);
  });

  it("stops at the most lists a person may have", () => {
    let lists: FilmList[] = [];
    for (let n = 0; n < LISTS_MAX; n++) lists = createList(lists, { id: `list-${n}`, name: `List ${n}` }, MONDAY);
    expect(lists).toHaveLength(LISTS_MAX);
    expect(hasEveryList(lists)).toBe(true);
    expect(createList(lists, { id: "one-more", name: "One more" }, MONDAY)).toBe(lists);
  });
});

describe("renameList, describeList and setRanked", () => {
  it("rename a list and stamp it with the moment of the change", () => {
    const [list] = renameList(listsWith(), "noir", "  Film  noir ", TUESDAY);
    expect(list.name).toBe("Film noir");
    expect(list.createdAt).toBe(MONDAY);
    expect(list.updatedAt).toBe(TUESDAY);
  });

  it("do not rename to an empty name, or to the same name", () => {
    const lists = listsWith();
    expect(renameList(lists, "noir", "  ", TUESDAY)).toBe(lists);
    expect(renameList(lists, "noir", "Noir", TUESDAY)).toBe(lists);
  });

  it("set a description, and take it away with an empty one", () => {
    const described = describeList(listsWith(), "noir", " Rain and regret.\nMostly rain. ", TUESDAY);
    expect(described[0].description).toBe("Rain and regret.\nMostly rain.");
    expect(describeList(described, "noir", "  ", TUESDAY)[0].description).toBe("");
    expect(describeList(described, "noir", "Rain and regret.\nMostly rain.", TUESDAY)).toBe(described);
  });

  it("turn the ranking on and off", () => {
    const lists = listsWith();
    const ranked = setRanked(lists, "noir", true, TUESDAY);
    expect(ranked[0].ranked).toBe(true);
    expect(ranked[0].updatedAt).toBe(TUESDAY);
    expect(setRanked(ranked, "noir", true, TUESDAY)).toBe(ranked);
    expect(setRanked(ranked, "noir", false, TUESDAY)[0].ranked).toBe(false);
  });

  it("change nothing for a list that does not exist", () => {
    const lists = listsWith();
    expect(renameList(lists, "gone", "Name", TUESDAY)).toBe(lists);
    expect(describeList(lists, "gone", "Words", TUESDAY)).toBe(lists);
    expect(setRanked(lists, "gone", true, TUESDAY)).toBe(lists);
  });

  it("leave the other lists exactly as they were", () => {
    const two = createList(listsWith("a"), { id: "other", name: "Other" }, MONDAY);
    const changed = renameList(two, "noir", "Renamed", TUESDAY);
    expect(changed[0]).toBe(two[0]);
    expect(changed[1].name).toBe("Renamed");
  });
});

describe("deleteList", () => {
  it("takes one list away", () => {
    const two = createList(listsWith(), { id: "other", name: "Other" }, MONDAY);
    expect(deleteList(two, "noir").map((list) => list.id)).toEqual(["other"]);
  });

  it("changes nothing for a list that does not exist", () => {
    const lists = listsWith();
    expect(deleteList(lists, "gone")).toBe(lists);
  });
});

describe("findList, hasFilm and positionOf", () => {
  it("find a list by its id", () => {
    const lists = listsWith();
    expect(findList(lists, "noir")).toBe(lists[0]);
    expect(findList(lists, "gone")).toBeUndefined();
  });

  it("find a film by our id or by its TMDB id", () => {
    const lists = addFilm(listsWith("a"), "noir", film("b", { tmdbId: 77 }), MONDAY);
    expect(positionOf(lists[0], { filmId: "b" })).toBe(1);
    expect(positionOf(lists[0], { filmId: "tmdb-77", tmdbId: 77 })).toBe(1);
    expect(positionOf(lists[0], { filmId: "c" })).toBe(-1);
    expect(hasFilm(lists[0], { filmId: "a" })).toBe(true);
    expect(hasFilm(lists[0], { filmId: "c" })).toBe(false);
  });
});

describe("addFilm", () => {
  it("puts a film at the end, with no note, and stamps the list", () => {
    const lists = addFilm(listsWith("a"), "noir", film("b"), TUESDAY);
    expect(order(lists)).toEqual(["a", "b"]);
    expect(lists[0].entries[1]).toEqual({ film: film("b"), note: "", addedAt: TUESDAY });
    expect(lists[0].updatedAt).toBe(TUESDAY);
  });

  it("does not add a film that is already in the list, under either id", () => {
    const lists = addFilm(listsWith(), "noir", film("a", { tmdbId: 5 }), MONDAY);
    expect(addFilm(lists, "noir", film("a"), TUESDAY)).toBe(lists);
    expect(addFilm(lists, "noir", film("tmdb-5", { tmdbId: 5 }), TUESDAY)).toBe(lists);
  });

  it("lets the same film be in two lists", () => {
    const two = createList(listsWith("a"), { id: "other", name: "Other" }, MONDAY);
    expect(addFilm(two, "other", film("a"), TUESDAY)[0].entries).toHaveLength(1);
  });

  it("stops at the most films a list may hold", () => {
    let lists = listsWith();
    for (let n = 0; n < LIST_FILMS_MAX; n++) lists = addFilm(lists, "noir", film(`f${n}`), MONDAY);
    expect(lists[0].entries).toHaveLength(LIST_FILMS_MAX);
    expect(isListFull(lists[0])).toBe(true);
    expect(addFilm(lists, "noir", film("one-more"), MONDAY)).toBe(lists);
  });

  it("changes nothing for a list that does not exist", () => {
    const lists = listsWith();
    expect(addFilm(lists, "gone", film("a"), MONDAY)).toBe(lists);
  });
});

describe("removeFilm", () => {
  it("takes a film out and keeps the order of the rest", () => {
    const lists = removeFilm(listsWith("a", "b", "c"), "noir", { filmId: "b" }, TUESDAY);
    expect(order(lists)).toEqual(["a", "c"]);
    expect(lists[0].updatedAt).toBe(TUESDAY);
  });

  it("changes nothing when the film is not in the list", () => {
    const lists = listsWith("a");
    expect(removeFilm(lists, "noir", { filmId: "z" }, TUESDAY)).toBe(lists);
  });
});

describe("moving a film", () => {
  it("moves it to a position and shifts the films between", () => {
    const lists = listsWith("a", "b", "c", "d");
    expect(order(moveFilm(lists, "noir", { filmId: "a" }, 2, TUESDAY))).toEqual(["b", "c", "a", "d"]);
    expect(order(moveFilm(lists, "noir", { filmId: "d" }, 0, TUESDAY))).toEqual(["d", "a", "b", "c"]);
    expect(moveFilm(lists, "noir", { filmId: "d" }, 0, TUESDAY)[0].updatedAt).toBe(TUESDAY);
  });

  it("takes a position past either end as that end", () => {
    const lists = listsWith("a", "b", "c");
    expect(order(moveFilm(lists, "noir", { filmId: "a" }, 99, TUESDAY))).toEqual(["b", "c", "a"]);
    expect(order(moveFilm(lists, "noir", { filmId: "c" }, -4, TUESDAY))).toEqual(["c", "a", "b"]);
  });

  it("changes nothing when the film is already there, or is not in the list", () => {
    const lists = listsWith("a", "b");
    expect(moveFilm(lists, "noir", { filmId: "b" }, 1, TUESDAY)).toBe(lists);
    expect(moveFilm(lists, "noir", { filmId: "z" }, 0, TUESDAY)).toBe(lists);
  });

  it("keeps each film's note with it", () => {
    const noted = setNote(listsWith("a", "b"), "noir", { filmId: "a" }, "The ending.", MONDAY);
    expect(moveFilm(noted, "noir", { filmId: "a" }, 1, TUESDAY)[0].entries[1].note).toBe("The ending.");
  });

  it("moves one place up or down", () => {
    const lists = listsWith("a", "b", "c");
    expect(order(moveFilmUp(lists, "noir", { filmId: "c" }, TUESDAY))).toEqual(["a", "c", "b"]);
    expect(order(moveFilmDown(lists, "noir", { filmId: "a" }, TUESDAY))).toEqual(["b", "a", "c"]);
  });

  it("does not move the first film up, the last film down, or a film that is not there", () => {
    const lists = listsWith("a", "b");
    expect(moveFilmUp(lists, "noir", { filmId: "a" }, TUESDAY)).toBe(lists);
    expect(moveFilmDown(lists, "noir", { filmId: "b" }, TUESDAY)).toBe(lists);
    expect(moveFilmUp(lists, "noir", { filmId: "z" }, TUESDAY)).toBe(lists);
    expect(moveFilmDown(lists, "gone", { filmId: "a" }, TUESDAY)).toBe(lists);
  });
});

describe("setNote", () => {
  it("sets the note on one film only", () => {
    const lists = setNote(listsWith("a", "b"), "noir", { filmId: "b" }, "  For the last shot. ", TUESDAY);
    expect(lists[0].entries.map((entry) => entry.note)).toEqual(["", "For the last shot."]);
    expect(lists[0].updatedAt).toBe(TUESDAY);
  });

  it("takes the note away with an empty one", () => {
    const noted = setNote(listsWith("a"), "noir", { filmId: "a" }, "Words", MONDAY);
    expect(setNote(noted, "noir", { filmId: "a" }, "   ", TUESDAY)[0].entries[0].note).toBe("");
  });

  it("cuts a note to the longest allowed", () => {
    const lists = setNote(listsWith("a"), "noir", { filmId: "a" }, "n".repeat(LIST_NOTE_MAX_CHARS + 30), TUESDAY);
    expect(lists[0].entries[0].note).toHaveLength(LIST_NOTE_MAX_CHARS);
  });

  it("changes nothing for the same note, or a film that is not in the list", () => {
    const noted = setNote(listsWith("a"), "noir", { filmId: "a" }, "Words", MONDAY);
    expect(setNote(noted, "noir", { filmId: "a" }, "Words", TUESDAY)).toBe(noted);
    expect(setNote(noted, "noir", { filmId: "z" }, "Words", TUESDAY)).toBe(noted);
  });
});

describe("watchedCount", () => {
  it("counts the films of the list that are in the log", () => {
    const [list] = listsWith("a", "b", "c");
    expect(watchedCount(list, new Set(["a", "c", "never-listed"]))).toBe(2);
  });

  it("is zero for an empty log or an empty list", () => {
    expect(watchedCount(listsWith("a")[0], new Set())).toBe(0);
    expect(watchedCount(listsWith()[0], new Set(["a"]))).toBe(0);
  });

  it("never counts a film we have no page for", () => {
    const lists = addFilm(listsWith(), "noir", film("tmdb-9", { tmdbId: 9, inCatalogue: false }), MONDAY);
    expect(watchedCount(lists[0], new Set(["a"]))).toBe(0);
  });
});

describe("dropPosition", () => {
  // Three other rows, with their middles at these heights.
  const middles = [100, 200, 300];

  it("lands above the first row, between rows, or under the last", () => {
    expect(dropPosition(middles, 40)).toBe(0);
    expect(dropPosition(middles, 150)).toBe(1);
    expect(dropPosition(middles, 250)).toBe(2);
    expect(dropPosition(middles, 900)).toBe(3);
  });

  it("is the only place there is when the list has no other rows", () => {
    expect(dropPosition([], 500)).toBe(0);
  });
});

describe("parseLists", () => {
  const kept = () => setNote(listsWith("a", "b"), "noir", { filmId: "a" }, "Kept note", MONDAY);

  it("reads back exactly what was written", () => {
    expect(parseLists(JSON.stringify(kept()))).toEqual(kept());
  });

  it("gives no lists for nothing, damaged text, or text that is not an array", () => {
    expect(parseLists(null)).toEqual([]);
    expect(parseLists("{not json")).toEqual([]);
    expect(parseLists('{"id":"noir"}')).toEqual([]);
    expect(parseLists('"lists"')).toEqual([]);
  });

  it("drops a list that is not a list, and keeps the others", () => {
    const [good] = kept();
    const text = JSON.stringify([
      { ...good, id: "bad id!" },
      { ...good, id: "no-name", name: "" },
      { ...good, id: "long-name", name: "n".repeat(LIST_NAME_MAX_CHARS + 1) },
      { ...good, id: "bad-date", createdAt: "yesterday" },
      { ...good, id: "no-films", entries: "none" },
      null,
      7,
      good,
    ]);
    expect(parseLists(text)).toEqual([good]);
  });

  it("drops a film that is not a film, and keeps the rest of its list", () => {
    const [good] = kept();
    const entries = [
      good.entries[0],
      { film: { filmId: "", title: 4 }, note: "", addedAt: MONDAY },
      { film: film("long-note"), note: "n".repeat(LIST_NOTE_MAX_CHARS + 1), addedAt: MONDAY },
      { film: film("bad-poster", { poster: "https://example.com/p.jpg" }), note: "", addedAt: MONDAY },
      "a film",
      good.entries[1],
    ];
    expect(order(parseLists(JSON.stringify([{ ...good, entries }])))).toEqual(["a", "b"]);
  });

  it("drops a film that is in its list twice, and a second list with the same id", () => {
    const [good] = kept();
    const doubled = { ...good, entries: [...good.entries, good.entries[0]] };
    const lists = parseLists(JSON.stringify([doubled, { ...good, name: "Copy" }]));
    expect(lists).toHaveLength(1);
    expect(order(lists)).toEqual(["a", "b"]);
  });

  it("keeps no more lists, and no more films in a list, than are allowed", () => {
    const [good] = kept();
    const tooManyLists = Array.from({ length: LISTS_MAX + 3 }, (_, n) => ({ ...good, id: `list-${n}` }));
    expect(parseLists(JSON.stringify(tooManyLists))).toHaveLength(LISTS_MAX);

    const tooManyFilms = Array.from({ length: LIST_FILMS_MAX + 3 }, (_, n) => ({ film: film(`f${n}`), note: "", addedAt: MONDAY }));
    expect(parseLists(JSON.stringify([{ ...good, entries: tooManyFilms }]))[0].entries).toHaveLength(LIST_FILMS_MAX);
  });
});
