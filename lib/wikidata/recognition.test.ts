import { describe, expect, it } from "vitest";
import { FILM_AWARDS_SHOWN } from "@/lib/config";
import { awardsFromClaims, registryYearFromClaims, toRecognition } from "./recognition";

// Real Wikidata pages for awards we show.
const PALME_DOR = "Q179808";
const GOLDEN_BEAR = "Q154590";
const BEST_PICTURE = "Q102427";
const BEST_DIRECTOR = "Q103360";
const BEST_CINEMATOGRAPHY = "Q131520";
const BEST_CINEMATOGRAPHY_COLOR = "Q21995136";
// A real award that we do not show.
const WORST_DIRECTOR = "Q1238714";
const NATIONAL_FILM_REGISTRY = "Q823422";

// Wikidata's names for the facts.
const WON = "P166";
const NOMINATED = "P1411";
const PART_OF = "P361";
const POINT_IN_TIME = "P585";
const START_TIME = "P580";

/** An extra fact holding a day, shaped as Wikidata sends it. */
function time(value: string) {
  return {
    snaktype: "value",
    datavalue: { value: { time: value, precision: 9 }, type: "time" },
  };
}

/** One statement linking to a page, with the year of the ceremony when one is given. */
function statement(pageId: string, year?: number, rank = "normal") {
  return {
    rank,
    mainsnak: {
      snaktype: "value",
      datavalue: { value: { id: pageId }, type: "wikibase-entityid" },
    },
    ...(year !== undefined && {
      qualifiers: { [POINT_IN_TIME]: [time(`+${year}-02-26T00:00:00Z`)] },
    }),
  };
}

describe("awardsFromClaims", () => {
  it("lists the wins before the nominations", () => {
    const awards = awardsFromClaims({
      [NOMINATED]: [statement(BEST_DIRECTOR, 2017)],
      [WON]: [statement(BEST_PICTURE, 2017)],
    });
    expect(awards).toEqual({
      shown: [
        { name: "Academy Award for Best Picture", year: 2017, won: true },
        { name: "Academy Award for Best Director", year: 2017, won: false },
      ],
      moreWins: 0,
      moreNominations: 0,
    });
  });

  it("lists an award the film won once, as a win, when Wikidata also has the nomination", () => {
    const awards = awardsFromClaims({
      [WON]: [statement(BEST_PICTURE, 2017)],
      [NOMINATED]: [statement(BEST_PICTURE, 2017)],
    });
    expect(awards?.shown).toEqual([{ name: "Academy Award for Best Picture", year: 2017, won: true }]);
  });

  it("lists an award once when Wikidata states it twice, or under two pages with one name", () => {
    const twice = awardsFromClaims({
      [WON]: [statement(GOLDEN_BEAR, 1957), statement(GOLDEN_BEAR, 1957)],
    });
    expect(twice?.shown).toHaveLength(1);

    const split = awardsFromClaims({
      [NOMINATED]: [statement(BEST_CINEMATOGRAPHY_COLOR, 1955), statement(BEST_CINEMATOGRAPHY, 1955)],
    });
    expect(split?.shown).toEqual([{ name: "Academy Award for Best Cinematography", year: 1955, won: false }]);
  });

  it("sorts by year, then puts the bigger award first, and an award with no year last", () => {
    const awards = awardsFromClaims({
      [WON]: [
        statement(BEST_DIRECTOR),
        statement(BEST_DIRECTOR + "0"),
        statement(BEST_CINEMATOGRAPHY, 2020),
        statement(BEST_PICTURE, 2020),
        statement(PALME_DOR, 2019),
      ],
    });
    expect(awards?.shown.map((award) => award.name)).toEqual([
      "Palme d'Or",
      "Academy Award for Best Picture",
      "Academy Award for Best Cinematography",
      "Academy Award for Best Director",
    ]);
  });

  it("keeps an award that has no year, without one", () => {
    const awards = awardsFromClaims({ [WON]: [statement(PALME_DOR)] });
    expect(awards?.shown).toEqual([{ name: "Palme d'Or", won: true }]);
  });

  it("reads a year that Wikidata gives without a day", () => {
    const yearOnly = {
      ...statement(GOLDEN_BEAR),
      qualifiers: { [POINT_IN_TIME]: [time("+1957-00-00T00:00:00Z")] },
    };
    expect(awardsFromClaims({ [WON]: [yearOnly] })?.shown[0].year).toBe(1957);
  });

  it("ignores an award we do not show", () => {
    expect(awardsFromClaims({ [NOMINATED]: [statement(WORST_DIRECTOR, 1981)] })).toBeUndefined();
    const mixed = awardsFromClaims({
      [WON]: [statement(WORST_DIRECTOR, 1981), statement(GOLDEN_BEAR, 1957)],
    });
    expect(mixed?.shown.map((award) => award.name)).toEqual(["Golden Bear"]);
  });

  it("skips a statement that Wikidata marks as wrong", () => {
    expect(awardsFromClaims({ [WON]: [statement(PALME_DOR, 2019, "deprecated")] })).toBeUndefined();
  });

  it("a win marked as wrong does not hide the nomination", () => {
    const awards = awardsFromClaims({
      [WON]: [statement(BEST_PICTURE, 2017, "deprecated")],
      [NOMINATED]: [statement(BEST_PICTURE, 2017)],
    });
    expect(awards?.shown).toEqual([{ name: "Academy Award for Best Picture", year: 2017, won: false }]);
  });

  it("gives nothing, and never an empty list, for a film with no awards", () => {
    expect(awardsFromClaims({})).toBeUndefined();
    expect(awardsFromClaims({ [WON]: [], [NOMINATED]: [] })).toBeUndefined();
  });

  it("skips statements it cannot read", () => {
    const odd = [null, "Q179808", { rank: "normal" }, { rank: "normal", mainsnak: { snaktype: "novalue" } }];
    expect(awardsFromClaims({ [WON]: odd })).toBeUndefined();
    // A year that is not a day we can read leaves the award without one.
    const oddYear = {
      ...statement(PALME_DOR),
      qualifiers: { [POINT_IN_TIME]: [{ snaktype: "somevalue" }, "2019"] },
    };
    expect(awardsFromClaims({ [WON]: [oddYear] })?.shown).toEqual([{ name: "Palme d'Or", won: true }]);
  });

  it("lists no more than the cap, wins first, and counts the rest", () => {
    // Every Academy Award we show, as nominations, and two wins.
    const academyAwards = [
      "Q102427", "Q103360", "Q103916", "Q103618", "Q106291", "Q106301", "Q41417", "Q107258",
      "Q131520", "Q281939", "Q488651", "Q277751", "Q277536", "Q487136",
    ];
    expect(academyAwards.length).toBeGreaterThan(FILM_AWARDS_SHOWN);

    const awards = awardsFromClaims({
      [WON]: [statement(PALME_DOR, 2019), statement(GOLDEN_BEAR, 2019)],
      [NOMINATED]: academyAwards.map((id) => statement(id, 2020)),
    });
    expect(awards?.shown).toHaveLength(FILM_AWARDS_SHOWN);
    expect(awards?.shown.slice(0, 2).every((award) => award.won)).toBe(true);
    expect(awards?.moreWins).toBe(0);
    expect(awards?.moreNominations).toBe(academyAwards.length - (FILM_AWARDS_SHOWN - 2));

    const allWins = awardsFromClaims({
      [WON]: academyAwards.map((id) => statement(id, 2020)),
    });
    expect(allWins?.moreWins).toBe(academyAwards.length - FILM_AWARDS_SHOWN);
    expect(allWins?.moreNominations).toBe(0);
  });
});

