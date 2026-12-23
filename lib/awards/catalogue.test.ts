import { describe, expect, it } from "vitest";
import { AWARD_NAMES } from "@/lib/wikidata/recognition";
import {
  MORE_AWARD_NAMES,
  PERSON_AWARDS,
  WRITTEN_AS,
  awardNameOfId,
  awardWritten,
  ceremonyYear,
  isActingAward,
  isCeremonyAward,
  isPersonAward,
  placeOfAward,
  plainWords,
} from "./catalogue";

const everyName = new Set([...AWARD_NAMES, ...MORE_AWARD_NAMES].map(([, name]) => name));

describe("the tables of awards", () => {
  it("gives no Wikidata page two names", () => {
    const ids = [...AWARD_NAMES, ...MORE_AWARD_NAMES].map(([id]) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id, id).toMatch(/^Q\d+$/);
  });

  it("only calls an award a person's when it is an award we show", () => {
    for (const name of PERSON_AWARDS) expect(everyName.has(name), name).toBe(true);
  });

  it("only reads Wikipedia's wording for an award we show", () => {
    for (const [name] of WRITTEN_AS) expect(everyName.has(name), name).toBe(true);
  });

  it("never lets one wording mean two awards from the same giver", () => {
    const seen = new Set<string>();
    for (const [, giver, categories] of WRITTEN_AS) {
      for (const category of categories) {
        const key = `${giver}|${category}`;
        expect(seen.has(key), key).toBe(false);
        seen.add(key);
        // The wording is compared after plainWords(), so it must already be written that way.
        expect(plainWords(category), key).toBe(category);
      }
    }
  });
});

describe("awardNameOfId and placeOfAward", () => {
  it("names an award from either table", () => {
    expect(awardNameOfId(AWARD_NAMES[0][0])).toBe(AWARD_NAMES[0][1]);
    expect(awardNameOfId("Q727328")).toBe("Academy Honorary Award");
    expect(awardNameOfId("Q42")).toBeUndefined();
  });

  it("puts the first table's awards before the second's, and an unknown award last", () => {
    expect(placeOfAward(AWARD_NAMES[0][1])).toBe(0);
    expect(placeOfAward("Palme d'Or")).toBeLessThan(placeOfAward("Best Actress, Cannes Film Festival"));
    expect(placeOfAward("Not an award")).toBeGreaterThan(placeOfAward("Golden Globe for Best Screenplay"));
  });
});

describe("the kinds of award", () => {
  it("knows an acting award by its name", () => {
    expect(isActingAward("Academy Award for Best Supporting Actress")).toBe(true);
    expect(isActingAward("Volpi Cup for Best Actor")).toBe(true);
    expect(isActingAward("Academy Award for Best Director")).toBe(false);
  });

  it("knows the yearly ceremonies from the festivals", () => {
    for (const name of ["Academy Honorary Award", "BAFTA Award for Best Film", "César Award for Best Film", "Golden Globe for Best Director"]) {
      expect(isCeremonyAward(name), name).toBe(true);
    }
    for (const name of ["Palme d'Or", "Golden Lion", "Silver Bear for Best Director"]) {
      expect(isCeremonyAward(name), name).toBe(false);
    }
  });

  it("knows a person's award from a film's own", () => {
    expect(isPersonAward("Academy Award for Best Actress")).toBe(true);
    expect(isPersonAward("Academy Award for Best Picture")).toBe(false);
    expect(isPersonAward("Palme d'Or")).toBe(false);
  });
});

describe("plainWords", () => {
  it("makes two spellings of the same words equal", () => {
    expect(plainWords("Best Motion Picture – Musical or Comedy")).toBe("best motion picture musical or comedy");
    expect(plainWords("Best Motion Picture: Musical or Comedy")).toBe("best motion picture musical or comedy");
    expect(plainWords("César Awards")).toBe("cesar awards");
    expect(plainWords("  Palme d'Or ")).toBe("palme d or");
  });
});

