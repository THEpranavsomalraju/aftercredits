import { describe, expect, it } from "vitest";
import {
  FEATURE_MAX_DIRECTORS,
  HOME_CAROUSEL_SIZE,
  HOME_MOST_WATCHED_MIN_PEOPLE,
  PERSONAL_ALONE_RATING,
  PERSONAL_BILLS_TRIED,
  PERSONAL_COUNTRY_DEFAULT,
  PERSONAL_COUNTRY_MIN_FILMS,
  PERSONAL_COUNTRY_MIN_SHARE,
  PERSONAL_PEOPLE_TRIED,
  PERSONAL_EVIDENCE_MIN_FILMS,
  PERSONAL_FEATURE_MIN_MINUTES,
  PERSONAL_LAYER_MIN_FILMS,
  PERSONAL_LIKED_MIN_RATING,
  PERSONAL_ROW_SIZE,
  PERSONAL_YEARS_LANGUAGES,
  PERSONAL_YEARS_MIN_SHARE,
  PERSONAL_YEARS_SPAN,
} from "@/lib/config";
import { shelfOfDay } from "@/lib/films/layers";
import type { PoolBill } from "@/lib/films/programme-pools";
import type { ListedFilm } from "@/lib/films/types";
import {
  animatedAtMost,
  counting,
  countryLeanedTo,
  countryOf,
  directorsLogged,
  earliestYear,
  filmsOfCountry,
  filmsOfYears,
  pooled,
  rowOfDay,
  halfSeen,
  halfSeenBills,
  hasEvidence,
  LAYER_ORDER,
  layOutLayers,
  mostWatched,
  nearlyAll,
  personName,
  ratedBy,
  reasonsUsed,
  isConcertFilm,
  oneLeftOf,
  peopleWithEvidence,
  turnedTo,
  inTurn,
  languagesOfYears,
  standsAlone,
  yearsWatchedMost,
  type LayerToFill,
  type PersonWithEvidence,
  type LoggedFilm,
} from "./personal";
import { seenKey } from "./seen-rows";

// Which layers a log can make, and what each holds on a day (#345). Every film and person here is made up.

const BONG = { id: 1, name: "Bong" };
const AKERMAN = { id: 2, name: "Akerman" };
const ZHAO = { id: 3, name: "Zhao" };

let made = 0;
/** One film of a log. Finished and rated five unless said otherwise. */
function logged(more: Partial<LoggedFilm> = {}): LoggedFilm {
  made++;
  const tmdbId = more.tmdbId === undefined ? 9000 + made : more.tmdbId;
  return { key: tmdbId === null ? `id:row-${made}` : `tmdb:${tmdbId}`, tmdbId, title: `Film ${made}`, year: 2000, rating: 5, finished: true, language: "", countries: [], animated: false, directors: [], shotBy: [], ...more };
}

function listed(tmdbId: number, year = 2000): ListedFilm {
  return { id: `tmdb-${tmdbId}`, tmdbId, title: `Film ${tmdbId}`, year, director: "", accent: "#000000" };
}

describe("hasEvidence", () => {
  it("takes two films, or one at five stars, and never one rated lower", () => {
    expect(PERSONAL_EVIDENCE_MIN_FILMS).toBe(2);
    expect(PERSONAL_ALONE_RATING).toBe(5);
    expect(hasEvidence([4, 4])).toBe(true);
    expect(hasEvidence([5])).toBe(true);
    expect(hasEvidence([4.5])).toBe(false);
    expect(hasEvidence([])).toBe(false);
  });
});

describe("peopleWithEvidence", () => {
  it("gives a director with one film at five stars, and with two the person liked", () => {
    const log = [
      logged({ title: "Alone", rating: 5, directors: [BONG] }),
      logged({ title: "First", rating: 4, directors: [AKERMAN] }),
      logged({ title: "Second", rating: 4.5, directors: [AKERMAN] }),
    ];
    // Each film comes with its one name in the log, by which the page knows a film a line has named.
    expect(peopleWithEvidence(log, "directors")).toEqual([
      { ...AKERMAN, seeds: [{ key: log[2].key, title: "Second", rating: 4.5 }, { key: log[1].key, title: "First", rating: 4 }] },
      { ...BONG, seeds: [{ key: log[0].key, title: "Alone", rating: 5 }] },
    ]);
  });

  it("is never seeded by one film rated under five, by low ratings, by a film not rated, or by one not finished", () => {
    expect(peopleWithEvidence([logged({ rating: 4.5, directors: [BONG] })], "directors")).toEqual([]);
    expect(peopleWithEvidence([logged({ rating: 1, directors: [BONG] })], "directors")).toEqual([]);
    // Two films, and neither is one the person liked.
    expect(peopleWithEvidence([logged({ rating: 3.5, directors: [BONG] }), logged({ rating: 2, directors: [BONG] })], "directors")).toEqual([]);
    // One liked and one not is one liked film, which is not enough unless it is a five.
    expect(peopleWithEvidence([logged({ rating: PERSONAL_LIKED_MIN_RATING, directors: [BONG] }), logged({ rating: 2, directors: [BONG] })], "directors")).toEqual([]);
    expect(peopleWithEvidence([logged({ rating: null, directors: [BONG] }), logged({ rating: null, directors: [BONG] })], "directors")).toEqual([]);
    expect(peopleWithEvidence([logged({ rating: 5, finished: false, directors: [BONG] })], "directors")).toEqual([]);
  });

  it("reads cinematographers from who shot a film, not from who directed it", () => {
    const log = [logged({ title: "Shot", rating: 5, directors: [BONG], shotBy: [ZHAO] })];
    expect(peopleWithEvidence(log, "shotBy")).toEqual([{ ...ZHAO, seeds: [{ key: log[0].key, title: "Shot", rating: 5 }] }]);
  });

  it("gives nobody a film with more directors than a feature has", () => {
    const many = Array.from({ length: FEATURE_MAX_DIRECTORS + 1 }, (_, at) => ({ id: 50 + at, name: `Director ${at}` }));
    expect(peopleWithEvidence([logged({ rating: 5, directors: many })], "directors")).toEqual([]);
    expect(peopleWithEvidence([logged({ rating: 5, directors: many.slice(0, FEATURE_MAX_DIRECTORS) })], "directors")).toHaveLength(FEATURE_MAX_DIRECTORS);
  });

  it("puts the most liked films first, then the higher ratings, then the name, then the id, whatever order the log is in", () => {
    const log = [
      logged({ rating: 5, directors: [ZHAO] }),
      logged({ rating: 4, directors: [AKERMAN] }),
      logged({ rating: 4, directors: [AKERMAN] }),
      logged({ rating: 5, directors: [BONG] }),
      logged({ rating: 4.5, directors: [BONG] }),
      logged({ rating: 5, directors: [{ id: 9, name: "Zhao" }] }),
      logged({ rating: 5, directors: [{ id: 8, name: "Álvarez" }] }),
    ];
    const order = (films: LoggedFilm[]) => peopleWithEvidence(films, "directors").map((person) => `${person.name} ${person.id}`);
    // Bong and Akerman have two each, and Bong's add up to more. The three with one five go by name, and the two Zhaos by id.
    expect(order(log)).toEqual(["Bong 1", "Akerman 2", "Álvarez 8", "Zhao 3", "Zhao 9"]);
    expect(order([...log].reverse())).toEqual(order(log));
  });

  it("orders a person's films by rating and then by title", () => {
    const log = [logged({ title: "B", rating: 4, directors: [BONG] }), logged({ title: "A", rating: 4, directors: [BONG] }), logged({ title: "C", rating: 5, directors: [BONG] })];
    expect(peopleWithEvidence(log, "directors")[0].seeds.map((seed) => seed.title)).toEqual(["C", "A", "B"]);
  });
});

