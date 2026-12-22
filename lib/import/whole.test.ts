import { describe, expect, it } from "vitest";
import { LIST_FILMS_MAX, LISTS_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { addFilm, createList, findList, type FilmList } from "@/lib/lists/model";
import { addSaved, type FilmToSave, type SavedFilm } from "@/lib/saved/model";
import { filmsToMatch, type WholeExport } from "./files";
import type { MatchedFilm } from "./match";
import { parseTrail } from "./trail";
import { dismissAside, findAside, keepWhole, latestWholeImport, toSavedFilm, undoWhole, UNNAMED_LIST, type Choice, type Everything } from "./whole";

// Every film, list and review here is made up.
const NOW = "2026-12-22T10:00:00.000Z";
const LATER = "2026-12-23T10:00:00.000Z";
const NOTHING: Everything = { kept: [], saved: [], lists: [], trail: { aside: [], imports: [] } };

// TMDB's side: what each title was matched to. A title that is not here was not found.
const TMDB: Record<string, MatchedFilm> = {
  "A Quiet Orbit": { tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" },
  Halogen: { tmdbId: 2, title: "Halogen", year: 2022 },
  "Nine Pears": { tmdbId: 3, title: "Nine Pears", year: 1987 },
  "Salt Road": { tmdbId: 4, title: "Salt Road", year: 2001 },
};
const LOST: MatchedFilm = { tmdbId: 9, title: "The Lost Reel", year: 1971 };

const EXPORT: WholeExport = {
  films: [
    { title: "A Quiet Orbit", year: 2019, rating: 4.5, review: null },
    { title: "Halogen", year: 2022, rating: 3, review: "Bright and loud." },
    { title: "The Lost Reel", year: 1970, rating: 5, review: "Found it in a drawer." },
  ],
  diary: [{ title: "The Lost Reel", year: 1970, watchedOn: "2025-06-09", rewatch: false, rating: 5 }],
  warnings: [],
  // Halogen is logged, so it must not land in Want to watch.
  wanted: [
    { title: "Nine Pears", year: 1987 },
    { title: "Halogen", year: 2022 },
    { title: "Unknown Harbour", year: 1999 },
  ],
  lists: [
    {
      name: "Rewatch",
      description: "Ones worth a second look",
      url: "https://boxd.it/list1",
      films: [
        { title: "Salt Road", year: 2001, note: "The storm" },
        { title: "The Lost Reel", year: 1970, note: "Rare" },
        { title: "A Quiet Orbit", year: 2019, note: "" },
      ],
    },
  ],
};

/** The choice a person makes by pressing the button straight away: nothing fixed, nothing skipped. */
function choiceFor(whole: WholeExport, skipTitles: string[] = []): Choice {
  const all = filmsToMatch(whole);
  return {
    whole,
    chosen: all.map((film) => TMDB[film.title] ?? null),
    skipped: new Set(all.flatMap((film, index) => (skipTitles.includes(film.title) ? [index] : []))),
  };
}

/** Hands out list ids in order: "list-1", "list-2". */
function ids() {
  let n = 0;
  return () => `list-${++n}`;
}

const first = () => keepWhole(NOTHING, choiceFor(EXPORT), "first", NOW, ids());

const mine: FilmToSave = { filmId: "my-own-film", title: "My Own Film", inCatalogue: true };

describe("keepWhole", () => {
  it("keeps the films, fills Want to watch, makes the lists, and sets aside what was not found", () => {
    const { after, summary } = first();

    expect(summary).toEqual({
      films: { added: 2, updated: 0, alreadyKept: 0, noRoom: 0 },
      want: { added: 1, alreadySaved: 0, alreadyLogged: 1, noRoom: 0 },
      lists: { added: 1, alreadyHere: 0, noRoom: 0, filmsNoRoom: 0 },
      aside: { added: 2, noRoom: 0 },
    });
    expect(after.kept.map((film) => film.tmdbId)).toEqual([1, 2]);
    expect(after.saved).toEqual([{ ...toSavedFilm(TMDB["Nine Pears"]), savedAt: NOW }]);

    expect(after.lists).toHaveLength(1);
    expect(after.lists[0]).toMatchObject({ id: "list-1", name: "Rewatch", description: "Ones worth a second look", ranked: false });
    expect(after.lists[0].entries.map((entry) => [entry.film.title, entry.note])).toEqual([
      ["Salt Road", "The storm"],
      ["A Quiet Orbit", ""],
    ]);
  });

  it("sets an unmatched film aside with everything that should happen once it is found", () => {
    const { after } = first();
    expect(after.trail.aside).toEqual([
      {
        id: "the lost reel|1970",
        importId: "first",
        title: "The Lost Reel",
        year: 1970,
        logged: true,
        rating: 5,
        review: { text: "Found it in a drawer.", visibility: "private" },
        watchedOn: "2025-06-09",
        wanted: false,
        lists: [{ listId: "list-1", position: 1, note: "Rare" }],
      },
      { id: "unknown harbour|1999", importId: "first", title: "Unknown Harbour", year: 1999, logged: false, wanted: true, lists: [] },
    ]);
  });

  it("writes a trail the browser can read back unchanged", () => {
    const { after } = first();
    expect(parseTrail(JSON.stringify(after.trail))).toEqual(after.trail);
  });

  it("leaves out for good a film the person skipped", () => {
    const { after, summary } = keepWhole(NOTHING, choiceFor(EXPORT, ["The Lost Reel", "Unknown Harbour"]), "first", NOW, ids());
    expect(after.trail.aside).toEqual([]);
    expect(summary.aside.added).toBe(0);
  });

  it("changes nothing when the same export is brought twice", () => {
    const once = first();
    const twice = keepWhole(once.after, choiceFor(EXPORT), "second", LATER, ids());
    expect(twice.after).toEqual(once.after);
    expect(twice.after.trail).toBe(once.after.trail);
    expect(twice.summary).toEqual({
      films: { added: 0, updated: 0, alreadyKept: 2, noRoom: 0 },
      want: { added: 0, alreadySaved: 1, alreadyLogged: 1, noRoom: 0 },
      lists: { added: 0, alreadyHere: 1, noRoom: 0, filmsNoRoom: 0 },
      aside: { added: 0, noRoom: 0 },
    });
  });

  it("adds what is new in a newer export and updates what changed", () => {
    const once = first();
    const newer: WholeExport = {
      ...EXPORT,
      films: [
        { title: "A Quiet Orbit", year: 2019, rating: 5, review: "Better the second time." },
        { title: "Halogen", year: 2022, rating: 3, review: "Bright and loud." },
        { title: "Salt Road", year: 2001, rating: 4, review: null },
      ],
      diary: [],
    };
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids());
    expect(twice.summary.films).toEqual({ added: 1, updated: 1, alreadyKept: 1, noRoom: 0 });
    expect(twice.after.kept.find((film) => film.tmdbId === 1)).toMatchObject({ rating: 5, review: { text: "Better the second time." }, importId: "first" });
    expect(twice.after.kept.find((film) => film.tmdbId === 4)).toMatchObject({ rating: 4, importId: "second" });
  });

  it("does not put a film in Want to watch twice, or one that was saved by hand", () => {
    const saved = addSaved([], { ...toSavedFilm(TMDB["Nine Pears"]), filmId: "nine-pears", inCatalogue: true }, NOW);
    const { after, summary } = keepWhole({ ...NOTHING, saved }, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.saved).toBe(saved);
    expect(summary.want).toMatchObject({ added: 0, alreadySaved: 1 });
  });

  it("stops at the most films Want to watch holds, and counts the rest", () => {
    const full: SavedFilm[] = Array.from({ length: SAVED_FILMS_MAX }, (_, n) => ({ filmId: `own-${n}`, title: `Own ${n}`, inCatalogue: true, savedAt: NOW }));
    const { after, summary } = keepWhole({ ...NOTHING, saved: full }, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.saved).toBe(full);
    expect(summary.want).toMatchObject({ added: 0, noRoom: 1 });
  });

  it("makes no list when the person has every list they may, and counts it", () => {
    let lists: FilmList[] = [];
    for (let n = 0; n < LISTS_MAX; n++) lists = createList(lists, { id: `own-${n}`, name: `Own ${n}` }, NOW);
    const { after, summary } = keepWhole({ ...NOTHING, lists }, choiceFor(EXPORT), "first", LATER, ids());
    expect(after.lists).toBe(lists);
    expect(summary.lists).toMatchObject({ added: 0, noRoom: 1 });
    // No list was made, so the unmatched film is not waiting for one.
    expect(after.trail.aside.find((film) => film.title === "The Lost Reel")?.lists).toEqual([]);
  });

  it("fills a list only as far as a list goes, and counts the films that did not fit", () => {
    const films = Array.from({ length: LIST_FILMS_MAX + 3 }, (_, n) => ({ title: `Film ${n}`, year: 2000, note: "" }));
    const whole: WholeExport = { films: [], diary: [], warnings: [], wanted: [], lists: [{ name: "Long", description: "", url: "", films }] };
    const chosen = films.map((film, n) => ({ tmdbId: n + 1, title: film.title }));
    const { after, summary } = keepWhole(NOTHING, { whole, chosen, skipped: new Set() }, "first", NOW, ids());
    expect(after.lists[0].entries).toHaveLength(LIST_FILMS_MAX);
    expect(summary.lists).toMatchObject({ added: 1, filmsNoRoom: 3 });
  });

  it("gives a list with no name a plain one", () => {
    const whole: WholeExport = { films: [], diary: [], warnings: [], wanted: [], lists: [{ name: "  ", description: "", url: "", films: [{ title: "Halogen", year: 2022, note: "" }] }] };
    const { after } = keepWhole(NOTHING, choiceFor(whole), "first", NOW, ids());
    expect(after.lists[0].name).toBe(UNNAMED_LIST);
  });

  it("brings a list again once the person has deleted the one brought before", () => {
    const once = first();
    const without = { ...once.after, lists: [] };
    const twice = keepWhole(without, choiceFor(EXPORT), "second", LATER, ids());
    expect(twice.summary.lists).toMatchObject({ added: 1, alreadyHere: 0 });
  });
});

describe("undoWhole", () => {
  it("takes back everything the import added", () => {
    expect(undoWhole(first().after, "first")).toEqual(NOTHING);
  });

  it("touches nothing the person added themselves", () => {
    const own = addFilm(createList([], { id: "own", name: "My own list" }, NOW), "own", mine, NOW);
    const before: Everything = { ...NOTHING, saved: addSaved([], mine, NOW), lists: own };
    const { after } = keepWhole(before, choiceFor(EXPORT), "first", LATER, ids());
    expect(undoWhole(after, "first")).toEqual(before);
  });

  it("leaves a film the person saved again themselves, and a film they put in a brought-over list", () => {
    const { after } = first();
    const pears = toSavedFilm(TMDB["Nine Pears"]);
    // They took the film off Want to watch and later saved it again, and added a film of their own to the list.
    const changed: Everything = { ...after, saved: addSaved([], pears, LATER), lists: addFilm(after.lists, "list-1", mine, LATER) };
    const undone = undoWhole(changed, "first");

    expect(undone.saved).toEqual(changed.saved);
    expect(undone.lists).toHaveLength(1);
    expect(undone.lists[0].entries.map((entry) => entry.film.filmId)).toEqual(["my-own-film"]);
    expect(undone.kept).toEqual([]);
  });

  it("undoing a newer export removes its new films and puts updated ones back as they were", () => {
    const once = first();
    const newer: WholeExport = { ...EXPORT, films: [{ title: "A Quiet Orbit", year: 2019, rating: 1, review: null }, { title: "Salt Road", year: 2001, rating: 4, review: null }], diary: [], wanted: [], lists: [] };
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids());
    expect(twice.after.kept.find((film) => film.tmdbId === 1)?.rating).toBe(1);

    const undone = undoWhole(twice.after, "second");
    expect(undone).toEqual(once.after);
  });

  it("only removes films for an import that left no trail", () => {
    const { after } = first();
    const old: Everything = { ...after, trail: { aside: [], imports: [] } };
    const undone = undoWhole(old, "first");
    expect(undone.kept).toEqual([]);
    expect(undone.saved).toBe(old.saved);
    expect(undone.lists).toBe(old.lists);
  });
});