describe("awardWritten", () => {
  it("reads the giver and the category however the table writes them", () => {
    expect(awardWritten("Academy Awards", "Best Picture")).toBe("Academy Award for Best Picture");
    expect(awardWritten("90th Academy Awards", "Best Actress in a Leading Role")).toBe("Academy Award for Best Actress");
    expect(awardWritten("75th Golden Globe Awards", "Best Motion Picture — Musical or Comedy")).toBe(
      "Golden Globe for Best Motion Picture, Musical or Comedy",
    );
    expect(awardWritten("2019 Cannes Film Festival", "Palme d'Or")).toBe("Palme d'Or");
    expect(awardWritten("Academy Awards 2018", "Best Director")).toBe("Academy Award for Best Director");
    expect(awardWritten("César Awards", "Best Film")).toBe("César Award for Best Film");
  });

  it("gives the same category to the right giver", () => {
    expect(awardWritten("Academy Awards", "Best Director")).toBe("Academy Award for Best Director");
    expect(awardWritten("British Academy Film Awards", "Best Director")).toBe("BAFTA Award for Best Direction");
    expect(awardWritten("Cannes Film Festival", "Best Director")).toBe("Best Director, Cannes Film Festival");
    expect(awardWritten("Venice Film Festival", "Best Actress")).toBe("Volpi Cup for Best Actress");
  });

  it("reads a category that repeats the giver", () => {
    expect(awardWritten("BAFTA Awards", "BAFTA Award for Best Film")).toBe("BAFTA Award for Best Film");
    expect(awardWritten("Academy Awards", "Academy Award for Best Picture")).toBe("Academy Award for Best Picture");
  });

  it("compares the whole category, never a part of it", () => {
    expect(awardWritten("Academy Awards", "Best Supporting Actor")).toBe("Academy Award for Best Supporting Actor");
    expect(awardWritten("Academy Awards", "Best Actor in a Comedy")).toBeUndefined();
    expect(awardWritten("Academy Awards", "Best Picture (runner-up)")).toBeUndefined();
  });

  it("gives nothing for a giver or a category it does not know", () => {
    expect(awardWritten("Chicago Film Critics Association", "Best Film")).toBeUndefined();
    expect(awardWritten("Critics' Choice Movie Awards", "Best Picture")).toBeUndefined();
    expect(awardWritten("Academy Awards", "Best Original Song")).toBeUndefined();
    expect(awardWritten("", "")).toBeUndefined();
  });

  it("gives nothing for wording that could be two awards", () => {
    // From 1964 to 1974 "Grand Prix" was the top prize at Cannes. Since then it is the second.
    expect(awardWritten("Cannes Film Festival", "Grand Prix")).toBeUndefined();
    expect(awardWritten("Academy Awards", "Best Screenplay")).toBeUndefined();
    expect(awardWritten("Golden Globe Awards", "Best Foreign Film")).toBeUndefined();
  });
});

describe("ceremonyYear", () => {
  it("gives the year of a numbered yearly ceremony", () => {
    expect(ceremonyYear("49th Academy Awards")).toBe(1977);
    expect(ceremonyYear("90th Academy Awards")).toBe(2018);
    expect(ceremonyYear("6th Academy Awards")).toBe(1934);
    expect(ceremonyYear("75th Golden Globe Awards")).toBe(2018);
    expect(ceremonyYear("1st Golden Globe Awards")).toBe(1944);
    expect(ceremonyYear("71st British Academy Film Awards")).toBe(2018);
    expect(ceremonyYear("3rd British Academy Film Awards")).toBe(1950);
    expect(ceremonyYear("43rd César Awards")).toBe(2018);
  });

  it("gives nothing for the early ceremonies that were not one a year", () => {
    expect(ceremonyYear("5th Academy Awards")).toBeUndefined();
    expect(ceremonyYear("2nd British Academy Film Awards")).toBeUndefined();
  });

  it("gives nothing for a festival, which may have skipped years, or a ceremony with no number", () => {
    expect(ceremonyYear("72nd Cannes Film Festival")).toBeUndefined();
    expect(ceremonyYear("Academy Awards")).toBeUndefined();
    expect(ceremonyYear("75th Anniversary Gala")).toBeUndefined();
  });
});
