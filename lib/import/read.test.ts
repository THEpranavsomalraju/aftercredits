import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { IMPORT_MAX_ZIP_BYTES } from "@/lib/config";
import { ImportError } from "@/lib/letterboxd/parse";
import { problemWithFile, readExport } from "./read";

// Every film here is made up. Never add a real person's export.
const makeZip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));

describe("problemWithFile", () => {
  it("finds nothing wrong with a zip of an ordinary size", () => {
    expect(problemWithFile({ name: "letterboxd-someone-2026.zip", size: 40_000 })).toBeNull();
    expect(problemWithFile({ name: "EXPORT.ZIP", size: IMPORT_MAX_ZIP_BYTES })).toBeNull();
  });

  it("turns away a file that is not a zip", () => {
    expect(problemWithFile({ name: "ratings.csv", size: 400 })).toMatch(/isn’t a zip file/);
    expect(problemWithFile({ name: "zip", size: 400 })).toMatch(/isn’t a zip file/);
  });

  it("turns away a file over the limit, and names the limit", () => {
    expect(problemWithFile({ name: "export.zip", size: IMPORT_MAX_ZIP_BYTES + 1 })).toMatch(/over 20 MB/);
  });

  it("turns away an empty file", () => {
    expect(problemWithFile({ name: "export.zip", size: 0 })).toMatch(/empty/);
  });
});

describe("readExport", () => {
  it("reads the films out of an export", () => {
    const zip = makeZip({ "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n2026-01-05,A Quiet Orbit,2019,https://boxd.it/aaaa,5\n" });
    expect(readExport(zip).films).toEqual([{ title: "A Quiet Orbit", year: 2019, rating: 5, review: null, undatedReview: null }]);
  });

  it("says so when the bytes are not a zip", () => {
    expect(() => readExport(strToU8("just some text"))).toThrow(ImportError);
    expect(() => readExport(strToU8("just some text"))).toThrow(/That zip can’t be read/);
  });

  it("says so when the zip has none of the files an export has", () => {
    expect(() => readExport(makeZip({ "holiday.csv": "Name\nA Quiet Orbit\n" }))).toThrow(/isn’t a Letterboxd export/);
  });

  it("does not read a file by a path inside the zip, only the names it expects at the top", () => {
    const zip = makeZip({ "../ratings.csv": "Name,Year,Rating\nHalogen,2022,2\n", "deleted/ratings.csv": "Name,Year,Rating\nHalogen,2022,2\n" });
    expect(() => readExport(zip)).toThrow(/isn’t a Letterboxd export/);
  });

  it("says so when the export has the right files and no films", () => {
    expect(() => readExport(makeZip({ "ratings.csv": "Date,Name,Year,Letterboxd URI,Rating\n" }))).toThrow(/no films in it/);
  });
});