describe("findAside", () => {
  it("puts a found film everywhere it was waiting to go: kept with what was said, and in its place in the list", () => {
    const { after } = first();
    const found = findAside(after, "the lost reel|1970", LOST, LATER);

    expect(found.kept.at(-1)).toEqual({
      ...LOST,
      rating: 5,
      review: { text: "Found it in a drawer.", visibility: "private" },
      watchedOn: "2025-06-09",
      importId: "first",
      importedAt: NOW,
    });
    expect(findList(found.lists, "list-1")?.entries.map((entry) => [entry.film.title, entry.note])).toEqual([
      ["Salt Road", "The storm"],
      ["The Lost Reel", "Rare"],
      ["A Quiet Orbit", ""],
    ]);
    // It was logged, so it does not go into Want to watch.
    expect(found.saved).toBe(after.saved);
    expect(found.trail.aside.map((film) => film.title)).toEqual(["Unknown Harbour"]);
  });

  it("puts a found film that was saved for later into Want to watch", () => {
    const { after } = first();
    const harbour: MatchedFilm = { tmdbId: 8, title: "Unknown Harbor", year: 1999 };
    const found = findAside(after, "unknown harbour|1999", harbour, LATER);
    expect(found.saved.map((film) => film.title)).toEqual(["Nine Pears", "Unknown Harbor"]);
    expect(found.kept).toBe(after.kept);
  });

  it("still belongs to its import, so undoing the import takes the found films back too", () => {
    const { after } = first();
    const found = findAside(findAside(after, "the lost reel|1970", LOST, LATER), "unknown harbour|1999", { tmdbId: 8, title: "Unknown Harbor" }, LATER);
    expect(undoWhole(found, "first")).toEqual(NOTHING);
  });

  it("does nothing for a film that is not set aside", () => {
    const { after } = first();
    expect(findAside(after, "nobody|", LOST, LATER)).toBe(after);
  });
});