describe("directorsLogged", () => {
  it("takes two films logged at any rating, or one at five stars", () => {
    const log = [
      logged({ rating: 2, directors: [BONG] }),
      logged({ rating: null, directors: [BONG] }),
      logged({ rating: 5, directors: [AKERMAN] }),
      logged({ rating: 4.5, directors: [ZHAO] }),
    ];
    expect(directorsLogged(log)).toEqual([BONG, AKERMAN]);
  });
});

describe("oneLeftOf", () => {
  const features = [1, 2, 3, 4, 5].map((tmdbId) => ({ tmdbId }));

  it("finds the one feature not logged, and counts the rest", () => {
    const log = [1, 2, 3, 5].map((tmdbId) => logged({ tmdbId, rating: 3 }));
    expect(oneLeftOf(features, log)).toEqual({ film: { tmdbId: 4 }, logged: 4, features: 5 });
  });

  it("is nothing with two left, with none left, and with none logged", () => {
    expect(oneLeftOf(features, [1, 2, 3].map((tmdbId) => logged({ tmdbId })))).toBeNull();
    expect(oneLeftOf(features, features.map(({ tmdbId }) => logged({ tmdbId })))).toBeNull();
    expect(oneLeftOf([{ tmdbId: 1 }], [])).toBeNull();
  });

  it("takes one logged feature only at five stars, and names it", () => {
    const two = [{ tmdbId: 1 }, { tmdbId: 2 }];
    expect(oneLeftOf(two, [logged({ tmdbId: 1, title: "Past Lives", rating: 5 })])).toEqual({ film: { tmdbId: 2 }, logged: 1, features: 2, alone: { key: "tmdb:1", title: "Past Lives", rating: 5 } });
    expect(oneLeftOf(two, [logged({ tmdbId: 1, rating: 4.5 })])).toBeNull();
    expect(oneLeftOf(two, [logged({ tmdbId: 1, rating: null })])).toBeNull();
    expect(oneLeftOf(two, [logged({ tmdbId: 1, rating: 5, finished: false })])).toBeNull();
  });

  it("counts a film the person did not finish as logged, so it is never the one put forward", () => {
    const log = [logged({ tmdbId: 1 }), logged({ tmdbId: 2 }), logged({ tmdbId: 3, finished: false, rating: null })];
    expect(oneLeftOf([1, 2, 3, 4].map((tmdbId) => ({ tmdbId })), log)?.film).toEqual({ tmdbId: 4 });
  });
});

describe("halfSeenBills", () => {
  const bill = (first: number, second: number): PoolBill => ({ films: [{ id: first, title: `Film ${first}`, year: 1960 }, { id: second, title: `Film ${second}`, year: 1970 }], line: "A link." });
  const bills = [bill(1, 2), bill(3, 4), bill(5, 6), bill(7, 8)];

  it("gives the bills with exactly one film logged, in the order they are written, and says which half", () => {
    const log = [logged({ tmdbId: 4, rating: 4 }), logged({ tmdbId: 1, rating: 5 }), logged({ tmdbId: 5 }), logged({ tmdbId: 6 })];
    expect(halfSeenBills(log, bills)).toEqual([
      { bill: bills[0], seen: 0, key: "tmdb:1", rating: 5 },
      { bill: bills[1], seen: 1, key: "tmdb:4", rating: 4 },
    ]);
  });

  it("leaves out a bill whose seen half was rated low, was not rated, or was not finished", () => {
    expect(halfSeenBills([logged({ tmdbId: 1, rating: 3.5 })], bills)).toEqual([]);
    expect(halfSeenBills([logged({ tmdbId: 1, rating: null })], bills)).toEqual([]);
    expect(halfSeenBills([logged({ tmdbId: 1, rating: 5, finished: false })], bills)).toEqual([]);
    expect(halfSeenBills([], bills)).toEqual([]);
  });
});

