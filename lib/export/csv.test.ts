import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/letterboxd/csv";
import { csvCell, guardFormula, toCsv } from "./csv";

describe("csvCell", () => {
  it("leaves plain text alone", () => {
    expect(csvCell("Orbit")).toBe("Orbit");
  });

  it("wraps a cell with a comma, a quote or a line break", () => {
    expect(csvCell("Paris, Texas")).toBe('"Paris, Texas"');
    expect(csvCell('She said "no"')).toBe('"She said ""no"""');
    expect(csvCell("one\ntwo")).toBe('"one\ntwo"');
    expect(csvCell("one\r\ntwo")).toBe('"one\r\ntwo"');
  });

  it("wraps a cell with a space at either end, so the space survives", () => {
    expect(csvCell(" padded ")).toBe('" padded "');
  });

  it("writes numbers and yes/no as they are, and nothing as an empty cell", () => {
    expect(csvCell(4.5)).toBe("4.5");
    expect(csvCell(false)).toBe("false");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell("")).toBe("");
  });
});

describe("guardFormula", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1", "\n=1"])("puts a quote in front of %j", (text) => {
    expect(guardFormula(text)).toBe(`'${text}`);
  });

  it("leaves other text alone, even with the same characters later on", () => {
    expect(guardFormula("1 = 1")).toBe("1 = 1");
    expect(guardFormula("a-b")).toBe("a-b");
    expect(guardFormula("")).toBe("");
  });

  it("is applied before quoting", () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
  });

  it("does not touch a negative number, only text", () => {
    expect(csvCell(-1)).toBe("-1");
  });
});

describe("toCsv", () => {
  it("writes the header and each row on its own line", () => {
    expect(toCsv(["Title", "Year"], [["Orbit", 2024]])).toBe("Title,Year\r\nOrbit,2024\r\n");
  });

  it("is read back the same by the CSV reader", () => {
    const rows = [
      ["Paris, Texas", 'A "quoted" word', "line one\nline two", ""],
      ["plain", "trailing space ", "", "last"],
    ];
    expect(parseCsv(toCsv(["a", "b", "c", "d"], rows))).toEqual([["a", "b", "c", "d"], ...rows]);
  });
});