describe("dismissAside", () => {
  it("stops waiting for one film and changes nothing else", () => {
    const { after } = first();
    const dismissed = dismissAside(after, "unknown harbour|1999");
    expect(dismissed.trail.aside.map((film) => film.title)).toEqual(["The Lost Reel"]);
    expect(dismissed.kept).toBe(after.kept);
    expect(dismissed.trail.imports).toBe(after.trail.imports);
    expect(dismissAside(after, "nobody|")).toBe(after);
  });
});

describe("latestWholeImport", () => {
  it("is null when nothing was brought", () => {
    expect(latestWholeImport(NOTHING)).toBeNull();
  });

  it("counts what the newest import still has here", () => {
    const once = first();
    expect(latestWholeImport(once.after)).toEqual({ importId: "first", films: 2, want: 1, lists: 1 });

    const newer: WholeExport = { films: [{ title: "Salt Road", year: 2001, rating: null, review: null }], diary: [], warnings: [], wanted: [], lists: [] };
    const twice = keepWhole(once.after, choiceFor(newer), "second", LATER, ids());
    expect(latestWholeImport(twice.after)).toEqual({ importId: "second", films: 1, want: 0, lists: 0 });
    expect(latestWholeImport(undoWhole(twice.after, "second"))).toEqual({ importId: "first", films: 2, want: 1, lists: 1 });
  });

  it("still finds films kept before imports left a trail", () => {
    const { after } = first();
    expect(latestWholeImport({ ...after, trail: { aside: [], imports: [] } })).toEqual({ importId: "first", films: 2, want: 0, lists: 0 });
  });
});
