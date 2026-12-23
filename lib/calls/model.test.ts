import { describe, expect, it } from "vitest";
import { CALLS_MAX } from "@/lib/config";
import type { LogFilm } from "@/lib/logs/mine";
import { siteGuess, type RatedFilm } from "./guess";
import {
  closerOf,
  findCall,
  isSettled,
  NO_CALLS,
  parseCalls,
  placeCall,
  recordOf,
  scoreLine,
  settleCall,
  settledLine,
  takeBackCall,
  type Call,
  type FrozenGuess,
  type SettledCall,
} from "./model";

const MONDAY = "2026-12-21T10:00:00.000Z";
const TUESDAY = "2026-12-22T10:00:00.000Z";
const WEDNESDAY = "2026-12-23T10:00:00.000Z";

const film = (filmId: string): LogFilm => ({ filmId, title: filmId });
const guess = (value: number): FrozenGuess => ({ value, usual: value, from: "everyone" });

/** A settled call: what the site said, what the person said, what they gave. */
function settled(filmId: string, site: number | null, mine: number, gave: number, at = TUESDAY): SettledCall {
  return { film: film(filmId), mine, ...(site !== null && { site: guess(site) }), madeAt: MONDAY, settled: { gave, at } };
}

describe("placeCall", () => {
  it("makes a call with the site's guess frozen beside it", () => {
    expect(placeCall(NO_CALLS, film("kite"), 4, guess(3.5), MONDAY)).toEqual([{ film: film("kite"), mine: 4, site: guess(3.5), madeAt: MONDAY }]);
  });

  it("keeps a call the site had no guess for, with no guess beside it", () => {
    expect(placeCall(NO_CALLS, film("kite"), 4, null, MONDAY)).toEqual([{ film: film("kite"), mine: 4, madeAt: MONDAY }]);
  });

  it("changes the person's call and nothing else: the guess and the day stay", () => {
    const first = placeCall(NO_CALLS, film("kite"), 4, guess(3.5), MONDAY);
    const changed = placeCall(first, film("kite"), 2.5, guess(1), TUESDAY);
    expect(changed).toEqual([{ film: film("kite"), mine: 2.5, site: guess(3.5), madeAt: MONDAY }]);
  });

  it("does not give a guess to a call that was made without one", () => {
    const first = placeCall(NO_CALLS, film("kite"), 4, null, MONDAY);
    expect(placeCall(first, film("kite"), 3, guess(3.5), TUESDAY)[0].site).toBeUndefined();
  });

  it("keeps one call per film, however the film is named", () => {
    const first = placeCall(NO_CALLS, { filmId: "static", tmdbId: 77, title: "Memento" }, 4, null, MONDAY);
    const again = placeCall(first, { filmId: "tmdb-77", tmdbId: 77, title: "Memento" }, 3, null, TUESDAY);
    expect(again).toHaveLength(1);
    expect(again[0].mine).toBe(3);
  });

  it("gives the same list back when nothing changes", () => {
    const first = placeCall(NO_CALLS, film("kite"), 4, null, MONDAY);
    expect(placeCall(first, film("kite"), 4, null, TUESDAY)).toBe(first);
  });

  it("cannot change a settled call", () => {
    const calls = [settled("kite", 3.5, 4, 4)];
    expect(placeCall(calls, film("kite"), 1, null, WEDNESDAY)).toBe(calls);
  });

  it("takes no new call when the record is full, and still changes one already there", () => {
    const full = Array.from({ length: CALLS_MAX }, (_, index) => ({ film: film(`film-${index}`), mine: 3, madeAt: MONDAY }));
    expect(placeCall(full, film("one more"), 4, null, TUESDAY)).toBe(full);
    expect(placeCall(full, film("film-0"), 4, null, TUESDAY)[0].mine).toBe(4);
  });
});

