import { describe, expect, it } from "vitest";
import {
  WATCHING_HABITS_MAX_MS,
  WATCHING_MIN_LOGS,
  WATCHING_MIN_SHARE,
  WATCHING_PROOF_MAX_FILMS,
  WATCHING_PROOF_MIN_FILMS,
  WATCHING_RECENT_DAYS,
  WATCHING_TIE_MARGIN,
} from "@/lib/config";
import { watchingHabits, type ReadLog } from "./habits";
import { namePlaces } from "./places";
import { readWatching } from "./read";

// Every person, film and single cinema here is made up.

let films = 0;
/** A log of a new film with this line. The day goes up by one with each log, unless it is given. */
function log(line: string | null, more: Partial<ReadLog> = {}): ReadLog {
  films += 1;
  const day = new Date(Date.UTC(2024, 0, 1) + films * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { filmId: `film-${String(films).padStart(5, "0")}`, watchedOn: day, onlyMe: false, imported: false, parts: line === null ? null : readWatching(line), ...more };
}
/** So many logs, taking these lines in turn. */
const logs = (count: number, lines: string | null | (string | null)[], more: Partial<ReadLog> = {}) => {
  const turns = [lines].flat();
  return Array.from({ length: count }, (_, index) => log(turns[index % turns.length], more));
};

const own = (all: ReadLog[]) => watchingHabits(all).own;
const shareable = (all: ReadLog[]) => watchingHabits(all).shareable;
/** The ways without their proof, which has tests of its own. */
const ways = (all: ReadLog[]) => own(all).most.map(({ proof, share, ...way }) => (void proof, void share, way));
const names = (list: { name: string; count: number }[]) => list.map(({ name, count }) => [name, count]);

/** The same logs in an order that has nothing to do with the first. The same every run. */
function shuffled<T>(list: T[], seed: number): T[] {
  let state = seed;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  return list.map((one) => ({ one, at: next() })).sort((a, b) => a.at - b.at).map(({ one }) => one);
}

/** The five people the issue asks for. */
const PEOPLE = {
  "streams at home": [...logs(12, ["netflix at home", "Netflix", "at home on Netflix with Sam"]), ...logs(4, "at the cinema"), ...logs(2, "MUBI")],
  "one local cinema": [...logs(14, ["at the Prism", "Prism Cinema with Maya", "the Prism Cinema, alone"]), ...logs(5, "netflix"), ...logs(3, null)],
  "collects formats": [...logs(9, "35mm at the Lantern"), ...logs(5, "70mm at the Prism"), ...logs(4, "blu-ray at home"), ...logs(3, "35mm at Kino Lumen")],
  "a bit of everything": [...logs(5, "netflix"), ...logs(5, "MUBI at home"), ...logs(5, "at AMC Fernwood Mills"), ...logs(4, "on a plane"), ...logs(4, "dvd")],
  "too few logs": logs(WATCHING_MIN_LOGS - 1, "netflix at home"),
} satisfies Record<string, ReadLog[]>;

describe("five made-up people", () => {
  it("streams at home", () => {
    expect(ways(PEOPLE["streams at home"])).toEqual([{ service: "Netflix", setting: "home", leads: "service", count: 12, of: 18, mostly: true }]);
  });
  it("goes to one local cinema", () => {
    expect(ways(PEOPLE["one local cinema"])).toEqual([{ venue: "Prism Cinema", leads: "venue", count: 14, of: 19, mostly: true }]);
    expect(names(own(PEOPLE["one local cinema"]).places)).toEqual([["Prism Cinema", 14]]);
  });
  it("collects formats", () => {
    expect(ways(PEOPLE["collects formats"])).toEqual([{ format: "35mm", venue: "Lantern", leads: "format", count: 12, of: 21, mostly: true }]);
    expect(names(own(PEOPLE["collects formats"]).formats)).toEqual([["35mm", 12], ["70mm", 5], ["Blu-ray", 4]]);
  });
  it("does a bit of everything, so no way is named", () => {
    expect(ways(PEOPLE["a bit of everything"])).toEqual([]);
  });
  it("has too few logs, so nothing is", () => {
    expect(own(PEOPLE["too few logs"])).toEqual({ logged: 9, saysHow: 9, most: [], places: [], formats: [], company: null, lately: null });
  });

  it("prints them for the pull request with WATCHING_HABITS=1", () => {
    if (process.env.WATCHING_HABITS) for (const [who, all] of Object.entries(PEOPLE)) console.log(who, JSON.stringify(watchingHabits(all), null, 1));
  });
});

describe("the commonest way", () => {
  it("counts a service with and without the place as one habit", () => {
    expect(ways([...logs(6, "netflix"), ...logs(6, "netflix at home")])).toMatchObject([{ service: "Netflix", setting: "home", count: 12, of: 12 }]);
  });

  it("adds the place only when most of the logs that name one agree, and enough do", () => {
    expect(ways([...logs(6, "netflix at home"), ...logs(6, "netflix on the train")])[0]).not.toHaveProperty("setting");
    expect(ways([...logs(20, "netflix"), ...logs(2, "netflix at home")])[0]).not.toHaveProperty("setting");
  });

  it("puts a cinema and a format together only when most visits had it", () => {
    expect(ways([...logs(9, "35mm at the Prism"), ...logs(3, "at the Prism")])).toMatchObject([{ venue: "Prism", format: "35mm", count: 12 }]);
    const apart = ways([...logs(4, "35mm at the Prism"), ...logs(12, "at the Prism")]);
    expect(apart).toMatchObject([{ venue: "Prism", count: 16 }]);
    expect(apart[0]).not.toHaveProperty("format");
  });

  it("says the cinema in general when no one cinema stands out", () => {
    const all = [...logs(12, ["at the Prism", "at the Lantern", "Kino Lumen", "at the cinema"]), ...logs(5, "netflix")];
    expect(ways(all)).toMatchObject([{ setting: "cinema", count: 12, of: 17 }]);
  });

  it("says home in general when no one service does", () => {
    expect(ways(logs(15, ["netflix at home", "MUBI at home", "dvd at home", "at home", "hulu at home"]))).toMatchObject([{ setting: "home", count: 15 }]);
  });

  it("names a service and the laptop it is watched on once", () => {
    expect(ways(logs(12, "netflix on my laptop"))).toHaveLength(1);
  });

  it("names both when two are as good as tied, and one when they are not", () => {
    const tied = [...logs(10, "netflix"), ...logs(9, "at the cinema")];
    expect(1 / 19).toBeGreaterThan(WATCHING_TIE_MARGIN);
    expect(ways(tied)).toHaveLength(1);
    expect(ways([...logs(20, "netflix"), ...logs(19, "at the cinema")])).toMatchObject([{ service: "Netflix" }, { setting: "cinema" }]);
    expect(ways([...logs(10, "netflix"), ...logs(10, "at the cinema")])).toMatchObject([{ service: "Netflix" }, { setting: "cinema" }]);
  });

  it("names nothing under the least share", () => {
    const share = Math.ceil(WATCHING_MIN_SHARE * 20);
    const others = ["at the Prism", "on a plane", "dvd", "MUBI", "hulu", "on the train"];
    expect(ways([...logs(share, "netflix"), ...logs(20 - share, others)])).toMatchObject([{ service: "Netflix" }]);
    expect(ways([...logs(share - 1, "netflix"), ...logs(21 - share, others)])).toEqual([]);
  });

  it("says mostly only for more than half, and only when enough logs say how", () => {
    expect(ways([...logs(9, "netflix"), ...logs(9, ["at the Prism", "on a plane", "dvd"])])[0].mostly).toBe(false);
    // 12 lines about 35mm among 300 films.
    const unusual = [...logs(12, "35mm"), ...logs(288, null)];
    expect(ways(unusual)).toMatchObject([{ format: "35mm", count: 12, of: 12, mostly: false }]);
    expect(own(unusual)).toMatchObject({ logged: 300, saysHow: 12 });
  });

  it("counts a line that says nothing about how as a log, and not as a way", () => {
    expect(own([...logs(10, "netflix"), ...logs(5, "loved it"), ...logs(5, "with Sam")])).toMatchObject({ logged: 20, saysHow: 10 });
  });
});

describe("places", () => {
  it("counts a person's spellings of one cinema together", () => {
    const all = logs(12, ["AMC Fernwood Mills", "amc fernwood mills", "fernwood mills amc", "at AMC Fernwood"]);
    expect(names(own(all).places)).toEqual([["AMC Fernwood Mills", 12]]);
  });

  it("keeps a short name apart when it could be either of two", () => {
    const all = [...logs(4, "AMC Fernwood Mills"), ...logs(4, "AMC Fernwood Park"), ...logs(3, "AMC Fernwood")];
    expect(names(own(all).places)).toEqual([["AMC Fernwood Mills", 4], ["AMC Fernwood Park", 4], ["AMC Fernwood", 3]]);
  });

  it("never joins two chains, or a chain on its own with one of its cinemas", () => {
    const name = namePlaces([{ value: "AMC Brookside", chain: "AMC" }, { value: "Regal Brookside", chain: "Regal" }, { value: "AMC", chain: "AMC" }, { value: "Brookside" }]);
    expect(name({ value: "AMC Brookside", chain: "AMC" })).toBe("AMC Brookside");
    expect(name({ value: "Regal Brookside", chain: "Regal" })).toBe("Regal Brookside");
    expect(name({ value: "AMC", chain: "AMC" })).toBe("AMC");
    expect(name({ value: "Brookside" })).toBe("Brookside");
  });

  it("joins by the start of a name, and not by any word in it", () => {
    const name = namePlaces([{ value: "Star" }, { value: "Little Star Cinema" }, { value: "Prism" }, { value: "The Prism Cinema Millbrook" }]);
    expect(name({ value: "Star" })).toBe("Star");
    expect(name({ value: "Prism" })).toBe("The Prism Cinema Millbrook");
  });

  it("forgives a typo in the chain's name", () => {
    const name = namePlaces([{ value: "Cinemark Oak Hollow", chain: "Cinemark" }, { value: "Cinemark Oak Hollow", chain: "Cinemark" }, { value: "Cinemrak Oak Hollow", chain: "Cinemark" }]);
    expect(name({ value: "Cinemrak Oak Hollow", chain: "Cinemark" })).toBe("Cinemark Oak Hollow");
  });
});

describe("what is counted", () => {
  it("leaves out a log from a file with no line, and keeps one that has a line", () => {
    const all = [...logs(10, "netflix"), ...logs(500, null, { imported: true }), ...logs(2, "netflix", { imported: true })];
    expect(own(all)).toMatchObject({ logged: 12, saysHow: 12 });
    expect(ways(all)[0].mostly).toBe(true);
  });

  it("counts a rewatch each time, and names its film once", () => {
    const again = logs(8, "at the Prism", { filmId: "film-seen-often" });
    const [way] = own([...again, ...logs(4, "at the Prism")]).most;
    expect(way.count).toBe(12);
    expect(way.proof.filter((id) => id === "film-seen-often")).toHaveLength(1);
    // One film, however often, is not a habit.
    expect(own(logs(12, "at the Prism", { filmId: "film-seen-often" }))).toMatchObject({ most: [], places: [] });
  });

  it("proves each finding with three to five films that say it", () => {
    const all = [...logs(20, "netflix"), ...logs(4, "netflix at home"), ...logs(9, "35mm at the Prism"), ...logs(2, "dvd")];
    const { most, places, formats } = own(all);
    expect(formats.map(({ name }) => name)).toEqual(["35mm"]);
    for (const { proof } of [...most, ...places, ...formats]) {
      expect(new Set(proof).size).toBe(proof.length);
      expect(proof.length).toBeGreaterThanOrEqual(WATCHING_PROOF_MIN_FILMS);
      expect(proof.length).toBeLessThanOrEqual(WATCHING_PROOF_MAX_FILMS);
    }
    // The films that show both parts come first.
    const saysBoth = all.filter(({ parts }) => parts?.service.length && parts.setting.length).map(({ filmId }) => filmId);
    expect(new Set(most[0].proof.slice(0, 4))).toEqual(new Set(saysBoth));
  });

  it("counts company only from the logs that say, and saying nothing is not alone", () => {
    const all = [...logs(7, "netflix with Sam"), ...logs(5, "at the Prism, alone"), ...logs(30, "netflix")];
    expect(own(all).company).toEqual({ alone: 5, withOthers: 7 });
    expect(own(logs(30, "netflix")).company).toBeNull();
  });
});

describe("lately", () => {
  const day = (date: string) => ({ watchedOn: date });

  it("is there when the way of watching has clearly changed", () => {
    const all = [...logs(30, "netflix at home", day("2024-01-10")), ...logs(12, "at the Prism", day("2025-06-01"))];
    expect(ways(all)).toMatchObject([{ service: "Netflix", count: 30 }]);
    expect(own(all).lately?.most).toMatchObject([{ venue: "Prism", count: 12, of: 12 }]);
  });

  it("is not there when it has not, or when too few logs are recent", () => {
    expect(own([...logs(30, "netflix", day("2024-01-10")), ...logs(12, "netflix", day("2025-06-01"))]).lately).toBeNull();
    expect(own([...logs(30, "netflix", day("2024-01-10")), ...logs(WATCHING_MIN_LOGS - 1, "at the Prism", day("2025-06-01"))]).lately).toBeNull();
    expect(own(logs(30, "netflix", day("2025-06-01"))).lately).toBeNull();
  });

  it(`counts back ${WATCHING_RECENT_DAYS} days from the newest watch, whatever today is`, () => {
    // 180 days before 30 June is 1 January, which is just outside.
    const old = logs(30, "netflix", day("2010-01-01"));
    const newest = logs(9, "at the Prism", day("2010-06-30"));
    expect(own([...old, ...newest, log("at the Prism", day("2010-01-02"))]).lately?.saysHow).toBe(10);
  });

  it("leaves out logs with no date", () => {
    expect(own([...logs(30, "netflix", { watchedOn: null }), ...logs(12, "at the Prism", day("2025-06-01"))]).lately?.logged).toBe(12);
    expect(own(logs(30, "netflix", { watchedOn: null })).lately).toBeNull();
  });
});

describe("privacy", () => {
  const all = [
    ...logs(12, ["at the Prism with Maya", "AMC Fernwood Mills with my friend Kofi", "netflix at Leela's house"]),
    ...logs(12, ["35mm at the Lantern with Maya", "on Hulu, alone"], { onlyMe: true }),
  ];

  it("counts private logs for the person, and not in what can be shared", () => {
    expect(own(all).saysHow).toBe(24);
    expect(shareable(all).saysHow).toBe(12);
  });

  it("gives the shareable result nothing that only a private log says", () => {
    const publicOnly = all.filter(({ onlyMe }) => !onlyMe);
    expect(shareable(all)).toEqual(shareable(publicOnly));
    const text = JSON.stringify(shareable(all));
    for (const secret of ["35mm", "Hulu", "Lantern", ...all.filter(({ onlyMe }) => onlyMe).map(({ filmId }) => filmId)]) expect(text).not.toContain(secret);
  });

  it("never names a single cinema in what can be shared, only its chain", () => {
    const visits = [...logs(12, "at the Prism"), ...logs(12, "AMC Fernwood Mills")];
    expect(names(own(visits).places)).toEqual([["AMC Fernwood Mills", 12], ["Prism", 12]]);
    expect(names(shareable(visits).places)).toEqual([["AMC", 12]]);
    expect(JSON.stringify(shareable(visits))).not.toMatch(/Prism|Fernwood/);
    // It is still true, and safe, that they go to the cinema.
    expect(shareable(logs(12, "at the Prism")).most).toMatchObject([{ setting: "cinema", count: 12 }]);
  });

  it("never holds who they watched with, in either result", () => {
    expect(JSON.stringify(watchingHabits(all))).not.toMatch(/Maya|Kofi|Leela/);
  });
});

describe("for any log", () => {
  const LINES = ["netflix at home", "netflix", "MUBI, alone", "at the Prism with Sam", "Prism Cinema, 35mm", "AMC Fernwood", "AMC Fernwood Mills, IMAX", "dvd at home", "loved it", "on a plane", null];
  const mixed = logs(200, LINES).map((one, index) => ({ ...one, onlyMe: index % 7 === 0, imported: index % 5 === 0, watchedOn: index % 13 === 0 ? null : one.watchedOn }));

  it("gives the same answer in any order", () => {
    const first = watchingHabits(mixed);
    for (let seed = 1; seed <= 25; seed++) expect(watchingHabits(shuffled(mixed, seed))).toEqual(first);
    for (const all of Object.values(PEOPLE)) expect(watchingHabits(shuffled(all, 7))).toEqual(watchingHabits(all));
  });

  it("changes no unrelated count when a log is added", () => {
    const counts = (all: ReadLog[]) => Object.fromEntries([...own(all).places, ...own(all).formats].map(({ name, count }) => [name, count]));
    const before = counts(mixed);
    // A cinema of its own and a service touch no count that was there.
    expect(counts([...mixed, log("hulu"), log("at the Meridian")])).toEqual(before);
    expect(counts([...mixed, log("dvd")])).toEqual({ ...before, DVD: before.DVD + 1 });
  });

  it("does not change the logs it is given", () => {
    const copy = structuredClone(mixed);
    watchingHabits(mixed);
    expect(mixed).toEqual(copy);
  });

  it("has an answer for no logs at all", () => {
    const nothing = { logged: 0, saysHow: 0, most: [], places: [], formats: [], company: null, lately: null };
    expect(watchingHabits([])).toEqual({ own: nothing, shareable: nothing });
  });

  it(`answers for 3,000 films within ${WATCHING_HABITS_MAX_MS} ms`, () => {
    const many = logs(3000, LINES);
    const started = performance.now();
    watchingHabits(many);
    expect(performance.now() - started).toBeLessThan(WATCHING_HABITS_MAX_MS);
  });
});
