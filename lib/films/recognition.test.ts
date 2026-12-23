import { describe, expect, it } from "vitest";
import type { FilmAwardsFound } from "@/lib/awards/film";
import type { SourcedAward } from "@/lib/awards/types";
import { AWARD_PEOPLE_SHOWN, FILM_AWARDS_SHOWN } from "@/lib/config";
import { awardText, firstAwardRows, recognition, wikidataSentence } from "./recognition";
import type { Film, FilmAwards, FilmDetails } from "./types";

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

/** A made-up film with these details. */
function film(details: FilmDetails | undefined, rest: Partial<Film> = {}): Film {
  return { id: "kite", details, ...rest } as Film;
}

const palme = { name: "Palme d'Or", year: 2019, won: true };
const picture = { name: "Academy Award for Best Picture", year: 2020, won: true };
const director = { name: "Academy Award for Best Director", year: 2020, won: false };
const editing = { name: "Academy Award for Best Film Editing", year: 2020, won: false };

function awards(shown: FilmAwards["shown"], moreWins = 0, moreNominations = 0): FilmAwards {
  return { shown, moreWins, moreNominations };
}

/** A fuller award, as lib/awards gives it. */
function sourced(name: string, won: boolean, rest: Partial<SourcedAward> = {}): SourcedAward {
  return { name, won, year: 2020, people: [], sources: ["wikidata"], ...rest };
}

const WIKIDATA = { source: "wikidata" as const, title: "Wikidata", url: "https://www.wikidata.org/wiki/Q1" };
const LIST = { source: "wikipedia" as const, title: "List of accolades received by X", url: "https://en.wikipedia.org/wiki/List_of_accolades_received_by_X" };
const ARTICLE = { source: "wikipedia" as const, title: "X (film)", url: "https://en.wikipedia.org/wiki/X_(film)" };

describe("awardText", () => {
  it("writes the award, then the year", () => {
    expect(awardText(palme)).toBe("Palme d'Or, 2019");
  });

  it("leaves the year out when there is none", () => {
    expect(awardText({ name: "Golden Lion", won: true })).toBe("Golden Lion");
    expect(awardText({ name: "César Award for Best Actor", won: true, people: ["Tahar Rahim"] })).toBe("César Award for Best Actor (Tahar Rahim)");
  });

  it("names who a person's award went to", () => {
    const actress = { name: "Academy Award for Best Actress", year: 2018, won: false };
    expect(awardText({ ...actress, people: ["Saoirse Ronan"] })).toBe("Academy Award for Best Actress, 2018 (Saoirse Ronan)");
    expect(awardText({ ...actress, people: ["A B", "C D"] })).toBe("Academy Award for Best Actress, 2018 (A B and C D)");
    expect(awardText({ ...actress, people: ["A B", "C D", "E F"] })).toBe("Academy Award for Best Actress, 2018 (A B, C D and E F)");
    expect(awardText({ ...actress, people: [] })).toBe("Academy Award for Best Actress, 2018");
  });

  it("counts the people past the first few", () => {
    const people = Array.from({ length: AWARD_PEOPLE_SHOWN + 2 }, (_, index) => `Person ${index + 1}`);
    const shown = people.slice(0, AWARD_PEOPLE_SHOWN).join(", ");
    expect(awardText({ name: "X", won: true, people })).toBe(`X (${shown} and 2 others)`);
    expect(awardText({ name: "X", won: true, people: people.slice(0, AWARD_PEOPLE_SHOWN + 1) })).toBe(`X (${shown} and 1 other)`);
  });
});

describe("firstAwardRows", () => {
  it("tells the wins from the nominations, each on a row of its own", () => {
    expect(firstAwardRows(awards([palme, picture, director, editing]))).toEqual([
      { label: "Won", lines: ["Palme d'Or, 2019", "Academy Award for Best Picture, 2020"] },
      {
        label: "Nominated for",
        lines: ["Academy Award for Best Director, 2020", "Academy Award for Best Film Editing, 2020"],
        quiet: true,
      },
    ]);
  });

  it("has no row for a result the film does not have", () => {
    expect(firstAwardRows(awards([director])).map((row) => row.label)).toEqual(["Nominated for"]);
    expect(firstAwardRows(awards([palme])).map((row) => row.label)).toEqual(["Won"]);
    expect(firstAwardRows(awards([]))).toEqual([]);
  });

  it("counts the awards that are not listed", () => {
    expect(firstAwardRows(awards([palme, director], 2, 6))).toEqual([
      { label: "Won", lines: ["Palme d'Or, 2019", "and 2 more"] },
      { label: "Nominated for", lines: ["Academy Award for Best Director, 2020", "and 6 more"], quiet: true },
    ]);
    expect(firstAwardRows(awards([palme], 0, 1))).toEqual([
      { label: "Won", lines: ["Palme d'Or, 2019"] },
      { label: "Nominated for", lines: ["1 award"], quiet: true },
    ]);
    expect(firstAwardRows(awards([], 0, 3))[0].lines).toEqual(["3 awards"]);
  });
});

