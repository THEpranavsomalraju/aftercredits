import { describe, expect, it } from "vitest";
import { readPlainCsvText } from "./sources/plain-csv";
import { UNMATCHED_CSV_HEADER, unmatchedCsv } from "./unmatched-csv";

// Every film here is made up.

describe("unmatchedCsv", () => {
  it("writes one row per film, with its year and rating when the file had them", () => {
    const csv = unmatchedCsv([
      { title: "The Lost Reel", year: 1970, rating: 4.5 },
      { title: "Unknown Harbour", year: null, rating: null },
      { title: "Nine Pears", year: 1987, rating: null },
    ]);
    expect(csv).toBe("Title,Year,Rating\r\nThe Lost Reel,1970,4.5\r\nUnknown Harbour,,\r\nNine Pears,1987,\r\n");
  });

  it("has only its header when every film was found", () => {
    expect(unmatchedCsv([])).toBe(`${UNMATCHED_CSV_HEADER.join(",")}\r\n`);
  });

  it("wraps a title with a comma, a quote or a line break, so it stays one cell", () => {
    expect(unmatchedCsv([{ title: 'Swans, "Concrete"', year: 1978, rating: 3 }])).toBe('Title,Year,Rating\r\n"Swans, ""Concrete""",1978,3\r\n');
    expect(unmatchedCsv([{ title: "Two\nLines", year: null, rating: null }])).toBe('Title,Year,Rating\r\n"Two\nLines",,\r\n');
  });

  it("guards a title a spreadsheet would run as a formula", () => {
    for (const title of ["=HYPERLINK(1)", "+1", "-1", "@home"]) {
      expect(unmatchedCsv([{ title, year: null, rating: null }])).toBe(`Title,Year,Rating\r\n'${title},,\r\n`);
    }
  });

  it("can be read back by the import screen as a plain CSV file", () => {
    const films = [
      { title: "The Lost Reel", year: 1970, rating: 4.5 },
      { title: 'Swans, "Concrete"', year: 1978, rating: 3 },
      { title: "Unknown Harbour", year: null, rating: null },
    ];
    const read = readPlainCsvText(unmatchedCsv(films));
    expect(read.kind).toBe("csv");
    expect(read.whole.films.map(({ title, year, rating }) => ({ title, year, rating }))).toEqual(films);
    expect(read.whole.warnings).toEqual([]);
  });
});
