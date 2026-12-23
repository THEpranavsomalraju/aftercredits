import { describe, expect, it } from "vitest";
import { castOf } from "./rows";

// The credits table as a film saved at any time has it: the cast by name, with no person behind a name.
const credits = [
  { role: "director", position: 0, name: "Ines Valdarno", tmdbPersonId: 10 },
  { role: "cast", position: 0, name: "Flo Lead", tmdbPersonId: null },
  { role: "cast", position: 1, name: "Gus Second", tmdbPersonId: null },
];

describe("castOf", () => {
  it("reads the new shape: people with an id, a character and maybe a photo", () => {
    const saved = [
      { id: 20, name: "Flo Lead", character: "The Engineer", photoPath: "/flo.jpg" },
      { id: 21, name: "Gus Second", character: "" },
    ];
    expect(castOf(saved, credits)).toEqual(saved);
  });

  it("reads the old shape: the names in the credits table, each with no page, no character and no photo", () => {
    expect(castOf(undefined, credits)).toEqual([
      { name: "Flo Lead", character: "" },
      { name: "Gus Second", character: "" },
    ]);
  });

  it("falls back to the names when the saved people are not what a page can show", () => {
    const names = [
      { name: "Flo Lead", character: "" },
      { name: "Gus Second", character: "" },
    ];
    expect(castOf(["Flo Lead", "Gus Second"], credits)).toEqual(names);
    expect(castOf([{ id: 20, name: "Flo Lead", character: "The Engineer", photoPath: "flo.jpg" }], credits)).toEqual(names);
    expect(castOf("nonsense", credits)).toEqual(names);
    expect(castOf([], credits)).toEqual(names);
  });

  it("gives no cast for a film with none in either place", () => {
    expect(castOf(undefined, [credits[0]])).toEqual([]);
  });
});