describe("yearsWatchedMost", () => {
  const ofYears = (...years: number[]) => years.map((year) => logged({ year }));

  it("finds the run of years with the most films, cut to its first and last year with a film", () => {
    expect(PERSONAL_YEARS_SPAN).toBe(4);
    const log = ofYears(1960, 1975, 2000, 2001, 2001, 2002, 2003, 2010, 2019, 2020, 2021, 2024);
    expect(yearsWatchedMost(log)).toEqual({ from: 2000, to: 2003, films: 5, of: 12 });
    expect(yearsWatchedMost(ofYears(1990, 2001, 2002, 2002, 2015))).toEqual({ from: 2001, to: 2002, films: 3, of: 5 });
    expect(yearsWatchedMost(ofYears(1990, 2002, 2002, 2015))).toEqual({ from: 2002, to: 2002, films: 2, of: 4 });
  });

  it("takes the shorter of two runs with as many films, and the later of two as short", () => {
    // 1990 to 1993 and 2000 to 2001 hold two each: the shorter.
    expect(yearsWatchedMost(ofYears(1990, 1993, 2000, 2001))).toMatchObject({ from: 2000, to: 2001 });
    // 1990 to 1991 and 2000 to 2001 hold two each and are as short: the later.
    expect(yearsWatchedMost(ofYears(1990, 1991, 2000, 2001))).toMatchObject({ from: 2000, to: 2001 });
    expect(yearsWatchedMost(ofYears(2000, 2001, 1990, 1991))).toMatchObject({ from: 2000, to: 2001 });
  });

  it("is nothing for a log with no two films near each other", () => {
    expect(yearsWatchedMost(ofYears(1950, 1970, 1990, 2010))).toBeNull();
    expect(yearsWatchedMost([])).toBeNull();
  });

  it("counts a film once finished and with a year, and nothing else", () => {
    const log = [...ofYears(2000, 2001), logged({ year: 2001, finished: false }), logged({ year: null })];
    expect(yearsWatchedMost(log)).toEqual({ from: 2000, to: 2001, films: 2, of: 2 });
  });
});

describe("yearsWatchedMost, the share", () => {
  const spread = (near: number, far: number) => [...Array.from({ length: near }, (_, at) => logged({ year: 2000 + (at % 2) })), ...Array.from({ length: far }, (_, at) => logged({ year: 1900 + at * 5 }))];

  it("is nothing when the run holds under a third of the person’s films, and something at exactly a third", () => {
    expect(PERSONAL_YEARS_MIN_SHARE).toBeCloseTo(1 / 3);
    // Two of ten: chance.
    expect(yearsWatchedMost(spread(2, 8))).toBeNull();
    // Three of ten is under a third, four of twelve is a third, and so are three of nine and five of fifteen.
    expect(yearsWatchedMost(spread(3, 7))).toBeNull();
    expect(yearsWatchedMost(spread(4, 8))).toMatchObject({ films: 4, of: 12 });
    expect(yearsWatchedMost(spread(3, 6))).toMatchObject({ films: 3, of: 9 });
    expect(yearsWatchedMost(spread(5, 10))).toMatchObject({ films: 5, of: 15 });
    expect(yearsWatchedMost(spread(4, 9))).toBeNull();
  });

  it("still needs the least number of films, however large the share", () => {
    expect(PERSONAL_EVIDENCE_MIN_FILMS).toBe(2);
    expect(yearsWatchedMost([logged({ year: 2001 })])).toBeNull();
  });
});

describe("languagesOfYears", () => {
  const years = { from: 2000, to: 2003 };

  it("orders by films, then by the best rating, then by name, and leaves out other years and unknown languages", () => {
    const log = [
      logged({ year: 2000, language: "Korean", rating: 4 }),
      logged({ year: 2003, language: "Korean", rating: 3 }),
      logged({ year: 2001, language: "French", rating: 4.5 }),
      logged({ year: 2001, language: "Japanese", rating: 5 }),
      logged({ year: 2002, language: "Arabic", rating: 4.5 }),
      logged({ year: 2002, language: "", rating: 5 }),
      logged({ year: 1999, language: "Swedish", rating: 5 }),
      logged({ year: 2002, language: "Danish", rating: 5, finished: false }),
    ];
    expect(languagesOfYears(log, years)).toEqual(["Korean", "Japanese", "Arabic", "French"]);
  });

  it("gives no more than lib/config.ts allows, and none for a log with no known language", () => {
    const many = ["Korean", "French", "Japanese", "Arabic", "Italian", "Hindi"].map((language) => logged({ year: 2001, language }));
    expect(languagesOfYears(many, years)).toHaveLength(PERSONAL_YEARS_LANGUAGES);
    expect(languagesOfYears([logged({ year: 2001 })], years)).toEqual([]);
  });
});

describe("countryOf", () => {
  it("counts a film for the first country listed, so a film made by several supports one", () => {
    expect(countryOf(["South Korea"])).toBe("South Korea");
    expect(countryOf(["Italy", "France"])).toBe("Italy");
    expect(countryOf([])).toBeNull();
  });

  it("counts a film the default country had any hand in for the default, wherever it is listed", () => {
    expect(PERSONAL_COUNTRY_DEFAULT).toContain("United States");
    // TMDB lists these two as it does "Mulholland Drive" and "Inception": the other country first.
    expect(countryOf(["France", "United States"])).toBeNull();
    expect(countryOf(["United Kingdom", "United States of America"])).toBeNull();
    expect(countryOf(["United States"])).toBeNull();
  });
});

describe("countryLeanedTo", () => {
  const from = (count: number, countries: string[], more: Partial<LoggedFilm> = {}) => Array.from({ length: count }, () => logged({ countries, rating: 3, ...more }));

  it("is the country with the most films that is not the default, with how many of all the person’s films", () => {
    const log = [...from(6, ["United States"]), ...from(4, ["South Korea"]), ...from(2, ["France"])];
    expect(countryLeanedTo(log)).toEqual({ name: "South Korea", films: 4, of: 12 });
  });

  it("never gives the default, however much of the log it is, and never counts a film it had a hand in for another", () => {
    expect(countryLeanedTo(from(10, ["United States"]))).toBeNull();
    // Three films from France and three France made with the default: three of ten, not six.
    expect(countryLeanedTo([...from(3, ["France"]), ...from(3, ["France", "United States"]), ...from(4, ["United States of America"])])).toEqual({ name: "France", films: 3, of: 10 });
  });

  it("needs the least number of films, and the least share of the log", () => {
    expect(PERSONAL_COUNTRY_MIN_FILMS).toBe(3);
    expect(PERSONAL_COUNTRY_MIN_SHARE).toBe(1 / 5);
    expect(countryLeanedTo([...from(2, ["Japan"]), ...from(2, ["United States"])])).toBeNull();
    // Three of fifteen is exactly a fifth, and three of sixteen is under it.
    expect(countryLeanedTo([...from(3, ["Japan"]), ...from(12, ["United States"])])).toEqual({ name: "Japan", films: 3, of: 15 });
    expect(countryLeanedTo([...from(3, ["Japan"]), ...from(13, ["United States"])])).toBeNull();
  });

  it("may be every film of the log", () => {
    expect(countryLeanedTo(from(10, ["Japan"]))).toEqual({ name: "Japan", films: 10, of: 10 });
  });

  it("counts a co-production once, for the first country listed", () => {
    const log = [...from(3, ["Italy", "France"]), ...from(2, ["France"]), ...from(5, ["United States"])];
    expect(countryLeanedTo(log)).toEqual({ name: "Italy", films: 3, of: 10 });
  });

  it("of two countries with as many films takes the one with the higher best rating, and then A to Z, whatever order the log is in", () => {
    const log = [...from(3, ["Sweden"]), ...from(3, ["Iran"], { rating: 4 }), ...from(3, ["Brazil"])];
    expect(countryLeanedTo(log)?.name).toBe("Iran");
    expect(countryLeanedTo([...log].reverse())?.name).toBe("Iran");
    expect(countryLeanedTo([...from(3, ["Sweden"]), ...from(3, ["Brazil"])])?.name).toBe("Brazil");
  });

  it("counts a film once finished and with a year, as the years do, and a film with no country for none", () => {
    const log = [...from(3, ["Japan"]), ...from(2, ["Japan"], { finished: false }), ...from(2, ["Japan"], { year: null }), ...from(4, [])];
    expect(countryLeanedTo(log)).toEqual({ name: "Japan", films: 3, of: 7 });
  });
});

