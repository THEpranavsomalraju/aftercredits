import { describe, expect, it } from "vitest";
import { creditRows, showsWikidata } from "./credits";
import type { FilmDetails } from "./types";

const ann = { id: 1, name: "Ann Lens" };
const bo = { id: 2, name: "Bo Cutter" };
const cy = { id: 3, name: "Cy Note" };
const di = { id: 4, name: "Di Chord" };
const ed = { id: 5, name: "Ed Page" };

// Made-up details, with something in every row.
const details: FilmDetails = {
  cinematography: [ann],
  editing: [bo],
  music: [cy, di],
  writing: [ed],
  cast: ["Flo Lead", "Gus Second"],
  countries: ["France"],
  language: "French",
  originalTitle: "Une orbite tranquille",
  aspectRatio: "1.37:1, 1.85:1",
  colour: "Black and white",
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
      { label: "Cinematography", value: "Ann Lens", crew: { role: "cinematography", people: [ann] } },
      { label: "Editing", value: "Bo Cutter", crew: { role: "editing", people: [bo] } },
      { label: "Music", value: "Cy Note, Di Chord", crew: { role: "music", people: [cy, di] } },
      { label: "Written by", value: "Ed Page", crew: { role: "writing", people: [ed] } },
      { label: "Cast", value: "Flo Lead, Gus Second" },
      { label: "Country", value: "France" },
      { label: "Language", value: "French" },
      { label: "Original title", value: "Une orbite tranquille" },
      { label: "Aspect ratio", value: "1.37:1, 1.85:1" },
      { label: "Picture", value: "Black and white" },
    ]);
  });

  it("gives a crew row its people and their role, and no other row", () => {
    const rows = creditRows(details);
    const withPeople = rows.filter((row) => row.crew).map((row) => row.label);
    expect(withPeople).toEqual(["Cinematography", "Editing", "Music", "Written by"]);
  });

  it("says Countries when there is more than one", () => {
    const rows = creditRows({ ...nothing, countries: ["France", "Belgium"] });
    expect(rows).toEqual([{ label: "Countries", value: "France, Belgium" }]);
  });

  it("leaves out the rows that have nothing to say", () => {
    const rows = creditRows({ ...nothing, editing: [bo], language: "French" });
    expect(rows.map((row) => row.label)).toEqual(["Editing", "Language"]);
  });

  it("gives no rows for a film with no details, such as a demo film", () => {
    expect(creditRows(undefined)).toEqual([]);
    expect(creditRows(nothing)).toEqual([]);
  });

  it("shows only the Wikidata row it has something for", () => {
    expect(creditRows({ ...nothing, colour: "Colour" })).toEqual([{ label: "Picture", value: "Colour" }]);
    expect(creditRows({ ...nothing, aspectRatio: "2.39:1" })).toEqual([{ label: "Aspect ratio", value: "2.39:1" }]);
    expect(creditRows({ ...nothing, aspectRatio: "", colour: "" })).toEqual([]);
  });
});

describe("showsWikidata", () => {
  it("is true when either Wikidata row shows", () => {
    expect(showsWikidata({ ...nothing, aspectRatio: "2.39:1" })).toBe(true);
    expect(showsWikidata({ ...nothing, colour: "Colour" })).toBe(true);
  });

  it("is false for a film with neither, and for a film with no details", () => {
    expect(showsWikidata(nothing)).toBe(false);
    expect(showsWikidata({ ...nothing, aspectRatio: "", colour: "" })).toBe(false);
    expect(showsWikidata(undefined)).toBe(false);
  });
});
