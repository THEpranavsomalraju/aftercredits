import { describe, expect, it } from "vitest";
import { parseListFile, parseWatchlist } from "./extras";

// Every film and list here is made up. Never add a real person's export.

describe("parseWatchlist", () => {
  it("reads the films by name and year", () => {
    const text = "Date,Name,Year,Letterboxd URI\n2026-01-05,A Quiet Orbit,2019,https://boxd.it/aaaa\n2026-01-06,Halogen,,https://boxd.it/bbbb\n";
    expect(parseWatchlist(text)).toEqual([
      { title: "A Quiet Orbit", year: 2019 },
      { title: "Halogen", year: null },
    ]);
  });

  it("keeps a film once, and skips a row with no name", () => {
    const text = "Date,Name,Year\n2026-01-05,Halogen,2022\n2026-01-06,HALOGEN,2022\n2026-01-07,,2001\n";
    expect(parseWatchlist(text)).toEqual([{ title: "Halogen", year: 2022 }]);
  });

  it("gives no films for a file with no Name column, or no rows", () => {
    expect(parseWatchlist("Title,Year\nHalogen,2022\n")).toEqual([]);
    expect(parseWatchlist("")).toEqual([]);
  });
});

describe("parseListFile", () => {
  const whole = [
    "Letterboxd list export v7",
    "Date,Name,Tags,URL,Description",
    '2024-03-02,Films to rewatch,,https://boxd.it/list1,"Ones worth a second look, soon"',
    "",
    "Position,Name,Year,URL,Description",
    "1,A Quiet Orbit,2019,https://boxd.it/aaaa,The ending",
    "2,Halogen,2022,https://boxd.it/bbbb,",
    "",
  ].join("\n");

  it("reads the list's name, description and address, and its films in order with their notes", () => {
    expect(parseListFile(whole)).toEqual({
      name: "Films to rewatch",
      description: "Ones worth a second look, soon",
      url: "https://boxd.it/list1",
      films: [
        { title: "A Quiet Orbit", year: 2019, note: "The ending" },
        { title: "Halogen", year: 2022, note: "" },
      ],
    });
  });

  it("reads Windows line endings and a byte-order mark the same way", () => {
    expect(parseListFile(`\uFEFF${whole.replaceAll("\n", "\r\n")}`)).toEqual(parseListFile(whole));
  });

  it("reads a file that is only the films table, as a list with no name", () => {
    expect(parseListFile("Name,Year\nHalogen,2022\n")).toEqual({
      name: "",
      description: "",
      url: "",
      films: [{ title: "Halogen", year: 2022, note: "" }],
    });
  });

  it("finds the columns by name, in any order, with extra ones", () => {
    const text = "Name,Description\nShort ones,\n\nYear,Rating,Name\n2019,5,A Quiet Orbit\n";
    expect(parseListFile(text)).toMatchObject({ name: "Short ones", films: [{ title: "A Quiet Orbit", year: 2019, note: "" }] });
  });

  it("keeps a film once and skips rows with no name", () => {
    const text = "Position,Name,Year\n1,Halogen,2022\n2,Halogen,2022\n3,,1999\n";
    expect(parseListFile(text)?.films).toEqual([{ title: "Halogen", year: 2022, note: "" }]);
  });

  it("gives null for a file with no films table, or with no films in it", () => {
    expect(parseListFile("")).toBeNull();
    expect(parseListFile("this is not a list at all")).toBeNull();
    expect(parseListFile("Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-03-02,Empty,,,\n")).toBeNull();
    expect(parseListFile("Position,Name,Year,URL,Description\n")).toBeNull();
  });
});