describe("animatedAtMost", () => {
  const own = (animated: number, of: number) => Array.from({ length: of }, (_, at) => ({ animated: at < animated }));

  it("is the share of the person’s own films that are animated, of a row, rounded up", () => {
    expect(PERSONAL_ROW_SIZE).toBe(7);
    // One of three is a third of seven, which is two and a third: three.
    expect(animatedAtMost(own(1, 3))).toBe(3);
    expect(animatedAtMost(own(1, 12))).toBe(1);
    expect(animatedAtMost(own(2, 7))).toBe(2);
    expect(animatedAtMost(own(1, 2))).toBe(4);
    expect(animatedAtMost(own(3, 3))).toBe(PERSONAL_ROW_SIZE);
  });

  it("is none when none of theirs is animated, and when they have no films there", () => {
    expect(animatedAtMost(own(0, 3))).toBe(0);
    expect(animatedAtMost(own(0, 40))).toBe(0);
    expect(animatedAtMost([])).toBe(0);
  });

  it("counts the films the page counts, from the country or the years", () => {
    const log = [
      logged({ year: 1961, countries: ["Japan"] }),
      logged({ year: 2001, countries: ["Japan"], animated: true }),
      logged({ year: 2001, countries: ["Japan", "United States"], animated: true }),
      logged({ year: 2002, countries: ["France"] }),
      logged({ year: 2001, countries: ["Japan"], animated: true, finished: false }),
    ];
    expect(filmsOfCountry(log, "Japan")).toHaveLength(2);
    expect(animatedAtMost(filmsOfCountry(log, "Japan"))).toBe(4);
    expect(filmsOfYears(log, { from: 2001, to: 2002 })).toHaveLength(3);
    expect(animatedAtMost(filmsOfYears(log, { from: 2001, to: 2002 }))).toBe(5);
  });
});

