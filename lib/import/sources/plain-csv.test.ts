import { describe, expect, it } from "vitest";
import { ImportError } from "@/lib/letterboxd/parse";
import { isPlainTable, readPlainCsvText } from "./plain-csv";
import { readTable } from "./table";

// Every film here is made up.

describe("isPlainTable", () => {
  it("needs a title column, under any of its names", () => {
    expect(isPlainTable(readTable("Title\nOrbit"))).toBe(true);
    expect(isPlainTable(readTable("Name,Year\nOrbit,2019"))).toBe(true);
    expect(isPlainTable(readTable("Colour,Size\nred,4"))).toBe(false);
    expect(isPlainTable(readTable(""))).toBe(false);
  });
});

describe("readPlainCsvText", () => {
  it("reads a title, a year, a rating, a day and a review", () => {
    const read = readPlainCsvText("Title,Year,Rating,Date,Review\nOrbit,2019,4.5,2026-02-01,Slow and lovely.\nLow Tide,2001,3,,\n");
    expect(read.kind).toBe("csv");
    expect(read.parsed.films).toEqual([
      { title: "Orbit", year: 2019, rating: 4.5, review: "Slow and lovely." },
      { title: "Low Tide", year: 2001, rating: 3, review: null },
    ]);
    expect(read.parsed.diary).toEqual([{ title: "Orbit", year: 2019, watchedOn: "2026-02-01", rewatch: false, rating: 4.5 }]);
    expect(read.about).toEqual([
      "This is a CSV file with a column of film titles.",
      "Its ratings look like they are out of 5, so they are kept as they are.",
    ]);
  });

  it("knows the other spellings of each column", () => {
    const read = readPlainCsvText("Name,Release Year,Your Rating,WatchedDate\nOrbit,2019,8,2026-02-01\n");
    expect(read.parsed.films).toEqual([{ title: "Orbit", year: 2019, rating: 4, review: null }]);
    expect(read.parsed.diary[0].watchedOn).toBe("2026-02-01");
    expect(read.about[1]).toMatch(/out of 10/);

    expect(readPlainCsvText("name,score,watched_date\nOrbit,70,2026-02-01\n").parsed.films[0].rating).toBe(3.5);
  });

  it("guesses the scale from the largest rating", () => {
    const ten = readPlainCsvText("Title,Rating\nOrbit,5\nLow Tide,9\n");
    expect(ten.parsed.films.map((film) => film.rating)).toEqual([2.5, 4.5]);

    const hundred = readPlainCsvText("Title,Score\nOrbit,55\nLow Tide,100\n");
    expect(hundred.parsed.films.map((film) => film.rating)).toEqual([3, 5]);
    expect(hundred.about[1]).toMatch(/out of 100/);
  });

  it("reads a file with only titles, and says nothing about ratings", () => {
    const read = readPlainCsvText("Title\nOrbit\n\nLow Tide\n");
    expect(read.parsed.films).toEqual([
      { title: "Orbit", year: null, rating: null, review: null },
      { title: "Low Tide", year: null, rating: null, review: null },
    ]);
    expect(read.about).toHaveLength(1);
    expect(read.parsed.warnings).toEqual([]);
  });

  it("makes one film of several rows, and marks the later day as a rewatch", () => {
    const read = readPlainCsvText("Title,Year,Rating,Date\nOrbit,2019,3,2025-01-01\nOrbit,2019,4,2026-01-01\n");
    expect(read.parsed.films).toEqual([{ title: "Orbit", year: 2019, rating: 4, review: null }]);
    expect(read.parsed.diary.map((entry) => entry.rewatch)).toEqual([false, true]);
  });

  it("skips what it cannot read, and says so", () => {
    const read = readPlainCsvText("Title,Rating,Date\nOrbit,great,01/02/2026\nLow Tide,0,\nPaper Boats,4,2026-02-30\n");
    expect(read.parsed.films.map((film) => film.rating)).toEqual([null, null, 4]);
    expect(read.parsed.diary).toEqual([]);
    expect(read.parsed.warnings).toEqual([
      "1 rating could not be read, so it was skipped.",
      "2 dates were not written year-month-day, like 2026-03-01, so they were skipped.",
    ]);
  });

  it("skips every rating when the scale cannot be told", () => {
    const read = readPlainCsvText("Title,Rating\nOrbit,400\nLow Tide,3\n");
    expect(read.parsed.films.map((film) => film.rating)).toEqual([null, null]);
    expect(read.parsed.warnings[0]).toMatch(/could not tell what scale/);
  });

  it("refuses a file with a title column and no titles", () => {
    expect(() => readPlainCsvText("Title,Year\n,2019\n")).toThrow(ImportError);
  });
});
