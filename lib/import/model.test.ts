import { describe, expect, it } from "vitest";
import { IMPORT_KEPT_FILMS_MAX } from "@/lib/config";
import type { ImportedDiaryEntry, ImportedFilm } from "@/lib/letterboxd/parse";
import type { MatchedFilm } from "./match";
import { filmsToKeep, keepFilms, latestImport, parseKept, ratingToShow, restoreFilms, undoImport, type FilmToKeep, type KeptFilm } from "./model";

// Every film and review here is made up.
const NOW = "2026-12-22T10:00:00.000Z";
const LATER = "2026-12-23T10:00:00.000Z";

const orbit: MatchedFilm = { tmdbId: 1, title: "A Quiet Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/o.jpg" };
const halogen: MatchedFilm = { tmdbId: 2, title: "Halogen", year: 2022 };
const pears: MatchedFilm = { tmdbId: 3, title: "Nine Pears" };

const film = (title: string, year: number | null, rating: number | null = null, review: string | null = null): ImportedFilm => ({
  title,
  year,
  rating,
  review,
});
const watched = (title: string, year: number | null, watchedOn: string): ImportedDiaryEntry => ({
  title,
  year,
  watchedOn,
  rewatch: false,
  rating: null,
});

describe("filmsToKeep", () => {
  it("pairs each matched film with its rating, review and last watch date", () => {
    const parsed = {
      films: [film("A Quiet Orbit", 2019, 4.5, "Slow and sure."), film("Halogen", 2022)],
      diary: [watched("a quiet orbit", 2019, "2024-02-01"), watched("A Quiet Orbit", 2019, "2025-06-09"), watched("A Quiet Orbit", 2019, "2023-01-01")],
    };
    expect(filmsToKeep(parsed, [orbit, halogen])).toEqual([
      { ...orbit, rating: 4.5, review: { text: "Slow and sure.", visibility: "private" }, watchedOn: "2025-06-09" },
      halogen,
    ]);
  });

  it("marks every imported review private", () => {
    const parsed = { films: [film("A Quiet Orbit", 2019, 5, "One."), film("Halogen", 2022, null, "Two.")], diary: [] };
    for (const kept of filmsToKeep(parsed, [orbit, halogen])) expect(kept.review?.visibility).toBe("private");
  });

  it("leaves out a film with no match, and a film past the end of the matches", () => {
    const parsed = { films: [film("A Quiet Orbit", 2019), film("Mystery", 1950), film("Halogen", 2022)], diary: [] };
    expect(filmsToKeep(parsed, [orbit, null])).toEqual([orbit]);
  });

  it("makes one film of two that matched the same TMDB film, the first one winning", () => {
    const parsed = {
      films: [film("Quiet Orbit", 2019, 3), film("A Quiet Orbit", 2020, 5, "The later row has the review.")],
      diary: [watched("A Quiet Orbit", 2020, "2025-06-09")],
    };
    expect(filmsToKeep(parsed, [orbit, orbit])).toEqual([
      { ...orbit, rating: 3, review: { text: "The later row has the review.", visibility: "private" }, watchedOn: "2025-06-09" },
    ]);
  });
});

const toKeep: FilmToKeep[] = [{ ...orbit, rating: 4.5 }, halogen];

describe("keepFilms", () => {
  it("keeps an import's films under its id", () => {
    const result = keepFilms([], toKeep, "first", NOW);
    expect(result).toMatchObject({ added: 2, alreadyKept: 0, noRoom: 0 });
    expect(result.kept).toEqual([
      { ...orbit, rating: 4.5, importId: "first", importedAt: NOW },
      { ...halogen, importId: "first", importedAt: NOW },
    ]);
  });

  it("adds nothing when the same export is brought twice", () => {
    const once = keepFilms([], toKeep, "first", NOW);
    const twice = keepFilms(once.kept, toKeep, "second", LATER);
    expect(twice).toMatchObject({ added: 0, alreadyKept: 2, noRoom: 0 });
    expect(twice.kept).toBe(once.kept);
  });

  it("adds the new films from a later export, and updates the rating, review and watch date that changed", () => {
    const first: FilmToKeep[] = [{ ...orbit, rating: 4.5, watchedOn: "2025-06-09" }, { ...halogen, rating: 3 }];
    const once = keepFilms([], first, "first", NOW);
    const newer: FilmToKeep[] = [
      { ...orbit, rating: 5, review: { text: "Better the second time.", visibility: "private" }, watchedOn: "2026-11-30" },
      { ...halogen, rating: 3 },
      pears,
    ];
    const twice = keepFilms(once.kept, newer, "second", LATER);

    expect(twice).toMatchObject({ added: 1, updated: 1, alreadyKept: 1, noRoom: 0 });
    // An updated film stays under the import that first brought it.
    expect(twice.kept).toEqual([
      { ...newer[0], importId: "first", importedAt: NOW },
      { ...halogen, rating: 3, importId: "first", importedAt: NOW },
      { ...pears, importId: "second", importedAt: LATER },
    ]);
    expect(twice.before).toEqual([once.kept[0]]);
    expect(restoreFilms(twice.kept, twice.before).slice(0, 2)).toEqual(once.kept);
  });

  it("leaves a kept rating, review and date alone when the newer export has none", () => {
    const once = keepFilms([], [{ ...orbit, rating: 4.5, review: { text: "Slow.", visibility: "private" }, watchedOn: "2025-06-09" }], "first", NOW);
    const twice = keepFilms(once.kept, [orbit], "second", LATER);
    expect(twice).toMatchObject({ added: 0, updated: 0, alreadyKept: 1 });
    expect(twice.kept).toBe(once.kept);
  });

  it("updates one part and keeps the others", () => {
    const once = keepFilms([], [{ ...orbit, rating: 4.5, watchedOn: "2025-06-09" }], "first", NOW);
    const twice = keepFilms(once.kept, [{ ...orbit, rating: 2 }], "second", LATER);
    expect(twice.kept[0]).toMatchObject({ rating: 2, watchedOn: "2025-06-09", importId: "first" });
    expect(twice.updated).toBe(1);
  });

  it("does not keep the same film twice from one import", () => {
    expect(keepFilms([], [halogen, halogen], "first", NOW)).toMatchObject({ added: 1, alreadyKept: 1 });
  });

  it("stops at the most films that can be kept, and counts the rest", () => {
    const many = Array.from({ length: IMPORT_KEPT_FILMS_MAX + 3 }, (_, n) => ({ tmdbId: n + 1, title: `Film ${n + 1}` }));
    const result = keepFilms([], many, "first", NOW);
    expect(result.added).toBe(IMPORT_KEPT_FILMS_MAX);
    expect(result.noRoom).toBe(3);
    expect(result.kept).toHaveLength(IMPORT_KEPT_FILMS_MAX);
  });
});

