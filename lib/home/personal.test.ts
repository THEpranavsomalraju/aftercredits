import { describe, expect, it } from "vitest";
import {
  FEATURE_MAX_DIRECTORS,
  HOME_CAROUSEL_SIZE,
  HOME_MOST_WATCHED_MIN_PEOPLE,
  PERSONAL_ALONE_RATING,
  PERSONAL_EVIDENCE_MIN_FILMS,
  PERSONAL_FEATURE_MIN_MINUTES,
  PERSONAL_LAYER_MIN_FILMS,
  PERSONAL_LIKED_MIN_RATING,
  PERSONAL_ROW_SIZE,
  PERSONAL_YEARS_LANGUAGES,
  PERSONAL_YEARS_MIN_SHARE,
  PERSONAL_YEARS_SPAN,
} from "@/lib/config";
import type { PoolBill } from "@/lib/films/programme-pools";
import type { ListedFilm } from "@/lib/films/types";
import {
  directorsLogged,
  earliestYear,
  halfSeenBills,
  hasEvidence,
  LAYER_ORDER,
  layOutLayers,
  mostWatched,
  oneLeftOf,
  peopleWithEvidence,
  turnedTo,
  inTurn,
  languagesOfYears,
  standsAlone,
  yearsWatchedMost,
  type LayerToFill,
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
  return { key: tmdbId === null ? `id:row-${made}` : `tmdb:${tmdbId}`, tmdbId, title: `Film ${made}`, year: 2000, rating: 5, finished: true, language: "", directors: [], shotBy: [], ...more };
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
    expect(peopleWithEvidence(log, "directors")).toEqual([
      { ...AKERMAN, seeds: [{ title: "Second", rating: 4.5 }, { title: "First", rating: 4 }] },
      { ...BONG, seeds: [{ title: "Alone", rating: 5 }] },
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
    expect(peopleWithEvidence(log, "shotBy")).toEqual([{ ...ZHAO, seeds: [{ title: "Shot", rating: 5 }] }]);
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
    expect(oneLeftOf(two, [logged({ tmdbId: 1, title: "Past Lives", rating: 5 })])).toEqual({ film: { tmdbId: 2 }, logged: 1, features: 2, alone: { title: "Past Lives", rating: 5 } });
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
      { bill: bills[0], seen: 0, rating: 5 },
      { bill: bills[1], seen: 1, rating: 4 },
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
  const row = (kind: LayerToFill["kind"], ids: number[], more: Partial<LayerToFill> = {}): LayerToFill => ({ kind, films: ids.map((id) => listed(id, 2030 - id)), ...more });
  const idsOf = (layer: LayerToFill) => layer.films.map((film) => film.tmdbId);
  const none = new Set<string>();

  it("keeps the page's order whatever order the layers come in", () => {
    const layers = [row("older", [1, 2, 3]), row("years", [4, 5, 6]), row("one-left", [7]), row("bill", [8]), row("shot-by", [9, 10, 11]), row("director", [12, 13, 14]), row("want", [15, 16, 17])];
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

  it("puts a row in order of year when asked, and otherwise keeps the order it was given", () => {
    expect(idsOf(layOutLayers([row("director", [1, 2, 3], { byYear: true })], none, [], 0)[0])).toEqual([3, 2, 1]);
    expect(idsOf(layOutLayers([row("want", [1, 2, 3])], none, [], 0)[0])).toEqual([1, 2, 3]);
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
