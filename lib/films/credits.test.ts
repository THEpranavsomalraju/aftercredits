import { describe, expect, it } from "vitest";
import { creditRows } from "./credits";
import type { FilmDetails } from "./types";

// Made-up details, with something in every row.
const details: FilmDetails = {
  cinematography: ["Ann Lens"],
  editing: ["Bo Cutter"],
  music: ["Cy Note", "Di Chord"],
  writing: ["Ed Page"],
  cast: ["Flo Lead", "Gus Second"],
  countries: ["France"],
  language: "French",
  originalTitle: "Une orbite tranquille",
};

const nothing: FilmDetails = {
  cinematography: [],
  editing: [],
  music: [],
  writing: [],
  cast: [],
  countries: [],
  language: "",
  originalTitle: "",
};

describe("creditRows", () => {
  it("lists every row in order, joining several names with commas", () => {
    expect(creditRows(details)).toEqual([
      { label: "Cinematography", value: "Ann Lens" },
      { label: "Editing", value: "Bo Cutter" },
      { label: "Music", value: "Cy Note, Di Chord" },
      { label: "Written by", value: "Ed Page" },
      { label: "Cast", value: "Flo Lead, Gus Second" },
      { label: "Country", value: "France" },
      { label: "Language", value: "French" },
      { label: "Original title", value: "Une orbite tranquille" },
    ]);
  });

  it("says Countries when there is more than one", () => {
    const rows = creditRows({ ...nothing, countries: ["France", "Belgium"] });
    expect(rows).toEqual([{ label: "Countries", value: "France, Belgium" }]);
  });

  it("leaves out the rows that have nothing to say", () => {
    const rows = creditRows({ ...nothing, editing: ["Bo Cutter"], language: "French" });
    expect(rows.map((row) => row.label)).toEqual(["Editing", "Language"]);
  });

  it("gives no rows for a film with no details, such as a demo film", () => {
    expect(creditRows(undefined)).toEqual([]);
    expect(creditRows(nothing)).toEqual([]);
  });
});