describe("registryYearFromClaims", () => {
  /** "Part of" a page, since the year given. */
  function partOf(pageId: string, since?: string, rank = "normal") {
    return {
      ...statement(pageId, undefined, rank),
      ...(since && { qualifiers: { [START_TIME]: [time(since)] } }),
    };
  }

  it("reads the year the film was added", () => {
    expect(
      registryYearFromClaims({
        [PART_OF]: [partOf(NATIONAL_FILM_REGISTRY, "+1997-00-00T00:00:00Z")],
      }),
    ).toBe(1997);
  });

  it("finds the registry among other things the film is part of", () => {
    const claims = {
      [PART_OF]: [partOf("Q42", "+1954-00-00T00:00:00Z"), partOf(NATIONAL_FILM_REGISTRY, "+2007-00-00T00:00:00Z")],
    };
    expect(registryYearFromClaims(claims)).toBe(2007);
  });

  it("gives nothing for a film that is not in the registry", () => {
    expect(registryYearFromClaims({})).toBeUndefined();
    expect(
      registryYearFromClaims({
        [PART_OF]: [partOf("Q42", "+1954-00-00T00:00:00Z")],
      }),
    ).toBeUndefined();
  });

  it("gives nothing when Wikidata does not say when, or marks the statement as wrong", () => {
    expect(registryYearFromClaims({ [PART_OF]: [partOf(NATIONAL_FILM_REGISTRY)] })).toBeUndefined();
    const wrong = partOf(NATIONAL_FILM_REGISTRY, "+1997-00-00T00:00:00Z", "deprecated");
    expect(registryYearFromClaims({ [PART_OF]: [wrong] })).toBeUndefined();
  });

  it("does not take the day of an award for the day the film was added", () => {
    // The right page, but with the wrong extra fact.
    expect(
      registryYearFromClaims({
        [PART_OF]: [statement(NATIONAL_FILM_REGISTRY, 1997)],
      }),
    ).toBeUndefined();
  });
});

describe("toRecognition", () => {
  it("picks out the awards and the registry year", () => {
    const film = {
      claims: {
        [WON]: [statement(GOLDEN_BEAR, 1957)],
        [PART_OF]: [
          {
            ...statement(NATIONAL_FILM_REGISTRY),
            qualifiers: { [START_TIME]: [time("+2007-00-00T00:00:00Z")] },
          },
        ],
      },
    };
    expect(toRecognition(film)).toEqual({
      awards: {
        shown: [{ name: "Golden Bear", year: 1957, won: true }],
        moreWins: 0,
        moreNominations: 0,
      },
      registryYear: 2007,
    });
  });

  it("gives nothing, not empty values, for a film with neither", () => {
    expect(toRecognition({ claims: {} })).toEqual({});
  });

  it("gives nothing for anything that is not a film, and never throws", () => {
    for (const odd of [undefined, null, "Q11", 7, {}, { claims: "none" }, { missing: "" }]) {
      expect(toRecognition(odd)).toEqual({});
    }
  });
});
