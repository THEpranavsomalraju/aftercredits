import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { IMPORT_MAX_ZIP_BYTES } from "../config";
import { ImportError, parseLetterboxdExport } from "./parse";

// Every film and review here is made up. Never add a real person's export.
const makeZip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));

const RATINGS = `Date,Name,Year,Letterboxd URI,Rating
2026-01-05,A Quiet Orbit,2019,https://boxd.it/aaaa,5
2026-01-06,Halogen,2022,https://boxd.it/bbbb,2
`;

describe("parseLetterboxdExport", () => {
  it("reads ratings", () => {
    const result = parseLetterboxdExport(makeZip({ "ratings.csv": RATINGS }));
    expect(result.films).toEqual([
      { title: "A Quiet Orbit", year: 2019, rating: 5, review: null, undatedReview: null },
      { title: "Halogen", year: 2022, rating: 2, review: null, undatedReview: null },
    ]);
    expect(result.diary).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("includes films that were watched but never rated", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "watched.csv": "Date,Name,Year,Letterboxd URI\n2026-01-01,Nine Pears,2015,https://boxd.it/cccc\n",
        "ratings.csv": RATINGS,
      }),
    );
    expect(result.films).toContainEqual({ title: "Nine Pears", year: 2015, rating: null, review: null, undatedReview: null });
    expect(result.films).toHaveLength(3);
  });

  it("merges the same film across files into one", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "watched.csv": "Date,Name,Year,Letterboxd URI\n2026-01-05,A Quiet Orbit,2019,https://boxd.it/aaaa\n",
        "diary.csv":
          "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-01-05,A Quiet Orbit,2019,https://boxd.it/zzzz,4.5,,,2026-01-04\n",
        "ratings.csv": RATINGS,
      }),
    );
    const orbit = result.films.filter((f) => f.title === "A Quiet Orbit");
    expect(orbit).toHaveLength(1);
    // ratings.csv holds the current rating, so it wins over the diary's.
    expect(orbit[0].rating).toBe(5);
  });

  it("reads diary entries with rewatches and missing ratings", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "diary.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
2026-02-01,Eleven Stairs,1971,https://boxd.it/d1,4.5,,,2026-01-30
2026-03-01,Eleven Stairs,1971,https://boxd.it/d2,,Yes,"attic, piano",2026-02-28
`,
      }),
    );
    expect(result.diary).toEqual([
      { title: "Eleven Stairs", year: 1971, watchedOn: "2026-01-30", rewatch: false, rating: 4.5 },
      { title: "Eleven Stairs", year: 1971, watchedOn: "2026-02-28", rewatch: true, rating: null, tags: ["attic", "piano"] },
    ]);
    expect(result.films).toEqual([{ title: "Eleven Stairs", year: 1971, rating: 4.5, review: null, undatedReview: null }]);
  });

  it("reads reviews with commas, quotes, line breaks, and accents", () => {
    const review = 'Stanković stages each vote like a funeral, and it "works".\nThe fifth vote drags.';
    const result = parseLetterboxdExport(
      makeZip({
        "reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2026-02-02,"Swans, Concrete",1978,https://boxd.it/r1,4,,"${review.replaceAll('"', '""')}",,2026-02-01
`,
      }),
    );
    expect(result.films).toEqual([{ title: "Swans, Concrete", year: 1978, rating: 4, review, undatedReview: null }]);
  });

  it("keeps one diary entry when a review repeats it", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "diary.csv":
          "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-02-02,Halogen,2022,https://boxd.it/d3,2,,,2026-02-01\n",
        "reviews.csv":
          "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2026-02-02,Halogen,2022,https://boxd.it/d3,2,,All switch and no light.,,2026-02-01\n",
      }),
    );
    expect(result.diary).toHaveLength(1);
    expect(result.films[0].review).toBe("All switch and no light.");
  });

  it("puts each review on the diary entry of its own day, with the tags of both files", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "diary.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date
2026-02-02,Halogen,2022,https://boxd.it/d3,2,,cinema,2026-02-01
2026-05-01,Halogen,2022,https://boxd.it/d4,3.5,Yes,,2026-05-01
2026-06-01,Halogen,2022,https://boxd.it/d5,,Yes,,2026-06-01
`,
        "reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2026-05-01,Halogen,2022,https://boxd.it/d4,3.5,Yes,Better the second time.,"at home, cinema",2026-05-01
2026-02-02,Halogen,2022,https://boxd.it/d3,2,,<b>All switch</b> & no light.,cinema,2026-02-01
`,
      }),
    );
    expect(result.diary).toEqual([
      { title: "Halogen", year: 2022, watchedOn: "2026-02-01", rewatch: false, rating: 2, review: "<b>All switch</b> & no light.", tags: ["cinema"] },
      { title: "Halogen", year: 2022, watchedOn: "2026-05-01", rewatch: true, rating: 3.5, review: "Better the second time.", tags: ["at home", "cinema"] },
      { title: "Halogen", year: 2022, watchedOn: "2026-06-01", rewatch: true, rating: null },
    ]);
    expect(result.films).toEqual([{ title: "Halogen", year: 2022, rating: 3.5, review: "Better the second time.", undatedReview: null }]);
  });

  it("keeps a review with no watch date apart, because it belongs to no viewing", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2026-02-02,Halogen,2022,https://boxd.it/r2,2,,On a day I remember.,,2026-02-01
2026-03-03,Halogen,2022,https://boxd.it/r4,,,Thinking back on it.,,
`,
      }),
    );
    expect(result.diary).toEqual([{ title: "Halogen", year: 2022, watchedOn: "2026-02-01", rewatch: false, rating: 2, review: "On a day I remember." }]);
    expect(result.films).toEqual([{ title: "Halogen", year: 2022, rating: 2, review: "Thinking back on it.", undatedReview: "Thinking back on it." }]);
  });

  it("keeps the newest review when a film was reviewed twice", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "reviews.csv": `Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date
2026-05-01,Halogen,2022,https://boxd.it/r3,3.5,Yes,Better the second time.,,2026-05-01
2026-02-02,Halogen,2022,https://boxd.it/r2,2,,First watch.,,2026-02-01
`,
      }),
    );
    expect(result.films).toEqual([
      { title: "Halogen", year: 2022, rating: 3.5, review: "Better the second time.", undatedReview: null },
    ]);
  });

  it("skips bad ratings and says so", () => {
    const result = parseLetterboxdExport(
      makeZip({ "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2026-01-05,Halogen,2022,x,7\n" }),
    );
    expect(result.films).toEqual([{ title: "Halogen", year: 2022, rating: null, review: null, undatedReview: null }]);
    expect(result.warnings).toEqual(["1 ratings were not between 0.5 and 5, so they were skipped."]);
  });

  it("accepts a film with no year, and ignores rows with no title", () => {
    const result = parseLetterboxdExport(
      makeZip({ "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2026-01-05,Untitled Short,,x,3\n2026-01-05,,2020,x,3\n" }),
    );
    expect(result.films).toEqual([{ title: "Untitled Short", year: null, rating: 3, review: null, undatedReview: null }]);
  });

  it("ignores dates that are not real days", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "diary.csv":
          "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-02-02,Halogen,2022,x,2,,,2026-02-31\n",
      }),
    );
    expect(result.diary).toEqual([]);
    expect(result.films).toHaveLength(1);
  });

  it("ignores unexpected files, deleted entries, and paths that try to escape", () => {
    const result = parseLetterboxdExport(
      makeZip({
        "ratings.csv": RATINGS,
        "deleted/diary.csv":
          "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n2026-02-02,Removed Film,2000,x,1,,,2026-02-01\n",
        "../ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2026-01-05,Escaped Film,2001,x,1\n",
        "profile.csv": "Username\nsomeone\n",
        "notes.txt": "hello",
      }),
    );
    expect(result.films.map((f) => f.title)).toEqual(["A Quiet Orbit", "Halogen"]);
    expect(result.diary).toEqual([]);
  });

  it("skips a file that has no Name column", () => {
    const result = parseLetterboxdExport(
      makeZip({ "ratings.csv": RATINGS, "watched.csv": "Title,Year\nHalogen,2022\n" }),
    );
    expect(result.films).toHaveLength(2);
    expect(result.warnings).toEqual(["watched.csv has no Name column, so it was skipped."]);
  });

  it("refuses a zip with none of the expected files", () => {
    expect(() => parseLetterboxdExport(makeZip({ "holiday.txt": "sand" }))).toThrow(ImportError);
  });

  it("refuses a file that is not a zip", () => {
    expect(() => parseLetterboxdExport(strToU8("Date,Name\n2026-01-01,Halogen\n"))).toThrow(ImportError);
  });

  it("refuses a file over the size limit", () => {
    expect(() => parseLetterboxdExport(new Uint8Array(IMPORT_MAX_ZIP_BYTES + 1))).toThrow(/over 20 MB/);
  });

  it("refuses a small zip that unpacks into something huge", () => {
    // 70 MB of one repeated letter squeezes down to a few kilobytes.
    const bomb = zipSync({ "reviews.csv": new Uint8Array(70 * 1024 * 1024).fill(97) }, { level: 9 });
    expect(bomb.byteLength).toBeLessThan(IMPORT_MAX_ZIP_BYTES);
    expect(() => parseLetterboxdExport(bomb)).toThrow(/too large/);
  });
});