describe("recognition, before the fuller awards arrive", () => {
  it("lists the premiere, the wins, the nominations and the registry, in that order", () => {
    const details: FilmDetails = {
      ...nothing,
      premiere: { place: "Venice Film Festival", date: "1954-08-25" },
      awards: awards([palme, director]),
      registryYear: 1997,
    };
    expect(recognition(film(details, { wikidataId: "Q1" }))).toEqual({
      rows: [
        { label: "Premiered", lines: ["Venice Film Festival, 25 August 1954"] },
        { label: "Won", lines: ["Palme d'Or, 2019"] },
        { label: "Nominated for", lines: ["Academy Award for Best Director, 2020"], quiet: true },
        { label: "Registry", lines: ["National Film Registry, added 1997"] },
      ],
      credits: [WIKIDATA],
    });
  });

  it("leaves out what the film does not have, never says it has no awards, and credits nobody for nothing", () => {
    expect(recognition(film({ ...nothing, registryYear: 2007 }, { wikidataId: "Q1" }))).toEqual({
      rows: [{ label: "Registry", lines: ["National Film Registry, added 2007"] }],
      credits: [],
    });
    expect(recognition(film(nothing))).toEqual({ rows: [], credits: [] });
    expect(recognition(film(undefined))).toEqual({ rows: [], credits: [] });
  });

  it("shows the same thing when no source answered", () => {
    const details = { ...nothing, awards: awards([palme]) };
    expect(recognition(film(details, { wikidataId: "Q1" }), null)).toEqual(recognition(film(details, { wikidataId: "Q1" })));
  });
});

