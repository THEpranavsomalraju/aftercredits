import { describe, expect, it } from "vitest";
import { parseCsv, parseCsvRecords } from "./csv";

describe("parseCsv", () => {
  it("reads plain rows", () => {
    expect(parseCsv("a,b\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("keeps commas, quotes, and line breaks inside quoted cells", () => {
    const text = 'Name,Review\n"Paris, Texas","She said ""wow"".\nThen left."\n';
    expect(parseCsv(text)).toEqual([
      ["Name", "Review"],
      ["Paris, Texas", 'She said "wow".\nThen left.'],
    ]);
  });

  it("handles Windows line endings, a missing final line break, and blank lines", () => {
    expect(parseCsv("a,b\r\n\r\n1,2")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("keeps empty cells and accents", () => {
    expect(parseCsv("Amélie,,2001")).toEqual([["Amélie", "", "2001"]]);
  });

  it("drops a byte-order mark", () => {
    expect(parseCsv("\uFEFFa,b")).toEqual([["a", "b"]]);
  });
});

describe("parseCsvRecords", () => {
  it("keys each row by lower-case header name", () => {
    expect(parseCsvRecords("Name,Watched Date\nHalogen,2026-01-02")).toEqual([
      { name: "Halogen", "watched date": "2026-01-02" },
    ]);
  });

  it("fills short rows with empty text", () => {
    expect(parseCsvRecords("Name,Year,Rating\nHalogen,2022")).toEqual([
      { name: "Halogen", year: "2022", rating: "" },
    ]);
  });

  it("returns nothing for empty text", () => {
    expect(parseCsvRecords("")).toEqual([]);
  });
});