describe("undoImport", () => {
  it("takes back one import's films and leaves the others", () => {
    const once = keepFilms([], toKeep, "first", NOW);
    const twice = keepFilms(once.kept, [pears], "second", LATER);
    expect(undoImport(twice.kept, "second")).toEqual(once.kept);
    expect(undoImport(twice.kept, "first").map((kept) => kept.tmdbId)).toEqual([3]);
  });

  it("hands back the same list for an import that kept nothing", () => {
    const { kept } = keepFilms([], toKeep, "first", NOW);
    expect(undoImport(kept, "someone-else")).toBe(kept);
  });
});

describe("latestImport", () => {
  it("is null when nothing is kept", () => {
    expect(latestImport([])).toBeNull();
  });

  it("is the newest import that still has films, with its own count", () => {
    const once = keepFilms([], toKeep, "first", NOW);
    const twice = keepFilms(once.kept, [pears], "second", LATER);
    expect(latestImport(twice.kept)).toEqual({ importId: "second", count: 1 });
    expect(latestImport(undoImport(twice.kept, "second"))).toEqual({ importId: "first", count: 2 });
  });
});

describe("parseKept", () => {
  it("keeps the details of a restored log, and drops a film whose details are not ones we know", () => {
    const film = { tmdbId: 5, title: "Orbit", importId: "a", importedAt: "2026-12-22T10:00:00.000Z" };
    const restored = { ...film, log: { howWatched: "70mm", where: "The Rex", onlyMe: true } };
    expect(parseKept(JSON.stringify([restored]))).toEqual([restored]);
    expect(parseKept(JSON.stringify([{ ...film, log: { howWatched: "hologram" } }]))).toEqual([]);
  });

  const kept: KeptFilm[] = keepFilms([], [{ ...orbit, rating: 4.5, review: { text: "Slow.", visibility: "private" }, watchedOn: "2025-06-09" }, halogen], "first", NOW).kept;

  it("reads back what was kept", () => {
    expect(parseKept(JSON.stringify(kept))).toEqual(kept);
  });

  it("reads nothing from text that is missing, damaged or not a list", () => {
    expect(parseKept(null)).toEqual([]);
    expect(parseKept("{not json")).toEqual([]);
    expect(parseKept('{"tmdbId":1}')).toEqual([]);
  });

  it("drops an entry that is not a kept film and keeps the rest", () => {
    const stored = [kept[0], { tmdbId: "two" }, null, { ...kept[1], rating: 4.3 }, { ...kept[1], poster: "https://elsewhere.example/p.jpg" }, kept[1]];
    expect(parseKept(JSON.stringify(stored))).toEqual(kept);
  });

  it("drops a review that is not marked private", () => {
    const open = { ...kept[0], review: { text: "Slow.", visibility: "public" } };
    expect(parseKept(JSON.stringify([open]))).toEqual([]);
  });

  it("never holds the same film twice", () => {
    expect(parseKept(JSON.stringify([kept[0], kept[0]]))).toEqual([kept[0]]);
  });
});

describe("ratingToShow", () => {
  it("lets a rating made here beat an imported one", () => {
    expect(ratingToShow({ rating: 2 }, { rating: 4.5 })).toEqual({ rating: 4.5, from: "site" });
    expect(ratingToShow({ rating: 5 }, { rating: 0.5 })).toEqual({ rating: 0.5, from: "site" });
  });

  it("shows the imported rating for a film not rated here", () => {
    expect(ratingToShow({ rating: 2 }, undefined)).toEqual({ rating: 2, from: "import" });
    // Logged here without a rating, such as a film they did not finish.
    expect(ratingToShow({ rating: 2 }, {})).toEqual({ rating: 2, from: "import" });
  });

  it("shows the rating made here for a film that was never imported", () => {
    expect(ratingToShow(undefined, { rating: 3 })).toEqual({ rating: 3, from: "site" });
    expect(ratingToShow({}, { rating: 3 })).toEqual({ rating: 3, from: "site" });
  });

  it("shows nothing when the film is rated in neither place", () => {
    expect(ratingToShow({}, {})).toBeNull();
    expect(ratingToShow(undefined, undefined)).toBeNull();
  });
});