describe("recognition, with the fuller awards", () => {
  function found(list: SourcedAward[], rest: Partial<FilmAwardsFound> = {}): FilmAwardsFound {
    return { awards: list, credits: [WIKIDATA, LIST], ...rest };
  }

  it("shows the fuller awards in place of the first ones, with who each went to", () => {
    const details = { ...nothing, awards: awards([director]) };
    const fuller = found([
      sourced("Academy Award for Best Picture", true),
      sourced("Academy Award for Best Actress", false, { year: 2018, people: ["Saoirse Ronan"], sources: ["wikipedia", "wikidata"] }),
    ]);
    expect(recognition(film(details, { wikidataId: "Q1" }), fuller)).toEqual({
      rows: [
        { label: "Won", lines: ["Academy Award for Best Picture, 2020"] },
        { label: "Nominated for", lines: ["Academy Award for Best Actress, 2018 (Saoirse Ronan)"], quiet: true },
      ],
      credits: [WIKIDATA, LIST],
    });
  });

  it("lists the first few, wins first, and keeps all the rest to open", () => {
    const wins = [sourced("W1", true), sourced("W2", true)];
    const nominations = Array.from({ length: FILM_AWARDS_SHOWN }, (_, index) => sourced(`N${index + 1}`, false));
    const { rows } = recognition(film(nothing), found([...wins, ...nominations]));

    expect(rows[0]).toEqual({ label: "Won", lines: ["W1, 2020", "W2, 2020"] });
    expect(rows[1].lines).toHaveLength(FILM_AWARDS_SHOWN - 2);
    expect(rows[1].more).toEqual({ summary: "and 2 more", lines: [`N${FILM_AWARDS_SHOWN - 1}, 2020`, `N${FILM_AWARDS_SHOWN}, 2020`] });
    // Every award is there, shown or to open.
    const all = rows.flatMap((row) => [...row.lines, ...(row.more?.lines ?? [])]);
    expect(all).toHaveLength(FILM_AWARDS_SHOWN + 2);
  });

  it("counts the nominations when the wins alone fill the first few", () => {
    const wins = Array.from({ length: FILM_AWARDS_SHOWN + 1 }, (_, index) => sourced(`W${index + 1}`, true));
    const { rows } = recognition(film(nothing), found([...wins, sourced("N1", false)]));

    expect(rows[0].lines).toHaveLength(FILM_AWARDS_SHOWN);
    expect(rows[0].more).toEqual({ summary: "and 1 more", lines: [`W${FILM_AWARDS_SHOWN + 1}, 2020`] });
    expect(rows[1]).toEqual({ label: "Nominated for", lines: [], quiet: true, more: { summary: "1 award", lines: ["N1, 2020"] } });
  });

  it("keeps the first awards, credited to Wikidata, when the sources answered but had none", () => {
    const details = { ...nothing, awards: awards([palme]) };
    expect(recognition(film(details, { wikidataId: "Q1" }), found([], { credits: [] }))).toEqual({
      rows: [{ label: "Won", lines: ["Palme d'Or, 2019"] }],
      credits: [WIKIDATA],
    });
  });

  it("shows a premiere that TMDB and Wikipedia agree on, and credits the article for it", () => {
    const details = { ...nothing, earliestPremiere: { place: "New York City, New York", date: "1954-08-04" } };
    const fuller = found([], { credits: [], firstRelease: { date: "1954-08-04", place: "New York City" }, article: ARTICLE });
    expect(recognition(film(details), fuller)).toEqual({
      rows: [{ label: "Premiered", lines: ["New York City, New York, 4 August 1954"] }],
      credits: [ARTICLE],
    });
    // Before Wikipedia has answered, there is nothing to confirm it, so nothing is shown.
    expect(recognition(film(details)).rows).toEqual([]);
  });

  it("does not credit the article for a premiere it did not change", () => {
    const venice = { place: "Venice Film Festival", date: "2018-09-02" };
    const details = { ...nothing, premiere: venice, earliestPremiere: venice };
    const fuller = found([], { credits: [], firstRelease: { date: "2018-09-02", place: "Venice" }, article: ARTICLE });
    expect(recognition(film(details), fuller).credits).toEqual([]);
  });

  it("credits the article when it names a different festival on the first day", () => {
    const toronto = { place: "Toronto International Film Festival", date: "2020-09-11" };
    const details = { ...nothing, premiere: toronto, earliestPremiere: toronto };
    const fuller = found([], { credits: [], firstRelease: { date: "2020-09-11", place: "Venice" }, article: ARTICLE });
    expect(recognition(film(details), fuller)).toEqual({
      rows: [{ label: "Premiered", lines: ["Venice Film Festival, 11 September 2020"] }],
      credits: [ARTICLE],
    });
  });

  it("credits a page once, when both the awards and the premiere came from it", () => {
    const details = { ...nothing, earliestPremiere: { place: "New York City, New York", date: "1954-08-04" } };
    const fuller = found([sourced("Golden Lion", false, { sources: ["wikipedia"] })], {
      credits: [ARTICLE],
      firstRelease: { date: "1954-08-04", place: "New York City" },
      article: ARTICLE,
    });
    expect(recognition(film(details), fuller).credits).toEqual([ARTICLE]);
  });
});

describe("wikidataSentence", () => {
  it("names only what the page shows from Wikidata", () => {
    expect(wikidataSentence({ ...nothing, aspectRatio: "2.39:1", colour: "Colour" })).toBe(
      "The aspect ratio and colour come from Wikidata.",
    );
    expect(wikidataSentence({ ...nothing, aspectRatio: "2.39:1", colour: "Colour", registryYear: 1997 })).toBe(
      "The aspect ratio, colour and National Film Registry year come from Wikidata.",
    );
  });

  it("leaves the awards out, because they are credited next to themselves", () => {
    expect(wikidataSentence({ ...nothing, awards: awards([palme]) })).toBe("");
    expect(wikidataSentence({ ...nothing, colour: "Colour", awards: awards([palme]) })).toBe("The colour comes from Wikidata.");
  });

  it("agrees with one thing", () => {
    expect(wikidataSentence({ ...nothing, colour: "Colour" })).toBe("The colour comes from Wikidata.");
    expect(wikidataSentence({ ...nothing, registryYear: 1997 })).toBe("The National Film Registry year comes from Wikidata.");
  });

  it("says nothing when nothing came from Wikidata", () => {
    expect(wikidataSentence(nothing)).toBe("");
    expect(wikidataSentence({ ...nothing, aspectRatio: "", colour: "" })).toBe("");
    expect(wikidataSentence({ ...nothing, premiere: { place: "Sundance Film Festival", date: "2014-01-16" } })).toBe("");
    expect(wikidataSentence(undefined)).toBe("");
  });
});
