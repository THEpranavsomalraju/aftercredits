import { describe, expect, it } from "vitest";
import { PERSONAL_LIKED_MIN_RATING } from "@/lib/config";
import { countryHeading, countryReason, forTodayHeading, loggedByLine, olderReason, oneLeftHeading, oneLeftReason, ratedReason, seedsNamed, starsInWords, wantReason, yearsHeading, yearsReason } from "./reasons";

// Every line a layer of the home page (#345) can say, written out, so a change to the wording is seen here.

describe("starsInWords", () => {
  it("says whole stars, half stars, one star and half a star", () => {
    expect(starsInWords(5)).toBe("five stars");
    expect(starsInWords(4.5)).toBe("four and a half stars");
    expect(starsInWords(2)).toBe("two stars");
    expect(starsInWords(1.5)).toBe("one and a half stars");
    expect(starsInWords(1)).toBe("one star");
    expect(starsInWords(0.5)).toBe("half a star");
  });
});

describe("ratedReason", () => {
  it("names the one film a layer is drawn from", () => {
    expect(ratedReason([{ title: "Parasite", rating: 5 }])).toBe("You gave Parasite five stars.");
  });

  it("names two films, each with its rating", () => {
    expect(ratedReason([{ title: "Parasite", rating: 5 }, { title: "Memories of Murder", rating: 4.5 }])).toBe("You gave Parasite five stars and Memories of Murder four and a half.");
    expect(ratedReason([{ title: "Parasite", rating: 4.5 }, { title: "Mother", rating: 4 }])).toBe("You gave Parasite four and a half stars and Mother four.");
  });

  it("says a shared rating once", () => {
    expect(ratedReason([{ title: "Mother", rating: 4 }, { title: "Parasite", rating: 4 }])).toBe("You gave Mother and Parasite four stars each.");
    expect(ratedReason([{ title: "Mother", rating: 4.5 }, { title: "Parasite", rating: 4.5 }])).toBe("You gave Mother and Parasite four and a half stars each.");
  });

  it("names the highest rated and counts the rest, with the least they were given from lib/config.ts", () => {
    const three = [{ title: "Parasite", rating: 5 }, { title: "Mother", rating: 4.5 }, { title: "Okja", rating: 4 }];
    expect(PERSONAL_LIKED_MIN_RATING).toBe(4);
    expect(ratedReason(three)).toBe("You gave Parasite five stars, and two more four or above.");
    expect(ratedReason([...three, { title: "The Host", rating: 4 }])).toBe("You gave Parasite five stars, and three more four or above.");
  });
});

describe("ratedReason, once a layer above has named one of the films", () => {
  const parasite = { title: "Parasite", rating: 5 };
  const mother = { title: "Mother", rating: 4.5 };
  const okja = { title: "Okja", rating: 4 };

  it("names the first film that is free, and counts the rest", () => {
    expect(ratedReason([parasite, mother], [mother])).toBe("You gave Mother four and a half stars, and one more four or above.");
    expect(ratedReason([parasite, mother, okja], [mother, okja])).toBe("You gave Mother four and a half stars, and two more four or above.");
    expect(ratedReason([parasite, mother, okja], [okja])).toBe("You gave Okja four stars, and two more four or above.");
  });

  it("says which films a line names, so the layers under it can leave them alone", () => {
    expect(seedsNamed([parasite])).toEqual([parasite]);
    expect(seedsNamed([parasite, mother])).toEqual([parasite, mother]);
    expect(seedsNamed([parasite, mother, okja])).toEqual([parasite]);
    expect(seedsNamed([parasite, mother], [mother])).toEqual([mother]);
    expect(seedsNamed([parasite, mother, okja], [mother, okja])).toEqual([mother]);
  });
});

describe("a country", () => {
  it("heads the row with the country, and “the” where the name takes it", () => {
    expect(countryHeading("South Korea")).toBe("From South Korea");
    expect(countryHeading("United Kingdom")).toBe("From the United Kingdom");
    expect(countryHeading("Soviet Union")).toBe("From the Soviet Union");
  });

  it("counts the films from it out of all of them, in the words the years use", () => {
    expect(countryReason({ name: "South Korea", films: 4, of: 12 })).toBe("Four of your twelve films are from South Korea.");
    expect(countryReason({ name: "United Kingdom", films: 3, of: 10 })).toBe("Three of your ten films are from the United Kingdom.");
    expect(countryReason({ name: "Japan", films: 40, of: 180 })).toBe("40 of your 180 films are from Japan.");
    expect(countryReason({ name: "Japan", films: 10, of: 10 })).toBe("All ten of your films are from Japan.");
  });
});

describe("the years", () => {
  it("heads a run of years, and a single year", () => {
    expect(yearsHeading({ from: 2000, to: 2003 })).toBe("2000 to 2003");
    expect(yearsHeading({ from: 2001, to: 2001 })).toBe("2001");
  });

  it("counts the films from those years out of all of them", () => {
    expect(yearsReason({ from: 2000, to: 2003, films: 5, of: 12 })).toBe("Five of your twelve films are from these four years.");
    expect(yearsReason({ from: 2000, to: 2001, films: 2, of: 10 })).toBe("Two of your ten films are from these two years.");
    expect(yearsReason({ from: 2001, to: 2001, films: 3, of: 10 })).toBe("Three of your ten films are from 2001.");
  });

  it("writes figures from thirteen up", () => {
    expect(yearsReason({ from: 1994, to: 1997, films: 312, of: 4012 })).toBe("312 of your 4,012 films are from these four years.");
    expect(yearsReason({ from: 1994, to: 1996, films: 12, of: 13 })).toBe("Twelve of your 13 films are from these three years.");
  });

  it("says so when every film is from them", () => {
    expect(yearsReason({ from: 2019, to: 2020, films: 10, of: 10 })).toBe("All ten of your films are from these two years.");
    expect(yearsReason({ from: 2019, to: 2019, films: 11, of: 11 })).toBe("All eleven of your films are from 2019.");
  });
});

describe("one left", () => {
  it("names the director in the heading", () => {
    expect(oneLeftHeading("Celine Song")).toBe("One left, Celine Song");
  });

  it("counts the features logged, and names the film when there is one", () => {
    expect(oneLeftReason({ logged: 4, features: 5 })).toBe("You’ve logged four of the five features.");
    expect(oneLeftReason({ logged: 2, features: 3 })).toBe("You’ve logged two of the three features.");
    expect(oneLeftReason({ logged: 1, features: 2, alone: { title: "Past Lives", rating: 5 } })).toBe("You gave Past Lives five stars, and this is the only other feature.");
  });
});

describe("the short lines", () => {
  it("says the oldest year of the log", () => {
    expect(olderReason(1994)).toBe("Nothing you’ve logged is from before 1994.");
  });

  it("counts Want to watch, one film or many", () => {
    expect(wantReason(1)).toBe("1 film");
    expect(wantReason(4)).toBe("4 films");
    expect(wantReason(1204)).toBe("1,204 films");
  });

  it("heads the carousel with as many films as it holds", () => {
    expect(forTodayHeading(7)).toBe("Seven for today");
    expect(forTodayHeading(5)).toBe("Five for today");
  });

  it("counts people under a film that many watched", () => {
    expect(loggedByLine(3)).toBe("Logged by 3 people");
    expect(loggedByLine(1)).toBe("Logged by 1 person");
    expect(loggedByLine(1240)).toBe("Logged by 1,240 people");
  });
});
