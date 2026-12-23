import { describe, expect, it } from "vitest";
import { REVIEW_MIN_CHARS } from "@/lib/config";
import type { ImportedDiaryEntry, ImportedFilm } from "@/lib/letterboxd/parse";
import { countByDecade, decadeOf, importStats } from "./stats";

// Every film here is made up.
const film = (title: string, year: number | null, rating: number | null = null, review: string | null = null): ImportedFilm => ({
  title,
  year,
  rating,
  review,
});
const watched = (title: string, year: number, watchedOn: string): ImportedDiaryEntry => ({
  title,
  year,
  watchedOn,
  rewatch: false,
  rating: null,
});

describe("importStats", () => {
  it("counts films, ratings and reviews", () => {
    const stats = importStats({
      films: [film("A Quiet Orbit", 2019, 5, "Slow and sure."), film("Halogen", 2022, 2), film("Nine Pears", 2015)],
      diary: [],
    });
    expect(stats.films).toBe(3);
    expect(stats.ratings).toBe(2);
    expect(stats.reviews).toBe(1);
  });

  it("averages only the films that are rated", () => {
    const stats = importStats({ films: [film("A Quiet Orbit", 2019, 5), film("Halogen", 2022, 2), film("Nine Pears", 2015)], diary: [] });
    expect(stats.averageRating).toBe(3.5);
  });

  it("has no average when nothing is rated", () => {
    expect(importStats({ films: [film("Nine Pears", 2015)], diary: [] }).averageRating).toBeNull();
  });

  it("counts the reviews that are long enough to publish, by the same rule as a review written here", () => {
    const long = "a".repeat(REVIEW_MIN_CHARS);
    const almost = `  ${"a".repeat(REVIEW_MIN_CHARS - 1)}  `;
    const stats = importStats({
      films: [film("A Quiet Orbit", 2019, 5, long), film("Halogen", 2022, 2, almost), film("Nine Pears", 2015, null, "Fine.")],
      diary: [],
    });
    expect(stats.reviews).toBe(3);
    expect(stats.publishableReviews).toBe(1);
  });

  it("gives the first and last year of watching", () => {
    const stats = importStats({
      films: [film("A Quiet Orbit", 2019), film("Halogen", 2022)],
      diary: [watched("Halogen", 2022, "2024-03-09"), watched("A Quiet Orbit", 2019, "2021-11-30"), watched("A Quiet Orbit", 2019, "2026-01-05")],
    });
    expect(stats.watchedYears).toEqual({ first: 2021, last: 2026 });
  });

  it("has no years of watching when the export has no watch dates", () => {
    expect(importStats({ films: [film("Halogen", 2022)], diary: [] }).watchedYears).toBeNull();
  });

  it("counts the films with no year, and leaves them out of the decades", () => {
    const stats = importStats({ films: [film("Halogen", 2022), film("Untitled", null)], diary: [] });
    expect(stats.filmsWithoutYear).toBe(1);
    expect(stats.decades).toEqual([{ decade: 2020, count: 1 }]);
  });

  it("is all zeroes for an export with nothing in it", () => {
    expect(importStats({ films: [], diary: [] })).toEqual({
      films: 0,
      ratings: 0,
      reviews: 0,
      publishableReviews: 0,
      averageRating: null,
      watchedYears: null,
      decades: [],
      filmsWithoutYear: 0,
    });
  });
});

describe("decadeOf", () => {
  it("gives the decade's first year", () => {
    expect(decadeOf(1994)).toBe(1990);
    expect(decadeOf(2000)).toBe(2000);
    expect(decadeOf(2019)).toBe(2010);
  });
});

describe("countByDecade", () => {
  it("counts by decade, oldest first, and keeps the empty decades in between", () => {
    expect(countByDecade([2019, 1994, 1999, 2011, null, 1968])).toEqual([
      { decade: 1960, count: 1 },
      { decade: 1970, count: 0 },
      { decade: 1980, count: 0 },
      { decade: 1990, count: 2 },
      { decade: 2000, count: 0 },
      { decade: 2010, count: 2 },
    ]);
  });

  it("gives nothing when no film has a year", () => {
    expect(countByDecade([null, null])).toEqual([]);
  });
});

describe("importStats with a film reviewed more than once", () => {
  it("counts one review for each viewing that has writing", () => {
    const long = "a".repeat(REVIEW_MIN_CHARS);
    const viewing = (watchedOn: string, review: string | null) => ({
      title: "Solaris",
      year: 1972,
      watchedOn,
      rating: null,
      rewatch: false,
      review,
    });
    const stats = importStats({
      films: [film("Solaris", 1972, 4, long)],
      diary: [viewing("2020-01-01", "Short."), viewing("2021-01-01", long), viewing("2022-01-01", null)],
    });

    expect(stats.reviews).toBe(2);
    expect(stats.publishableReviews).toBe(1);
  });
});