describe("the frozen guess", () => {
  it("does not change when the person's ratings change later", () => {
    const usual = { value: 3.5, from: "everyone" } as const;
    const level: RatedFilm[] = Array.from({ length: 10 }, () => ({ rating: 3, usual: 3 }));
    const before = siteGuess({ usual, rated: level });
    if (before.kind !== "guess") throw new Error("should guess");
    const calls = placeCall(NO_CALLS, film("kite"), 4, { value: before.value, usual: usual.value, from: usual.from }, MONDAY);

    // Ten harsh ratings later the site would guess lower for this film.
    const harsher = [...level, ...Array.from({ length: 10 }, () => ({ rating: 0.5, usual: 4 }))];
    const after = siteGuess({ usual, rated: harsher });
    if (after.kind !== "guess") throw new Error("should guess");
    expect(after.value).toBeLessThan(before.value);

    // The call still holds what was said that day: through a change of mind, a trip through storage, and the log.
    const changed = placeCall(calls, film("kite"), 2, { value: after.value, usual: usual.value, from: usual.from }, TUESDAY);
    const kept = parseCalls(JSON.stringify(changed));
    const done = settleCall(kept, film("kite"), 3, WEDNESDAY);
    for (const list of [changed, kept, done]) expect(findCall(list, film("kite"))?.site?.value).toBe(before.value);
  });
});

describe("takeBackCall", () => {
  it("removes an open call", () => {
    const calls = placeCall(placeCall(NO_CALLS, film("kite"), 4, null, MONDAY), film("pears"), 3, null, MONDAY);
    expect(takeBackCall(calls, film("kite")).map((call) => call.film.filmId)).toEqual(["pears"]);
  });

  it("leaves a settled call, and a film with no call, as they are", () => {
    const calls = [settled("kite", 3.5, 4, 4)];
    expect(takeBackCall(calls, film("kite"))).toBe(calls);
    expect(takeBackCall(calls, film("pears"))).toBe(calls);
  });
});

describe("settleCall", () => {
  it("settles the open call with the rating given", () => {
    const calls = placeCall(NO_CALLS, film("kite"), 4, guess(3.5), MONDAY);
    const [call] = settleCall(calls, film("kite"), 4.5, TUESDAY);
    expect(call.settled).toEqual({ gave: 4.5, at: TUESDAY });
    expect(isSettled(call)).toBe(true);
  });

  it("settles once: a later rating of the same film changes nothing", () => {
    const calls = [settled("kite", 3.5, 4, 4.5)];
    expect(settleCall(calls, film("kite"), 1, WEDNESDAY)).toBe(calls);
  });

  it("does nothing for a film with no call", () => {
    expect(settleCall(NO_CALLS, film("kite"), 4, TUESDAY)).toBe(NO_CALLS);
  });
});

describe("closerOf", () => {
  it("is whoever is fewer half stars from the rating given", () => {
    expect(closerOf(settled("a", 3.5, 4.5, 4.5))).toBe("you");
    expect(closerOf(settled("a", 4, 2, 3.5))).toBe("site");
  });

  it("counts by distance, whichever side of the rating a guess is on", () => {
    // Half a star under beats a whole star over.
    expect(closerOf(settled("a", 3.5, 5, 4))).toBe("site");
    expect(closerOf(settled("a", 5, 3.5, 4))).toBe("you");
  });

  it("is a tie at equal distance: the same guess, or one each side", () => {
    expect(closerOf(settled("a", 4, 4, 4))).toBe("tie");
    expect(closerOf(settled("a", 3, 3, 4.5))).toBe("tie");
    expect(closerOf(settled("a", 3.5, 4.5, 4))).toBe("tie");
  });

  it("is a tie at the two ends of the scale", () => {
    expect(closerOf(settled("a", 0.5, 1.5, 1))).toBe("tie");
    expect(closerOf(settled("a", 5, 4, 4.5))).toBe("tie");
  });

  it("decides on a single half star", () => {
    expect(closerOf(settled("a", 0.5, 1, 1))).toBe("you");
    expect(closerOf(settled("a", 5, 4, 5))).toBe("site");
  });

  it("is nobody when the site made no guess", () => {
    expect(closerOf(settled("a", null, 4, 4))).toBeNull();
  });
});

