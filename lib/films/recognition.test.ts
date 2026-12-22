import { describe, expect, it } from "vitest";
import { awardsRow, recognitionRows, wikidataSentence } from "./recognition";
import type { FilmAwards, FilmDetails } from "./types";

// Made-up details with nothing in them.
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

const palme = { name: "Palme d'Or", year: 2019, won: true };
const picture = {
  name: "Academy Award for Best Picture",
  year: 2020,
  won: true,
};
const director = {
  name: "Academy Award for Best Director",
  year: 2020,
  won: false,
};
const editing = {
  name: "Academy Award for Best Film Editing",
  year: 2020,
  won: false,
};

function awards(shown: FilmAwards["shown"], moreWins = 0, moreNominations = 0): FilmAwards {
  return { shown, moreWins, moreNominations };
}

describe("awardsRow", () => {
  it("gives each win its own line, with the year", () => {
    expect(awardsRow(awards([palme, picture]))).toEqual({
      label: "Awards",
      lines: ["Palme d'Or, 2019", "Academy Award for Best Picture, 2020"],
    });
  });

  it("keeps the nominations apart from the wins", () => {
    expect(awardsRow(awards([palme, director, editing]))).toEqual({
      label: "Awards",
      lines: ["Palme d'Or, 2019"],
      nominated: ["Academy Award for Best Director, 2020", "Academy Award for Best Film Editing, 2020"],
    });
  });

  it("has no lines for a film that was only nominated", () => {
    expect(awardsRow(awards([director]))).toEqual({
      label: "Awards",
      lines: [],
      nominated: ["Academy Award for Best Director, 2020"],
    });
  });

  it("leaves the year out when there is none", () => {
    expect(awardsRow(awards([{ name: "Golden Lion", won: true }])).lines).toEqual(["Golden Lion"]);
    expect(awardsRow(awards([{ name: "Golden Lion", won: false }])).nominated).toEqual(["Golden Lion"]);
  });

  it("counts the nominations that are not listed", () => {
    expect(awardsRow(awards([director], 0, 6)).nominated).toEqual([
      "Academy Award for Best Director, 2020",
      "and 6 more nominations",
    ]);
    expect(awardsRow(awards([director], 0, 1)).nominated?.at(-1)).toBe("and 1 more nomination");
  });

  it("counts the wins that are not listed on a line of their own", () => {
    expect(awardsRow(awards([palme], 1, 0)).lines).toEqual(["Palme d'Or, 2019", "And 1 more win"]);
    expect(awardsRow(awards([palme], 2, 3))).toEqual({
      label: "Awards",
      lines: ["Palme d'Or, 2019", "And 2 more wins and 3 more nominations"],
    });
  });
});

describe("recognitionRows", () => {
  it("lists the premiere, the awards and the registry, in that order", () => {
    const details: FilmDetails = {
      ...nothing,
      premiere: { festival: "Venice Film Festival", date: "1954-08-25" },
      awards: awards([palme, director]),
      registryYear: 1997,
    };
    expect(recognitionRows(details)).toEqual([
      { label: "Premiered", lines: ["Venice Film Festival, 25 August 1954"] },
      { label: "Awards", lines: ["Palme d'Or, 2019"], nominated: ["Academy Award for Best Director, 2020"] },
      { label: "Registry", lines: ["National Film Registry, added 1997"] },
    ]);
  });

  it("leaves out what the film does not have, and never says it has no awards", () => {
    expect(recognitionRows({ ...nothing, registryYear: 2007 })).toEqual([
      { label: "Registry", lines: ["National Film Registry, added 2007"] },
    ]);
    expect(recognitionRows(nothing)).toEqual([]);
    expect(recognitionRows(undefined)).toEqual([]);
  });
});

describe("wikidataSentence", () => {
  it("names only what the page shows from Wikidata", () => {
    expect(wikidataSentence({ ...nothing, aspectRatio: "2.39:1", colour: "Colour" })).toBe(
      "The aspect ratio and colour come from Wikidata.",
    );
    expect(
      wikidataSentence({
        ...nothing,
        aspectRatio: "2.39:1",
        colour: "Colour",
        awards: awards([palme]),
      }),
    ).toBe("The aspect ratio, colour and awards come from Wikidata.");
    expect(
      wikidataSentence({
        ...nothing,
        aspectRatio: "2.39:1",
        colour: "Colour",
        awards: awards([palme]),
        registryYear: 1997,
      }),
    ).toBe("The aspect ratio, colour, awards and National Film Registry year come from Wikidata.");
  });

  it("agrees with one thing", () => {
    expect(wikidataSentence({ ...nothing, colour: "Colour" })).toBe("The colour comes from Wikidata.");
    expect(wikidataSentence({ ...nothing, registryYear: 1997 })).toBe(
      "The National Film Registry year comes from Wikidata.",
    );
    expect(wikidataSentence({ ...nothing, awards: awards([palme]) })).toBe("The awards come from Wikidata.");
  });

  it("says nothing when nothing came from Wikidata", () => {
    expect(wikidataSentence(nothing)).toBe("");
    expect(wikidataSentence({ ...nothing, aspectRatio: "", colour: "" })).toBe("");
    expect(
      wikidataSentence({
        ...nothing,
        premiere: { festival: "Sundance Film Festival", date: "2014-01-16" },
      }),
    ).toBe("");
    expect(wikidataSentence(undefined)).toBe("");
  });
});
