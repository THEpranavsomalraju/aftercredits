import { describe, expect, it } from "vitest";
import { IMPORTED_FILMS_PAGE_SIZE } from "@/lib/config";
import type { KeptFilm } from "./model";
import { keptDecades, orderKept, shownKept } from "./shown";

// Every film here is made up.
const kept = (tmdbId: number, title: string, rest: Partial<KeptFilm> = {}): KeptFilm => ({
  tmdbId,
  title,
  importId: "import-1",
  importedAt: "2026-12-22T10:00:00.000Z",
  ...rest,
});

const orbit = kept(1, "A Quiet Orbit", { year: 2019, rating: 4.5, watchedOn: "2025-06-09" });
const halogen = kept(2, "Halogen", { year: 2022, rating: 3, watchedOn: "2026-01-15" });
const pears = kept(3, "Nine Pears", { rating: 4.5, watchedOn: "2024-03-02" });
const lantern = kept(4, "Lantern Season", { year: 1994, watchedOn: "2023-11-30" });
const ferry = kept(5, "The Last Ferry", { year: 1998, rating: 2 });
const all = [orbit, halogen, pears, lantern, ferry];

const titles = (films: KeptFilm[]) => films.map((film) => film.title);

describe("orderKept", () => {
  it("puts the newest watch date first, and a film with no watch date last", () => {
    expect(titles(orderKept(all, "watched"))).toEqual(["Halogen", "A Quiet Orbit", "Nine Pears", "Lantern Season", "The Last Ferry"]);
  });

  it("puts the highest rating first, ties newest watched first, and a film with no rating last", () => {
    expect(titles(orderKept(all, "rating"))).toEqual(["A Quiet Orbit", "Nine Pears", "Halogen", "The Last Ferry", "Lantern Season"]);
  });

  it("orders films that tie on everything by title", () => {
    const undated = [kept(7, "Zinc"), kept(8, "Amber"), kept(9, "Moss")];
    expect(titles(orderKept(undated, "watched"))).toEqual(["Amber", "Moss", "Zinc"]);
    expect(titles(orderKept(undated, "rating"))).toEqual(["Amber", "Moss", "Zinc"]);
  });

  it("leaves the list it was given as it is", () => {
    const before = [...all];
    orderKept(all, "rating");
    expect(all).toEqual(before);
  });
});

describe("keptDecades", () => {
  it("lists the decades that have a film, newest first, without the empty ones between", () => {
    expect(keptDecades(all)).toEqual([2020, 2010, 1990]);
  });

  it("is empty when no film has a year", () => {
    expect(keptDecades([pears])).toEqual([]);
    expect(keptDecades([])).toEqual([]);
  });
});

describe("shownKept", () => {
  const everything = { order: "watched", decade: null, pages: 1 } as const;

  it("shows every film when no decade is chosen, the ones with no year too", () => {
    const shown = shownKept(all, everything);
    expect(shown.total).toBe(5);
    expect(titles(shown.films)).toContain("Nine Pears");
  });

  it("narrows to one decade, in the chosen order", () => {
    expect(shownKept(all, { ...everything, decade: 1990 })).toEqual({ films: [lantern, ferry], total: 2 });
    expect(shownKept(all, { order: "rating", decade: 1990, pages: 1 })).toEqual({ films: [ferry, lantern], total: 2 });
  });

  it("shows nothing for a decade with no films", () => {
    expect(shownKept(all, { ...everything, decade: 1950 })).toEqual({ films: [], total: 0 });
  });

  it("shows one page at first, and one more with each page asked for", () => {
    const many = Array.from({ length: IMPORTED_FILMS_PAGE_SIZE * 2 + 5 }, (_, i) => kept(100 + i, `Film ${i}`, { year: 2001 }));
    expect(shownKept(many, everything).films).toHaveLength(IMPORTED_FILMS_PAGE_SIZE);
    expect(shownKept(many, everything).total).toBe(many.length);
    expect(shownKept(many, { ...everything, pages: 2 }).films).toHaveLength(IMPORTED_FILMS_PAGE_SIZE * 2);
    expect(shownKept(many, { ...everything, pages: 3 }).films).toHaveLength(many.length);
  });

  it("pages after narrowing, so the first page of a decade is full", () => {
    const old = Array.from({ length: IMPORTED_FILMS_PAGE_SIZE + 1 }, (_, i) => kept(500 + i, `Old ${i}`, { year: 1975 }));
    const shown = shownKept([...all, ...old], { ...everything, decade: 1970 });
    expect(shown.films).toHaveLength(IMPORTED_FILMS_PAGE_SIZE);
    expect(shown.total).toBe(IMPORTED_FILMS_PAGE_SIZE + 1);
  });
});