describe("rowOfDay", () => {
  // Twenty films, best first. The even ones are animated, as the top of TMDB's list of a country can be.
  const films = Array.from({ length: 20 }, (_, at) => at + 1);
  const key = (film: number) => String(film);
  const held = (atMost: number) => ({ films: new Set(films.filter((film) => film % 2 === 0).map(key)), atMost });
  const animatedIn = (row: number[]) => row.filter((film) => film % 2 === 0).length;

  it("turns a row over as the day does when nothing is held, and shows a short list whole", () => {
    for (const day of [0, 1, 2, 3, 20_811]) expect(rowOfDay(films, day, 7)).toEqual(shelfOfDay(films, day, 7));
    expect(rowOfDay([1, 2, 3], 5, 7)).toEqual([1, 2, 3]);
    expect(rowOfDay([], 5, 7)).toEqual([]);
  });

  it("holds no animated film when the person has none, and fills the row from the others", () => {
    for (const day of [0, 1, 2]) {
      const row = rowOfDay(films, day, 7, held(0), key);
      expect(row).toHaveLength(7);
      expect(animatedIn(row)).toBe(0);
    }
    expect(rowOfDay(films, 0, 7, held(0), key)).toEqual([1, 3, 5, 7, 9, 11, 13]);
  });

  it("holds animated films up to the number allowed, in the order the list gives them, and no film twice", () => {
    expect(rowOfDay(films, 0, 7, held(3), key)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rowOfDay(films, 0, 7, held(1), key)).toEqual([1, 2, 3, 5, 7, 9, 11]);
    for (let day = 0; day < 30; day++) {
      for (const atMost of [0, 1, 2, 3, 7]) {
        const row = rowOfDay(films, day, 7, held(atMost), key);
        expect(animatedIn(row)).toBeLessThanOrEqual(atMost);
        expect(new Set(row).size).toBe(row.length);
        expect(row).toHaveLength(7);
      }
    }
  });

  it("is short, and never filled with animated films, when there are too few of the others", () => {
    const mostly = { films: new Set(["1", "2", "3", "4", "5", "6", "7", "8"]), atMost: 1 };
    expect(rowOfDay([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0, 7, mostly, key)).toEqual([1, 9, 10]);
    expect(rowOfDay([1, 2, 3, 4, 5, 6, 7, 8], 0, 7, { ...mostly, atMost: 0 }, key)).toEqual([]);
  });

  it("is the same row on one day and a different one the next", () => {
    expect(rowOfDay(films, 4, 7, held(2), key)).toEqual(rowOfDay(films, 4, 7, held(2), key));
    expect(rowOfDay(films, 5, 7, held(2), key)).not.toEqual(rowOfDay(films, 4, 7, held(2), key));
  });
});

describe("pooled", () => {
  const list = [true, true, true, true, false, true, false, false, true, false].map((animated, at) => ({ id: at + 1, animated }));

  it("keeps the films that are not animated, and animated ones only up to what the rows of the pool may hold", () => {
    expect(pooled(list, 21, 0).map((film) => film.id)).toEqual([5, 7, 8, 10]);
    // One to a row, and a pool of two rows: the two best animated films, in their places.
    expect(pooled(list, 2 * PERSONAL_ROW_SIZE, 1).map((film) => film.id)).toEqual([1, 2, 5, 7, 8, 10]);
    expect(pooled(list, 21, PERSONAL_ROW_SIZE)).toEqual(list);
  });

  it("holds no more than its size", () => {
    expect(pooled(list, 3, 0).map((film) => film.id)).toEqual([5, 7, 8]);
  });
});

describe("isConcertFilm", () => {
  it("is a film TMDB files under both music and documentary, and no other", () => {
    expect(isConcertFilm(["Music", "Documentary"])).toBe(true);
    expect(isConcertFilm(["Documentary"])).toBe(false);
    expect(isConcertFilm(["Drama", "Music"])).toBe(false);
    expect(isConcertFilm([])).toBe(false);
  });
});

describe("inTurn", () => {
  const films = (...ids: number[]) => ids.map((tmdbId) => ({ tmdbId }));

  it("takes one from each list in turn, a film once, up to the size", () => {
    expect(inTurn([films(1, 2, 3), films(11, 2, 12), films(21)], 10).map((film) => film.tmdbId)).toEqual([1, 11, 21, 2, 3, 12]);
    expect(inTurn([films(1, 2, 3), films(11, 12, 13)], 3).map((film) => film.tmdbId)).toEqual([1, 11, 2]);
    expect(inTurn([], 3)).toEqual([]);
  });
});

describe("standsAlone", () => {
  const film = (more: Partial<Parameters<typeof standsAlone>[0]> = {}) => ({ adult: false, runtime: 100, directors: [BONG], ...more });

  it("takes a film of an hour or more by one or two directors, and nothing shorter or by more", () => {
    expect(PERSONAL_FEATURE_MIN_MINUTES).toBe(60);
    expect(FEATURE_MAX_DIRECTORS).toBe(2);
    expect(standsAlone(film(), BONG.id)).toBe(true);
    expect(standsAlone(film({ runtime: 60 }), BONG.id)).toBe(true);
    expect(standsAlone(film({ runtime: 59 }), BONG.id)).toBe(false);
    // A running time TMDB does not know is 0: it cannot be told from a short, so it is left out.
    expect(standsAlone(film({ runtime: 0 }), BONG.id)).toBe(false);
    expect(standsAlone(film({ directors: [BONG, AKERMAN] }), BONG.id)).toBe(true);
    expect(standsAlone(film({ directors: [BONG, AKERMAN, ZHAO] }), BONG.id)).toBe(false);
    expect(standsAlone(film({ adult: true }), BONG.id)).toBe(false);
  });

  it("for a director wants them among the directors, and for a cinematographer only counts the directors", () => {
    expect(standsAlone(film({ directors: [AKERMAN] }), BONG.id)).toBe(false);
    expect(standsAlone(film({ directors: [AKERMAN] }), null)).toBe(true);
    expect(standsAlone(film({ directors: [BONG, AKERMAN, ZHAO] }), null)).toBe(false);
  });
});

describe("earliestYear", () => {
  it("is the oldest film logged, finished or not", () => {
    expect(earliestYear([logged({ year: 1994 }), logged({ year: 1961, finished: false }), logged({ year: null })])).toBe(1961);
    expect(earliestYear([logged({ year: null })])).toBeNull();
  });
});

describe("turnedTo", () => {
  it("starts a day later along each day, and goes round", () => {
    expect(turnedTo(["a", "b", "c"], 0)).toEqual(["a", "b", "c"]);
    expect(turnedTo(["a", "b", "c"], 1)).toEqual(["b", "c", "a"]);
    expect(turnedTo(["a", "b", "c"], 20_811)).toEqual(turnedTo(["a", "b", "c"], 20_811 % 3));
    expect(turnedTo([], 4)).toEqual([]);
  });
});

describe("layOutLayers", () => {
  const row = (kind: LayerToFill["kind"], ids: number[], more: Partial<LayerToFill> = {}): LayerToFill => ({ kind, films: ids.map((id) => listed(id, 2030 - id)), reason: counting(""), ...more });
  const idsOf = (layer: Pick<LayerToFill, "films">) => layer.films.map((film) => film.tmdbId);
  const none = new Set<string>();

  it("keeps the page's order whatever order the layers come in", () => {
    const layers = [row("older", [1, 2, 3]), row("years", [4, 5, 6]), row("one-left", [7]), row("bill", [8]), row("shot-by", [9, 10, 11]), row("director", [12, 13, 14]), row("want", [15, 16, 17]), row("country", [18, 19, 20])];
    expect(layOutLayers(layers, none, [], 0).map((layer) => layer.kind)).toEqual([...LAYER_ORDER]);
  });

  it("never shows a film the person has logged, and shows a film once", () => {
    const layers = [row("want", [1, 2, 3, 4]), row("director", [3, 4, 5, 6, 7]), row("years", [7, 8, 9, 10, 11])];
    const laidOut = layOutLayers(layers, new Set([seenKey(listed(2)), seenKey(listed(8))]), [], 0);
    expect(laidOut.map(idsOf)).toEqual([[1, 3, 4], [5, 6, 7], [9, 10, 11]]);
    const all = laidOut.flatMap(idsOf);
    expect(new Set(all).size).toBe(all.length);
  });

  it("leaves a film the page already shows above the layers out of every layer", () => {
    const [want] = layOutLayers([row("want", [1, 2, 3, 4])], none, [seenKey(listed(1))], 0);
    expect(idsOf(want)).toEqual([2, 3, 4]);
  });

  it("leaves out a row with too few films left, and adds nothing to fill it", () => {
    expect(PERSONAL_LAYER_MIN_FILMS).toBe(3);
    expect(layOutLayers([row("want", [1, 2])], none, [], 0)).toEqual([]);
    expect(layOutLayers([row("want", [1, 2, 3])], new Set([seenKey(listed(3))]), [], 0)).toEqual([]);
    // A page of two layers is a page: nothing else is needed for it to stand.
    expect(layOutLayers([row("want", [1, 2, 3]), row("older", [4, 5, 6]), row("years", [1, 2])], none, [], 0).map((layer) => layer.kind)).toEqual(["want", "older"]);
  });

  it("shows the first of a kind that can be shown, and not the rest", () => {
    const layers = [row("director", [1, 2]), row("director", [3, 4, 5]), row("director", [6, 7, 8])];
    expect(layOutLayers(layers, none, [], 0).map(idsOf)).toEqual([[3, 4, 5]]);
  });

  it("shows a double bill or the one film left whole or not at all", () => {
    expect(layOutLayers([row("bill", [1]), row("one-left", [2])], none, [], 0).map((layer) => layer.kind)).toEqual(["bill", "one-left"]);
    expect(layOutLayers([row("bill", [1])], new Set([seenKey(listed(1))]), [], 0)).toEqual([]);
    expect(layOutLayers([row("want", [1, 2, 3]), row("one-left", [2])], none, [], 0).map((layer) => layer.kind)).toEqual(["want"]);
  });

  it("turns a long row over with the day, the same on one day and different on the next", () => {
    const long = row("years", Array.from({ length: PERSONAL_ROW_SIZE * 2 + 3 }, (_, at) => at + 1));
    const today = idsOf(layOutLayers([long], none, [], 100)[0]);
    expect(today).toHaveLength(PERSONAL_ROW_SIZE);
    expect(idsOf(layOutLayers([long], none, [], 100)[0])).toEqual(today);
    expect(idsOf(layOutLayers([long], none, [], 101)[0])).not.toEqual(today);
    // A short row is shown whole every day.
    expect(idsOf(layOutLayers([row("years", [1, 2, 3])], none, [], 100)[0])).toEqual(idsOf(layOutLayers([row("years", [1, 2, 3])], none, [], 101)[0]));
  });

  it("holds a row to the animated films it may have, fills it from the rest, and hands on no mark of which they were", () => {
    const animated = new Set([1, 2, 3, 4, 5].map((id) => seenKey(listed(id))));
    const ids = Array.from({ length: 14 }, (_, at) => at + 1);
    const [none] = layOutLayers([row("country", ids, { animation: { films: animated, atMost: 0 } })], new Set<string>(), [], 0);
    expect(idsOf(none)).toEqual([6, 7, 8, 9, 10, 11, 12]);
    expect(none).not.toHaveProperty("animation");
    const [some] = layOutLayers([row("years", ids, { animation: { films: animated, atMost: 3 } })], new Set<string>(), [], 0);
    expect(idsOf(some)).toEqual([1, 2, 3, 6, 7, 8, 9]);
    // Every day of a fortnight: never more than it may hold.
    for (let day = 0; day < 14; day++) {
      const [layer] = layOutLayers([row("country", ids, { animation: { films: animated, atMost: 1 } })], new Set<string>(), [], day);
      expect(idsOf(layer).filter((id) => id! <= 5).length).toBeLessThanOrEqual(1);
      expect(layer.films).toHaveLength(PERSONAL_ROW_SIZE);
    }
  });

  it("leaves out a row that holding back animated films leaves too thin, and counts a film taken above as gone", () => {
    const animated = new Set([1, 2, 3, 4, 5, 6].map((id) => seenKey(listed(id))));
    expect(layOutLayers([row("country", [1, 2, 3, 4, 5, 6, 7, 8], { animation: { films: animated, atMost: 0 } })], new Set<string>(), [], 0)).toEqual([]);
    const three = row("country", [1, 2, 3, 4, 5, 6, 7, 8, 9], { animation: { films: animated, atMost: 0 } });
    expect(layOutLayers([three], new Set<string>(), [], 0).map(idsOf)).toEqual([[7, 8, 9]]);
    expect(layOutLayers([three], new Set<string>(), [seenKey(listed(9))], 0)).toEqual([]);
  });

  it("puts a row in order of year when asked, and otherwise keeps the order it was given", () => {
    expect(idsOf(layOutLayers([row("director", [1, 2, 3], { byYear: true })], none, [], 0)[0])).toEqual([3, 2, 1]);
    expect(idsOf(layOutLayers([row("want", [1, 2, 3])], none, [], 0)[0])).toEqual([1, 2, 3]);
  });
});

describe("no reason twice", () => {
  const films = (from: number) => [from, from + 1, from + 2].map((id) => listed(id));
  const none = new Set<string>();
  const seed = (title: string, rating = 5) => ({ key: `tmdb:${title}`, title, rating });
  const person = (id: number, name: string, ...seeds: ReturnType<typeof seed>[]): PersonWithEvidence => ({ id, name, seeds });
  const rated = (kind: "director" | "shot-by", who: PersonWithEvidence, from: number): LayerToFill => ({ kind, films: films(from), reason: ratedBy(who) });
  const lay = (layers: LayerToFill[]) => layOutLayers(layers, none, [], 0);

  it("gives a layer the line of its films, and what the line names", () => {
    const [layer] = lay([rated("director", person(1, "Bong", seed("Parasite"), seed("Mother", 4)), 10)]);
    expect(layer).toMatchObject({ kind: "director", why: "You gave Parasite five stars and Mother four.", names: ["person:1", "tmdb:Parasite", "tmdb:Mother"] });
    // What is handed on is the reason, and not the way to make one.
    expect(layer).not.toHaveProperty("reason");
  });

  it("picks another person for the lower layer when the first could only name the film a layer above named", () => {
    const director = rated("director", person(1, "Wong", seed("In the Mood for Love")), 10);
    const sameFilm = rated("shot-by", person(2, "Doyle", seed("In the Mood for Love")), 20);
    const another = rated("shot-by", person(3, "Deakins", seed("Fargo", 4.5), seed("Kundun", 4)), 30);
    const laidOut = lay([director, sameFilm, another]);
    expect(laidOut.map((layer) => layer.why)).toEqual(["You gave In the Mood for Love five stars.", "You gave Fargo four and a half stars and Kundun four."]);
    expect(laidOut[1].films).toEqual(films(30));
  });

  it("names a film of the same person that no layer above named, and counts the one that was", () => {
    const director = rated("director", person(1, "Wong", seed("In the Mood for Love")), 10);
    const doyle = rated("shot-by", person(2, "Doyle", seed("In the Mood for Love"), seed("Hero", 4)), 20);
    expect(lay([director, doyle])[1]).toMatchObject({ why: "You gave Hero four stars, and one more four or above.", names: ["person:2", "tmdb:Hero"] });
  });

  it("leaves a film a line above counted but did not name free for a layer under it", () => {
    const director = rated("director", person(1, "Bong", seed("Parasite"), seed("Mother", 4.5), seed("Okja", 4)), 10);
    const shot = rated("shot-by", person(2, "Hong", seed("Mother", 4.5)), 20);
    expect(lay([director, shot]).map((layer) => layer.why)).toEqual(["You gave Parasite five stars, and two more four or above.", "You gave Mother four and a half stars."]);
  });

  it("THE FALLBACK: leaves the lower layer out when every film it could name is named above, and the layer above keeps its line", () => {
    const director = rated("director", person(1, "Wong", seed("In the Mood for Love"), seed("Chungking Express", 4.5)), 10);
    const doyle = rated("shot-by", person(2, "Doyle", seed("Chungking Express", 4.5), seed("In the Mood for Love")), 20);
    const laidOut = lay([doyle, director]);
    expect(laidOut.map((layer) => layer.kind)).toEqual(["director"]);
    expect(laidOut[0].why).toBe("You gave In the Mood for Love five stars and Chungking Express four and a half.");
  });

  it("never heads two layers with one person, whichever job each is for", () => {
    const both = person(1, "Reyes", seed("Glass Harbour"), seed("Orchard Road", 4), seed("Salt Lamp", 4));
    // As a cinematographer she could name a film her director's line only counted, and is still left out.
    expect(lay([rated("director", both, 10), rated("shot-by", both, 20)]).map((layer) => layer.kind)).toEqual(["director"]);
    const oneLeft: LayerToFill = { kind: "one-left", films: [listed(40)], reason: nearlyAll(both, { logged: 3, features: 4 }) };
    expect(lay([rated("director", both, 10), oneLeft]).map((layer) => layer.kind)).toEqual(["director"]);
  });

  it("keeps a double bill whose seen half no layer named, and passes over one whose half was named for the next", () => {
    const director = rated("director", person(1, "Wong", seed("In the Mood for Love")), 10);
    const sameHalf: LayerToFill = { kind: "bill", films: [listed(50)], reason: halfSeen({ key: "tmdb:In the Mood for Love" }) };
    const otherHalf: LayerToFill = { kind: "bill", films: [listed(51)], reason: halfSeen({ key: "tmdb:Yojimbo" }) };
    expect(lay([director, sameHalf]).map((layer) => layer.kind)).toEqual(["director"]);
    const laidOut = lay([director, sameHalf, otherHalf]);
    expect(laidOut.map((layer) => layer.kind)).toEqual(["director", "bill"]);
    expect(laidOut[1]).toMatchObject({ films: [listed(51)], why: "", names: ["tmdb:Yojimbo"] });
    // And the half a bill shows is not named again under it.
    const oneLeft: LayerToFill = { kind: "one-left", films: [listed(60)], reason: nearlyAll({ id: 9, name: "Kurosawa" }, { logged: 1, features: 2, alone: seed("Yojimbo") }) };
    expect(lay([otherHalf, oneLeft]).map((layer) => layer.kind)).toEqual(["bill"]);
  });

  it("names the one film of “One left”, and only counts when there are more", () => {
    const sciamma = { id: 5, name: "Sciamma" };
    expect(nearlyAll(sciamma, { logged: 1, features: 2, alone: seed("Past Lives") })(none)).toEqual({ why: "You gave Past Lives five stars, and this is the only other feature.", names: ["person:5", "tmdb:Past Lives"] });
    expect(nearlyAll(sciamma, { logged: 4, features: 5 })(none)).toEqual({ why: "You’ve logged four of the five features.", names: [personName(sciamma)] });
    expect(nearlyAll(sciamma, { logged: 4, features: 5 })(new Set([personName(sciamma)]))).toBeNull();
    expect(nearlyAll(sciamma, { logged: 1, features: 2, alone: seed("Past Lives") })(new Set(["tmdb:Past Lives"]))).toBeNull();
  });

  it("never clashes for a layer that only counts, and never writes one line twice", () => {
    const counts = (kind: LayerToFill["kind"], why: string, from: number): LayerToFill => ({ kind, films: films(from), reason: counting(why) });
    const laidOut = lay([counts("years", "Four of your ten films are from these two years.", 10), counts("country", "Four of your ten films are from Japan.", 20), counts("older", "Nothing you’ve logged is from before 1950.", 30)]);
    expect(laidOut.map((layer) => layer.kind)).toEqual(["years", "country", "older"]);
    expect(lay([counts("years", "The same line.", 10), counts("country", "The same line.", 20)]).map((layer) => layer.kind)).toEqual(["years"]);
    expect(reasonsUsed(laidOut).size).toBe(3);
  });

  it("is the same page whatever order the layers are given in", () => {
    const layers = [
      rated("director", person(1, "Wong", seed("In the Mood for Love")), 10),
      rated("shot-by", person(2, "Doyle", seed("In the Mood for Love")), 20),
      rated("shot-by", person(3, "Deakins", seed("Fargo")), 30),
      { kind: "bill", films: [listed(50)], reason: halfSeen({ key: "tmdb:Fargo" }) } satisfies LayerToFill,
    ];
    const kindsOf = (laid: ReturnType<typeof lay>) => laid.map((layer) => [layer.kind, layer.why]);
    // The kinds may come in any order. Of two of one kind, the first given is the first tried.
    expect(kindsOf(lay([layers[3], layers[1], layers[2], layers[0]]))).toEqual(kindsOf(lay(layers)));
    expect(kindsOf(lay(layers))).toEqual([["director", "You gave In the Mood for Love five stars."], ["shot-by", "You gave Fargo five stars."]]);
  });
});

// Many made-up logs, each laid out as the page lays it out, to see the rule hold wherever the films fall.
describe("no reason twice, over many made-up logs", () => {
  /** A stream of numbers that is the same every run, so a failure can be found again. */
  function stream(seedValue: number) {
    let state = seedValue;
    return (below: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * below);
    };
  }

  const PEOPLE = Array.from({ length: 6 }, (_, at) => ({ id: at + 1, name: `Person ${at + 1}` }));
  const RATINGS = [2, 3, 3.5, 4, 4, 4.5, 5, 5];
  const bills: PoolBill[] = Array.from({ length: 6 }, (_, at) => ({ films: [{ id: 100 + at, title: `Title ${at % 12}`, year: 1960 }, { id: 5000 + at, title: `Other half ${at}`, year: 1970 }], line: "A link." }));

  /** A small log in which the same few people direct and shoot, so layers want the same films. Some titles are shared by two films. */
  function madeUpLog(next: (below: number) => number): LoggedFilm[] {
    return Array.from({ length: 10 + next(15) }, (_, at): LoggedFilm => {
      const tmdbId = 100 + at;
      const director = PEOPLE[next(4)];
      // One film in three is shot by its own director.
      const shooter = next(3) === 0 ? director : PEOPLE[next(PEOPLE.length)];
      return { key: `tmdb:${tmdbId}`, tmdbId, title: `Title ${at % 12}`, year: 1990 + next(20), rating: RATINGS[next(RATINGS.length)], finished: next(10) > 0, language: "", countries: [], animated: false, directors: [director], shotBy: next(5) === 0 ? [] : [shooter] };
    });
  }

  /** The layers the page would try for a log, as lib/home/personal-source.ts makes them, with films TMDB never has to give. */
  function page(log: LoggedFilm[], day: number) {
    let from = 10_000;
    const some = () => Array.from({ length: 4 }, () => listed(from++));
    const lay = (layers: LayerToFill[]) => layOutLayers(layers, new Set(log.map((film) => film.key)), [], day);
    const rowOf = (kind: "director" | "shot-by", role: "directors" | "shotBy", soFar: LayerToFill[]): LayerToFill[] => {
      const used = reasonsUsed(lay(soFar));
      const tried = peopleWithEvidence(log, role).filter((who) => ratedBy(who)(used) !== null).slice(0, PERSONAL_PEOPLE_TRIED);
      return turnedTo(tried, day).map((who) => ({ kind, films: some(), reason: ratedBy(who) }));
    };
    const directed = rowOf("director", "directors", []);
    const rated = [...directed, ...rowOf("shot-by", "shotBy", directed)];
    const used = reasonsUsed(lay(rated));
    const halves = turnedTo(halfSeenBills(log, bills), day).filter((half) => halfSeen(half)(used) !== null).slice(0, PERSONAL_BILLS_TRIED);
    const oneLeft = directorsLogged(log).filter((director) => !used.has(personName(director))).map((director): LayerToFill => {
      const liked = log.find((film) => film.directors[0].id === director.id && film.finished && film.rating === 5);
      return { kind: "one-left", films: [listed(from++)], reason: nearlyAll(director, liked ? { logged: 1, features: 2, alone: { key: liked.key, title: liked.title, rating: 5 } } : { logged: 2, features: 3 }) };
    });
    const years = yearsWatchedMost(log);
    return lay([
      ...rated,
      ...halves.map((half): LayerToFill => ({ kind: "bill", films: [listed(half.bill.films[1].id)], reason: halfSeen(half) })),
      ...(years ? [{ kind: "years", films: some(), reason: counting(`${years.films} of ${years.of}`) } satisfies LayerToFill] : []),
      ...oneLeft,
    ]);
  }

  it("names no film and no person twice, and writes no line twice, on any of them on any day", () => {
    let pages = 0;
    let withTwoRated = 0;
    for (let seedValue = 1; seedValue <= 400; seedValue++) {
      const log = madeUpLog(stream(seedValue));
      for (const day of [0, 1, 2]) {
        const laidOut = page(log, day);
        const names = laidOut.flatMap((layer) => layer.names);
        expect(new Set(names).size, `log ${seedValue}, day ${day}: ${names.join(" ")}`).toBe(names.length);
        const lines = laidOut.map((layer) => layer.why).filter((why) => why !== "");
        expect(new Set(lines).size, `log ${seedValue}, day ${day}: ${lines.join(" ")}`).toBe(lines.length);
        // And the page is the same when it is drawn again.
        expect(page(log, day)).toEqual(laidOut);
        pages++;
        if (laidOut.filter((layer) => layer.names.length > 0).length >= 2) withTwoRated++;
      }
    }
    // The logs are made so that layers do meet: most pages have two or more layers that name something.
    expect(withTwoRated).toBeGreaterThan(pages / 2);
  });

  it("would have named a film twice on some of these logs without the rule", () => {
    let clashes = 0;
    for (let seedValue = 1; seedValue <= 400; seedValue++) {
      const log = madeUpLog(stream(seedValue));
      const [director] = peopleWithEvidence(log, "directors");
      const [shooter] = peopleWithEvidence(log, "shotBy");
      if (!director || !shooter) continue;
      const first = ratedBy(director)(new Set())!;
      const alone = ratedBy(shooter)(new Set())!;
      if (alone.names.some((name) => first.names.includes(name))) clashes++;
    }
    expect(clashes).toBeGreaterThan(20);
  });
});

describe("mostWatched", () => {
  const films = (people: number[]) => people.map((count, at) => ({ film: at, people: count }));

  it("is nothing until a whole carousel of films was each watched by enough people", () => {
    expect(mostWatched([])).toBeNull();
    expect(mostWatched(films(Array(HOME_CAROUSEL_SIZE - 1).fill(HOME_MOST_WATCHED_MIN_PEOPLE + 5)))).toBeNull();
    // Seven films, and the seventh was watched by one person too few.
    expect(mostWatched(films([...Array(HOME_CAROUSEL_SIZE - 1).fill(40), HOME_MOST_WATCHED_MIN_PEOPLE - 1]))).toBeNull();
  });

  it("is the films in the order given once there are enough, and no more than the carousel holds", () => {
    const enough = films(Array(HOME_CAROUSEL_SIZE).fill(HOME_MOST_WATCHED_MIN_PEOPLE));
    expect(mostWatched(enough)).toEqual(enough);
    expect(mostWatched([...enough, { film: 99, people: HOME_MOST_WATCHED_MIN_PEOPLE }])).toEqual(enough);
  });
});