describe("recordOf", () => {
  const calls: Call[] = [
    settled("site wins", 4, 2, 3.5, "2026-12-01T10:00:00.000Z"),
    settled("you win", 3, 4.5, 4.5, "2026-12-03T10:00:00.000Z"),
    settled("tie", 3.5, 4.5, 4, "2026-12-02T10:00:00.000Z"),
    settled("not scored", null, 1, 5, "2026-12-04T10:00:00.000Z"),
    { film: film("open older"), mine: 3, site: guess(3), madeAt: MONDAY },
    { film: film("open newer"), mine: 3, madeAt: TUESDAY },
  ];
  const record = recordOf(calls);

  it("counts who was closer, and the ties", () => {
    expect(record).toMatchObject({ site: 1, you: 1, ties: 1 });
    expect(scoreLine(record)).toBe("Halation 1, you 1, 1 tie");
  });

  it("averages each one's miss over the scored calls only", () => {
    // The site missed by 0.5, 1.5 and 0.5. The person missed by 1.5, 0 and 0.5. The call that was not scored is left out.
    expect(record.siteMiss).toBeCloseTo(2.5 / 3);
    expect(record.yourMiss).toBeCloseTo(2 / 3);
  });

  it("lists settled calls newest first, scored or not, and open calls newest first", () => {
    expect(record.settled.map((call) => call.film.filmId)).toEqual(["not scored", "you win", "tie", "site wins"]);
    expect(record.open.map((call) => call.film.filmId)).toEqual(["open newer", "open older"]);
  });

  it("has no average before anything is scored", () => {
    expect(recordOf([settled("not scored", null, 1, 5)])).toMatchObject({ site: 0, you: 0, ties: 0, siteMiss: null, yourMiss: null });
    expect(recordOf(NO_CALLS)).toEqual({ site: 0, you: 0, ties: 0, siteMiss: null, yourMiss: null, settled: [], open: [] });
  });

  it("writes the score with its plurals", () => {
    expect(scoreLine({ site: 7, you: 5, ties: 2 })).toBe("Halation 7, you 5, 2 ties");
    expect(scoreLine({ site: 0, you: 1, ties: 0 })).toBe("Halation 0, you 1, 0 ties");
  });
});

describe("settledLine", () => {
  it("states the three numbers and who was closer", () => {
    expect(settledLine(settled("a", 3.5, 5, 4))).toBe("You gave 4. Halation said 3.5, you said 5. Halation was closer.");
    expect(settledLine(settled("a", 3, 4.5, 4.5))).toBe("You gave 4.5. Halation said 3, you said 4.5. You were closer.");
    expect(settledLine(settled("a", 3.5, 4.5, 4))).toBe("You gave 4. Halation said 3.5, you said 4.5. A tie.");
  });

  it("says a call with no site guess is not scored", () => {
    expect(settledLine(settled("a", null, 4, 3))).toBe("You gave 3. You said 4. Halation had no guess, so it is not scored.");
  });
});

describe("parseCalls", () => {
  const good: Call = { film: film("kite"), mine: 4, site: guess(3.5), madeAt: MONDAY };

  it("reads back what was kept", () => {
    const calls = [good, settled("pears", null, 2, 2.5)];
    expect(parseCalls(JSON.stringify(calls))).toEqual(calls);
  });

  it("gives no calls for text that is not a list of calls", () => {
    for (const text of ["", "{not json", "null", "{}", '"calls"']) expect(parseCalls(text)).toBe(NO_CALLS);
  });

  it("drops an entry that is not a call and keeps the rest", () => {
    const bad = [
      { ...good, film: film("no rating"), mine: 4.3 },
      { ...good, film: film("too high"), mine: 5.5 },
      { ...good, film: film("bad guess"), site: { ...guess(3.5), value: 3.7 } },
      { ...good, film: film("bad source"), site: { ...guess(3.5), from: "elsewhere" } },
      { ...good, film: film("bad day"), madeAt: "yesterday" },
      { ...good, film: film("bad settle"), settled: { gave: 9, at: TUESDAY } },
      { ...good, film: { filmId: "", title: "No id" } },
      "a call",
    ];
    expect(parseCalls(JSON.stringify([...bad, good]))).toEqual([good]);
  });

  it("keeps the first call when a film is there twice", () => {
    expect(parseCalls(JSON.stringify([good, { ...good, mine: 1 }]))).toEqual([good]);
  });

  it("keeps no more than the record may hold", () => {
    const many = Array.from({ length: CALLS_MAX + 3 }, (_, index) => ({ ...good, film: film(`film-${index}`) }));
    expect(parseCalls(JSON.stringify(many))).toHaveLength(CALLS_MAX);
  });
});
