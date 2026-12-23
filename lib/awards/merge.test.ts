import { describe, expect, it } from "vitest";
import { AWARD_FIRST_YEAR } from "@/lib/config";
import { mergeAwards, samePerson } from "./merge";
import type { SourceAward } from "./types";

/** One award as a source tells it. */
function told(name: string, won: boolean, rest: Partial<SourceAward> = {}): SourceAward {
  return { name, won, people: [], ...rest };
}

const PICTURE = "Academy Award for Best Picture";
const DIRECTOR = "Academy Award for Best Director";
const ACTRESS = "Academy Award for Best Actress";
const PALME = "Palme d'Or";

describe("samePerson", () => {
  it("knows one person written two ways", () => {
    expect(samePerson("Tony Leung", "Tony Leung Chiu-wai")).toBe(true);
    expect(samePerson("Takamasa Ōe", "Takamasa Oe")).toBe(true);
    expect(samePerson("Frances McDormand", "frances mcdormand")).toBe(true);
  });

  it("tells two people apart", () => {
    expect(samePerson("Joel Coen", "Ethan Coen")).toBe(false);
    expect(samePerson("Saoirse Ronan", "Laurie Metcalf")).toBe(false);
  });
});

describe("mergeAwards", () => {
  it("rule 1: the same award from both sources is one award", () => {
    const merged = mergeAwards([told(PALME, true, { roughYear: 2019 })], [told(PALME, true, { year: 2019 })]);
    expect(merged).toEqual([{ name: PALME, won: true, year: 2019, people: [], sources: ["wikidata", "wikipedia"] }]);
  });

  it("rule 1: is one award even when the sources give different years", () => {
    const merged = mergeAwards([told(PICTURE, true, { year: 2019 })], [told(PICTURE, true, { year: 2020 })]);
    expect(merged).toHaveLength(1);
    expect(merged[0].year).toBe(2020);
  });

  it("rule 2: uses Wikipedia's year before Wikidata's", () => {
    expect(mergeAwards([told(PALME, true, { year: 1975 })], [told(PALME, true, { year: 1976 })])[0].year).toBe(1976);
  });

  it("rule 2: uses Wikidata's year when it knows the day and Wikipedia has no year", () => {
    expect(mergeAwards([told(PICTURE, true, { year: 2020 })], [told(PICTURE, true)])[0].year).toBe(2020);
    expect(mergeAwards([told(PICTURE, true, { year: 2020, roughYear: 2019 })], [])[0].year).toBe(2020);
  });

  it("rule 2: uses a year-only date from Wikidata for a festival's prize", () => {
    expect(mergeAwards([told(PALME, true, { roughYear: 2019 })], [])[0].year).toBe(2019);
  });

  it("rule 2: shows a ceremony's award without a year when Wikidata knows only the year", () => {
    for (const name of [PICTURE, "Golden Globe for Best Motion Picture, Drama", "BAFTA Award for Best Film", "César Award for Best Film"]) {
      const [award] = mergeAwards([told(name, true, { roughYear: 1980 })], []);
      expect(award, name).toEqual({ name, won: true, people: [], sources: ["wikidata"] });
      expect(award, name).not.toHaveProperty("year");
    }
  });

  it("rule 2: takes the year from the win, else from the nomination", () => {
    const wikipedia = [told(ACTRESS, true, { year: 2018, people: ["Frances McDormand"] }), told(ACTRESS, false, { year: 2017, people: ["Sally Hawkins"] })];
    expect(mergeAwards([], wikipedia).map((award) => award.year)).toEqual([2018, 2018]);
    expect(mergeAwards([told(PICTURE, false, { year: 2018 })], [told(PICTURE, false)])[0].year).toBe(2018);
  });

  it(`rule 2: does not believe a year before ${AWARD_FIRST_YEAR}`, () => {
    expect(mergeAwards([told(PALME, true, { year: AWARD_FIRST_YEAR - 1 })], [])[0]).not.toHaveProperty("year");
  });

  it("rule 3: a win from either source beats a nomination from the other", () => {
    expect(mergeAwards([told(PICTURE, false, { year: 2020 })], [told(PICTURE, true, { year: 2020 })])).toEqual([
      { name: PICTURE, won: true, year: 2020, people: [], sources: ["wikipedia"] },
    ]);
    expect(mergeAwards([told(PICTURE, true, { year: 2020 })], [told(PICTURE, false, { year: 2020 })])).toEqual([
      { name: PICTURE, won: true, year: 2020, people: [], sources: ["wikidata"] },
    ]);
  });

  it("rule 3: a person's award that was won is not also shown as a nomination", () => {
    const wikidata = [told(DIRECTOR, false, { year: 2020, people: ["Bong Joon-ho"] })];
    const wikipedia = [told(DIRECTOR, true, { year: 2020, people: ["Bong Joon-ho"] })];
    expect(mergeAwards(wikidata, wikipedia)).toEqual([
      { name: DIRECTOR, won: true, year: 2020, people: ["Bong Joon-ho"], sources: ["wikipedia"] },
    ]);
  });

  it("rule 3: an acting award is decided person by person", () => {
    const supporting = "Academy Award for Best Supporting Actor";
    const wikidata = [
      told(supporting, true, { year: 1973, people: ["Joel Grey"] }),
      told(supporting, false, { year: 1973, people: ["Joel Grey", "Al Pacino", "James Caan"] }),
    ];
    expect(mergeAwards(wikidata, [])).toEqual([
      { name: supporting, won: true, year: 1973, people: ["Joel Grey"], sources: ["wikidata"] },
      { name: supporting, won: false, year: 1973, people: ["Al Pacino", "James Caan"], sources: ["wikidata"] },
    ]);
  });

  it("rule 3: the winner is not also a nominee when the other source spells the name another way", () => {
    const actor = "Best Actor, Cannes Film Festival";
    const merged = mergeAwards(
      [told(actor, false, { year: 2000, people: ["Tony Leung Chiu-wai"] })],
      [told(actor, true, { year: 2000, people: ["Tony Leung"] })],
    );
    expect(merged).toEqual([{ name: actor, won: true, year: 2000, people: ["Tony Leung"], sources: ["wikipedia"] }]);
  });

  it("rule 4: a person's award with nobody named is not shown", () => {
    expect(mergeAwards([told(DIRECTOR, false, { year: 2020 })], [told(DIRECTOR, false, { year: 2020 })])).toEqual([]);
  });

  it("rule 4: uses Wikipedia's names when both name people, and never mixes the two lists", () => {
    const wikidata = [told(DIRECTOR, true, { year: 2023, people: ["Dan Kwan", "Daniel Scheinert", "Daniels"] })];
    const wikipedia = [told(DIRECTOR, true, { year: 2023, people: ["Daniel Kwan", "Daniel Scheinert"] })];
    expect(mergeAwards(wikidata, wikipedia)).toEqual([
      { name: DIRECTOR, won: true, year: 2023, people: ["Daniel Kwan", "Daniel Scheinert"], sources: ["wikipedia", "wikidata"] },
    ]);
  });

  it("rule 4: uses Wikidata's names when Wikipedia names nobody, and credits only Wikidata", () => {
    const wikidata = [told(DIRECTOR, false, { year: 1997, people: ["Joel Coen"] })];
    const wikipedia = [told(DIRECTOR, false, { year: 1997 })];
    expect(mergeAwards(wikidata, wikipedia)).toEqual([
      { name: DIRECTOR, won: false, year: 1997, people: ["Joel Coen"], sources: ["wikidata"] },
    ]);
  });

  it("rule 4: a film's own award shows without names, whoever a source lists for it", () => {
    expect(mergeAwards([told(PICTURE, false, { year: 2018, people: ["Scott Rudin"] })], [])[0].people).toEqual([]);
  });

  it("rule 5: each award keeps the sources that told of it with that result", () => {
    const merged = mergeAwards(
      [told(PALME, true, { year: 2019 }), told(PICTURE, false, { year: 2020 })],
      [told(PICTURE, true, { year: 2020 }), told("Golden Lion", false, { year: 2019 })],
    );
    expect(Object.fromEntries(merged.map((award) => [award.name, award.sources]))).toEqual({
      [PALME]: ["wikidata"],
      [PICTURE]: ["wikipedia"],
      "Golden Lion": ["wikipedia"],
    });
  });

  it("puts wins first, then earlier years, then the bigger award, and an award with no year last", () => {
    const merged = mergeAwards(
      [
        told(DIRECTOR, false, { year: 2020, people: ["Bong Joon-ho"] }),
        told("BAFTA Award for Best Film", true, { roughYear: 2020 }),
        told(PICTURE, true, { year: 2020 }),
        told("Academy Award for Best International Feature Film", true, { year: 2020 }),
        told(PALME, true, { year: 2019 }),
      ],
      [],
    );
    expect(merged.map((award) => award.name)).toEqual([
      PALME,
      PICTURE,
      "Academy Award for Best International Feature Film",
      "BAFTA Award for Best Film",
      DIRECTOR,
    ]);
  });

  it("gives nothing when neither source has anything", () => {
    expect(mergeAwards([], [])).toEqual([]);
  });
});
