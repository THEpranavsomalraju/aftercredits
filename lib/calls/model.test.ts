import { describe, expect, it, vi } from "vitest";
import { CALL_CLOSE_STARS, CALL_FAR_STARS, RECORD_LAST_FILMS, RECORD_MAX, RECORD_MIN_GUESSES } from "@/lib/config";
import type { LogFilm, MyLog } from "@/lib/logs/mine";
import {
  accuracyLine,
  accuracyOf,
  callLine,
  callsOf,
  closerCountLine,
  closerOf,
  findEntry,
  isRecordFull,
  isSettled,
  CALL_IS,
  CALL_IS_CHECKED,
  keptLine,
  missOf,
  newlyRatedHere,
  NO_ENTRIES,
  parseRecord,
  placeCall,
  recordGuess,
  recordOpening,
  resultLine,
  settleCall,
  settleFromLogs,
  surprisesOf,
  takeBackCall,
  type Entry,
  type FrozenGuess,
  type Settled,
} from "./model";

// These describe the record with the Your taste score shown. The tests of it hidden say so by name.
vi.mock("@/lib/config", async (original) => ({ ...(await original<typeof import("@/lib/config")>()), TASTE_SCORE_SHOWN: true }));

const MONDAY = "2026-12-21T10:00:00.000Z";
const TUESDAY = "2026-12-22T10:00:00.000Z";
const WEDNESDAY = "2026-12-23T10:00:00.000Z";

const film = (filmId: string): LogFilm => ({ filmId, title: filmId });
const guess = (value: number): FrozenGuess => ({ value, usual: value, from: "everyone" });

/** A guess the site kept on its own, with the rating that answered it. */
function kept(filmId: string, site: number, gave: number, at = TUESDAY): Entry & Settled {
  return { film: film(filmId), site: guess(site), madeAt: at, settled: { gave, at } };
}

/** A settled call: what the site said, what the person said, what they gave. */
function called(filmId: string, site: number | null, mine: number, gave: number, at = TUESDAY): Entry & Settled {
  return { film: film(filmId), mine, ...(site !== null && { site: guess(site) }), madeAt: MONDAY, settled: { gave, at } };
}

let nextLog = 0;
function log(filmId: string, rating: number | undefined, more: Partial<MyLog> = {}): MyLog {
  nextLog += 1;
  return { id: `log-${nextLog}`, film: film(filmId), text: "", watchedOn: "2026-12-22", loggedAt: TUESDAY, ...(rating !== undefined && { rating }), ...more };
}

/** A minute later for each step, so entries have an order in time. */
const minute = (n: number) => `2026-12-22T10:${String(n).padStart(2, "0")}:00.000Z`;

describe("placeCall", () => {
  it("makes a call with the site's guess frozen beside it", () => {
    expect(placeCall(NO_ENTRIES, film("kite"), 4, guess(3.5), MONDAY)).toEqual([{ film: film("kite"), mine: 4, site: guess(3.5), madeAt: MONDAY }]);
  });

  it("keeps a call the site had no guess for, with no guess beside it", () => {
    expect(placeCall(NO_ENTRIES, film("kite"), 4, null, MONDAY)).toEqual([{ film: film("kite"), mine: 4, madeAt: MONDAY }]);
  });

  it("changes the person's call and nothing else: the guess and the day stay", () => {
    const first = placeCall(NO_ENTRIES, film("kite"), 4, guess(3.5), MONDAY);
    expect(placeCall(first, film("kite"), 2.5, guess(1), TUESDAY)).toEqual([{ film: film("kite"), mine: 2.5, site: guess(3.5), madeAt: MONDAY }]);
  });

  it("does not give a guess to a call that was made without one", () => {
    const first = placeCall(NO_ENTRIES, film("kite"), 4, null, MONDAY);
    expect(placeCall(first, film("kite"), 3, guess(3.5), TUESDAY)[0].site).toBeUndefined();
  });

  it("keeps one entry per film, however the film is named", () => {
    const first = placeCall(NO_ENTRIES, { filmId: "static", tmdbId: 77, title: "Memento" }, 4, null, MONDAY);
    const again = placeCall(first, { filmId: "tmdb-77", tmdbId: 77, title: "Memento" }, 3, null, TUESDAY);
    expect(again).toHaveLength(1);
    expect(again[0].mine).toBe(3);
  });

  it("gives the same list back when nothing changes", () => {
    const first = placeCall(NO_ENTRIES, film("kite"), 4, null, MONDAY);
    expect(placeCall(first, film("kite"), 4, null, TUESDAY)).toBe(first);
  });

  it("takes no call on a film whose guess is already answered", () => {
    const entries = [kept("kite", 3.5, 4), called("pears", 3, 4, 4)];
    expect(placeCall(entries, film("kite"), 1, guess(2), WEDNESDAY)).toBe(entries);
    expect(placeCall(entries, film("pears"), 1, guess(2), WEDNESDAY)).toBe(entries);
  });
});

describe("a full record", () => {
  const openCalls = Array.from({ length: RECORD_MAX }, (_, i) => placeCall(NO_ENTRIES, film(`open-${i}`), 3, null, MONDAY)[0]);

  it("drops its oldest settled entry to make room", () => {
    const entries = [...openCalls.slice(2), kept("old", 3, 4, minute(1)), kept("newer", 3, 4, minute(2))];
    expect(isRecordFull(entries)).toBe(false);

    const withCall = placeCall(entries, film("kite"), 4, null, WEDNESDAY);
    expect(withCall).toHaveLength(RECORD_MAX);
    expect(findEntry(withCall, film("old"))).toBeUndefined();
    expect(findEntry(withCall, film("newer"))).toBeDefined();
    expect(findEntry(withCall, film("kite"))).toBeDefined();

    const withGuess = recordGuess(entries, film("kite"), guess(4), 4, WEDNESDAY);
    expect(withGuess).toHaveLength(RECORD_MAX);
    expect(findEntry(withGuess, film("old"))).toBeUndefined();
  });

  it("takes nothing more when all of it is open calls, which are never dropped", () => {
    expect(isRecordFull(openCalls)).toBe(true);
    expect(placeCall(openCalls, film("kite"), 4, null, WEDNESDAY)).toBe(openCalls);
    expect(recordGuess(openCalls, film("kite"), guess(4), 4, WEDNESDAY)).toBe(openCalls);
    expect(isRecordFull(openCalls.slice(1))).toBe(false);
  });
});

describe("takeBackCall", () => {
  it("removes an open call", () => {
    const entries = placeCall(NO_ENTRIES, film("kite"), 4, null, MONDAY);
    expect(takeBackCall(entries, film("kite"))).toEqual([]);
  });

  it("leaves a settled entry, and a film with none", () => {
    const entries = [called("kite", 3.5, 4, 4), kept("pears", 3, 4)];
    expect(takeBackCall(entries, film("kite"))).toBe(entries);
    expect(takeBackCall(entries, film("pears"))).toBe(entries);
    expect(takeBackCall(entries, film("orbit"))).toBe(entries);
  });
});

describe("settleCall and settleFromLogs", () => {
  const open = placeCall(NO_ENTRIES, film("kite"), 4, guess(3.5), MONDAY);

  it("settles an open call once, with the rating and the time", () => {
    const settled = settleCall(open, film("kite"), 4.5, TUESDAY);
    expect(settled[0].settled).toEqual({ gave: 4.5, at: TUESDAY });
    expect(settleCall(settled, film("kite"), 1, WEDNESDAY)).toBe(settled);
    expect(settleCall(open, film("pears"), 1, WEDNESDAY)).toBe(open);
  });

  it("settles from a rated log of the film, however it got there", () => {
    expect(settleFromLogs(open, [log("kite", 4.5)], TUESDAY)[0].settled).toEqual({ gave: 4.5, at: TUESDAY });
    expect(settleFromLogs(open, [log("kite", 2, { importId: "file-1" })], TUESDAY)[0].settled).toEqual({ gave: 2, at: TUESDAY });
  });

  it("gives the same list back with nothing to settle", () => {
    expect(settleFromLogs(open, [], TUESDAY)).toBe(open);
    expect(settleFromLogs(open, [log("pears", 4)], TUESDAY)).toBe(open);
    // A log with no rating, such as a film not finished, answers nothing.
    expect(settleFromLogs(open, [log("kite", undefined)], TUESDAY)).toBe(open);
    const settled = settleFromLogs(open, [log("kite", 4.5)], TUESDAY);
    expect(settleFromLogs(settled, [log("kite", 1)], WEDNESDAY)).toBe(settled);
  });

  it("uses the rating made here over one from a file", () => {
    const logs = [log("kite", 2, { importId: "file-1", watchedOn: "2026-12-23" }), log("kite", 4.5, { watchedOn: "2026-12-01" })];
    expect(settleFromLogs(open, logs, TUESDAY)[0].settled?.gave).toBe(4.5);
  });
});

describe("newlyRatedHere", () => {
  it("finds a film given its first rating on this site", () => {
    const before = [log("pears", 3)];
    expect(newlyRatedHere(before, [...before, log("kite", 4.5)])).toEqual([{ film: film("kite"), gave: 4.5 }]);
  });

  it("finds nothing when nothing changed, or a log has no rating", () => {
    const before = [log("pears", 3)];
    expect(newlyRatedHere(before, before)).toEqual([]);
    expect(newlyRatedHere(before, [...before, log("kite", undefined)])).toEqual([]);
  });

  it("does not count a second rating of a film already rated", () => {
    const before = [log("pears", 3)];
    expect(newlyRatedHere(before, [...before, log("pears", 5)])).toEqual([]);
  });

  it("counts a rating of a film that was only logged without one", () => {
    const before = [log("kite", undefined)];
    expect(newlyRatedHere(before, [...before, log("kite", 4)])).toEqual([{ film: film("kite"), gave: 4 }]);
  });

  it("leaves out every rating that came in a file", () => {
    const fromFile = [log("orbit", 4, { importId: "file-1" }), log("swans", 2, { importId: "file-1" })];
    expect(newlyRatedHere([], fromFile)).toEqual([]);
    expect(newlyRatedHere([], [...fromFile, log("kite", 5)])).toEqual([{ film: film("kite"), gave: 5 }]);
  });

  it("leaves out a film rated here and by a file in the same step", () => {
    expect(newlyRatedHere([], [log("kite", 5), log("kite", 3, { importId: "file-1" })])).toEqual([]);
  });

  it("does not count a film a file rated earlier under its other name", () => {
    const before = [log("static", 4, { importId: "file-1", film: { filmId: "static", title: "Memento" } })];
    const after = [...before, log("static", 5, { film: { filmId: "static", tmdbId: 77, title: "Memento" } })];
    expect(newlyRatedHere(before, after)).toEqual([]);
  });

  it("gives a film logged twice in one step once, with its newest rating", () => {
    const after = [log("kite", 3, { watchedOn: "2026-12-01" }), log("kite", 4.5, { watchedOn: "2026-12-20" })];
    expect(newlyRatedHere([], after)).toEqual([{ film: film("kite"), gave: 4.5 }]);
  });
});

describe("recordGuess", () => {
  it("keeps the guess beside the rating, settled at once", () => {
    expect(recordGuess(NO_ENTRIES, film("kite"), guess(4.3), 4, TUESDAY)).toEqual([
      { film: film("kite"), site: guess(4.3), madeAt: TUESDAY, settled: { gave: 4, at: TUESDAY } },
    ]);
  });

  it("leaves a film that already has an entry: a call, or an earlier guess", () => {
    const open = placeCall(NO_ENTRIES, film("kite"), 4, guess(3.5), MONDAY);
    expect(recordGuess(open, film("kite"), guess(4.3), 4, TUESDAY)).toBe(open);
    const first = recordGuess(NO_ENTRIES, film("kite"), guess(4.3), 4, TUESDAY);
    expect(recordGuess(first, film("kite"), guess(2), 1, WEDNESDAY)).toBe(first);
  });
});

describe("missOf", () => {
  it("is the distance in stars, above or below, exact to a tenth", () => {
    expect(missOf(4.3, 4)).toBe(0.3);
    expect(missOf(3.7, 4)).toBe(0.3);
    expect(missOf(4, 4)).toBe(0);
    expect(missOf(0.5, 5)).toBe(4.5);
  });
});

describe("accuracyOf and accuracyLine", () => {
  it("has nothing to say with no answered guess", () => {
    expect(accuracyOf(NO_ENTRIES)).toEqual({ films: 0, averageMiss: null });
    expect(accuracyLine(accuracyOf(NO_ENTRIES))).toBe("");
  });

  it("averages the miss, above and below alike", () => {
    const entries = [kept("a", 4.3, 4), kept("b", 3.5, 4), kept("c", 2, 2)];
    const accuracy = accuracyOf(entries);
    expect(accuracy.films).toBe(3);
    expect(accuracy.averageMiss).toBeCloseTo(0.8 / 3);
  });

  it("counts a settled call the site guessed on, and no entry without a guess or a rating", () => {
    const entries = [
      called("a", 3, 5, 4),
      called("no-guess", null, 5, 1),
      placeCall(NO_ENTRIES, film("open"), 4, guess(1), MONDAY)[0],
    ];
    expect(accuracyOf(entries)).toEqual({ films: 1, averageMiss: 1 });
  });

  it("says nothing under the minimum, and the count at it", () => {
    const some = (n: number) => Array.from({ length: n }, (_, i) => kept(`f${i}`, 3.6, 4, minute(i)));
    expect(accuracyLine(accuracyOf(some(RECORD_MIN_GUESSES - 1)))).toBe("");
    expect(accuracyLine(accuracyOf(some(RECORD_MIN_GUESSES)))).toBe(`Off by 0.4 stars on average over ${RECORD_MIN_GUESSES} films.`);
  });

  it("is over the newest films only once there are more than it reads", () => {
    // The oldest ten were off by 4 stars. They are too old to count.
    const old = Array.from({ length: 10 }, (_, i) => kept(`old${i}`, 1, 5, `2026-11-01T10:${String(i).padStart(2, "0")}:00.000Z`));
    const recent = Array.from({ length: RECORD_LAST_FILMS }, (_, i) => kept(`f${i}`, 3.5, 4, `2026-12-22T${String(10 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00.000Z`));
    const accuracy = accuracyOf([...old, ...recent]);
    expect(accuracy).toEqual({ films: RECORD_LAST_FILMS, averageMiss: 0.5 });
    expect(accuracyLine(accuracy)).toBe(`Off by 0.5 stars on average over your last ${RECORD_LAST_FILMS} films.`);
  });

  it("shows a whole average with its decimal", () => {
    const entries = Array.from({ length: RECORD_MIN_GUESSES }, (_, i) => kept(`f${i}`, 3, 4, minute(i)));
    expect(accuracyLine(accuracyOf(entries))).toBe(`Off by 1.0 stars on average over ${RECORD_MIN_GUESSES} films.`);
  });
});

describe("surprisesOf", () => {
  const titles = (entries: Entry[]) => entries.map((entry) => entry.film.title);

  it("puts the films liked more than expected first, then the ones liked less, each biggest gap first", () => {
    const entries = [
      kept("less-2", 4.5, 2.5),
      kept("more-1.5", 3, 4.5),
      kept("less-3", 4, 1),
      kept("more-2", 3, 5),
    ];
    expect(titles(surprisesOf(entries, 8))).toEqual(["more-2", "more-1.5", "less-3", "less-2"]);
  });

  it("leaves out a gap under one star, and keeps one of exactly a star", () => {
    const entries = [kept("close", 3.6, 4.5), kept("exact", 3.5, 4.5), kept("spot-on", 4, 4)];
    expect(titles(surprisesOf(entries, 8))).toEqual(["exact"]);
  });

  it("gives fewer than the limit when there are fewer, and none from none", () => {
    expect(surprisesOf([kept("a", 3, 5)], 8)).toHaveLength(1);
    expect(surprisesOf(NO_ENTRIES, 8)).toEqual([]);
    expect(surprisesOf([kept("a", 3, 5)], 0)).toEqual([]);
  });

  it("keeps the biggest gaps of both directions when there are more than the limit", () => {
    const entries = [kept("more-1", 3, 4), kept("less-3", 4.5, 1.5), kept("more-2", 3, 5), kept("less-1", 4, 3)];
    expect(titles(surprisesOf(entries, 2))).toEqual(["more-2", "less-3"]);
  });

  it("puts equal gaps newest first, and cuts the older one at the limit", () => {
    const entries = [kept("older", 3, 5, minute(1)), kept("newer", 2.5, 4.5, minute(2)), kept("oldest", 3, 5, minute(0))];
    expect(titles(surprisesOf(entries, 8))).toEqual(["newer", "older", "oldest"]);
    expect(titles(surprisesOf(entries, 2))).toEqual(["newer", "older"]);
  });

  it("can be all one direction", () => {
    expect(titles(surprisesOf([kept("a", 4, 2), kept("b", 4.5, 1.5)], 8))).toEqual(["b", "a"]);
  });

  it("counts a settled call the site guessed on, and no open call or call without a guess", () => {
    const entries = [called("called", 3, 3, 5), called("no-guess", null, 1, 5), placeCall(NO_ENTRIES, film("open"), 5, guess(1), MONDAY)[0]];
    expect(titles(surprisesOf(entries, 8))).toEqual(["called"]);
  });
});

describe("closerOf", () => {
  it("is whoever was the smaller distance from the rating, above or below", () => {
    expect(closerOf(called("a", 3.6, 4.5, 4))).toBe("site");
    expect(closerOf(called("a", 3.2, 4.5, 4))).toBe("you");
    expect(closerOf(called("a", 4.6, 4, 4))).toBe("you");
  });

  it("is a tie at the same distance, on either side", () => {
    expect(closerOf(called("a", 4.5, 3.5, 4))).toBe("tie");
    expect(closerOf(called("a", 4, 4, 4))).toBe("tie");
    // 4.3 - 4 and 4 - 3.7 are not equal as floating point numbers. They are as tenths.
    expect(closerOf({ ...called("a", 4.3, 3.5, 4), mine: 3.5, site: guess(4.3), settled: { gave: 4, at: TUESDAY } })).toBe("site");
  });

  it("is nobody when the site had no guess, or the person made no call", () => {
    expect(closerOf(called("a", null, 4, 4))).toBeNull();
    expect(closerOf(kept("a", 4, 4))).toBeNull();
  });
});

describe("callsOf and closerCountLine", () => {
  it("has no calls in a record of kept guesses only", () => {
    const calls = callsOf([kept("a", 3, 4)]);
    expect(calls.calls).toEqual([]);
    expect(closerCountLine(calls)).toBe("");
  });

  it("counts who was closer over settled calls the site guessed on", () => {
    const entries = [
      called("site-1", 3.9, 3, 4),
      called("site-2", 4, 2, 4),
      called("you-1", 3, 4, 4),
      called("tie-1", 3.5, 4.5, 4),
      called("no-guess", null, 4, 4),
      kept("kept", 3, 4),
    ];
    const calls = callsOf(entries);
    expect(calls).toMatchObject({ site: 2, you: 1, ties: 1 });
    expect(closerCountLine(calls)).toBe("Closer: Halation 2, you 1, 1 tie");
    expect(closerCountLine({ site: 7, you: 5, ties: 2 })).toBe("Closer: Halation 7, you 5, 2 ties");
    expect(closerCountLine({ site: 1, you: 0, ties: 0 })).toBe("Closer: Halation 1, you 0, 0 ties");
  });

  it("lists open calls first, then settled ones, each newest first", () => {
    const entries = [
      called("settled-old", 3, 4, 4, minute(1)),
      placeCall(NO_ENTRIES, film("open-old"), 4, null, MONDAY)[0],
      called("settled-new", 3, 4, 4, minute(2)),
      placeCall(NO_ENTRIES, film("open-new"), 4, null, TUESDAY)[0],
    ];
    expect(callsOf(entries).calls.map((call) => call.film.title)).toEqual(["open-new", "open-old", "settled-new", "settled-old"]);
  });

  it("says nothing of who was closer while every call is open", () => {
    expect(closerCountLine(callsOf(placeCall(NO_ENTRIES, film("kite"), 4, guess(3), MONDAY)))).toBe("");
  });
});

describe("resultLine", () => {
  it("is one plain line when the person made no call", () => {
    expect(resultLine(kept("a", 4.3, 4))).toBe("Halation guessed 4.3. You gave 4.");
    expect(resultLine(kept("a", 4, 4.5))).toBe("Halation guessed 4.0. You gave 4.5.");
  });

  it("says who was closer when they did", () => {
    expect(resultLine(called("a", 3.6, 4.5, 4))).toBe("You gave 4. Halation said 3.6, you said 4.5. Halation was closer.");
    expect(resultLine(called("a", 3, 4, 4))).toBe("You gave 4. Halation said 3.0, you said 4. You were closer.");
    expect(resultLine(called("a", 3.5, 4.5, 4))).toBe("You gave 4. Halation said 3.5, you said 4.5. A tie.");
  });

  it("says so when the site had no guess for a call", () => {
    expect(resultLine(called("a", null, 4, 3))).toBe("You gave 3. You said 4. Halation had no guess.");
  });
});

describe("callLine", () => {
  it.each([
    // said, gave, the gap in stars, the line
    [4, 4, 0, "Called it. 4."],
    [0.5, 0.5, 0, "Called it. 0.5."],
    [4, 4.5, 0.5, "Half a star out. You said 4, gave 4.5."],
    [4, 3.5, -0.5, "Half a star out. You said 4, gave 3.5."],
    [3, 4, 1, "Better than you expected. You said 3, gave 4."],
    [3, 4.5, 1.5, "Better than you expected. You said 3, gave 4.5."],
    [3, 5, 2, "You didn’t see that coming. You said 3, gave 5."],
    [0.5, 5, 4.5, "You didn’t see that coming. You said 0.5, gave 5."],
    [4, 3, -1, "Not what you hoped. You said 4, gave 3."],
    [4, 2.5, -1.5, "Not what you hoped. You said 4, gave 2.5."],
    [4, 2, -2, "That one let you down. You said 4, gave 2."],
    [5, 0.5, -4.5, "That one let you down. You said 5, gave 0.5."],
  ])("said %s, gave %s (%s stars)", (said, gave, gap, line) => {
    expect(gave - said).toBe(gap);
    expect(callLine(said, gave)).toBe(line);
  });

  it("says half a star and has a line for every gap, which holds only with these two distances", () => {
    expect(CALL_CLOSE_STARS).toBe(0.5);
    expect(CALL_FAR_STARS).toBe(2);
  });
});

describe("keptLine", () => {
  it("leaves the guess to the number above it", () => {
    expect(keptLine(kept("a", 4.3, 4))).toBe("You gave 4.");
    expect(keptLine(called("a", 3.6, 4.5, 4))).toBe("Half a star out. You said 4.5, gave 4. Halation was closer.");
    expect(keptLine(called("a", 3.5, 4.5, 4))).toBe("Half a star out. You said 4.5, gave 4. A tie.");
    expect(keptLine(called("a", null, 4, 3))).toBe("Not what you hoped. You said 4, gave 3. Halation had no guess.");
  });
});

describe("with the Your taste score hidden", () => {
  it("sets a call beside the rating given, and says nothing of the site's guess or who was closer", () => {
    for (const line of [keptLine, resultLine]) {
      expect(line(called("a", 3.6, 4.5, 4), false)).toBe("Half a star out. You said 4.5, gave 4.");
      expect(line(called("a", null, 4, 3), false)).toBe("Not what you hoped. You said 4, gave 3.");
    }
  });

  it("says a call landed in the same words in both places", () => {
    for (const line of [keptLine, resultLine]) {
      expect(line(called("a", 3.6, 4, 4), false)).toBe("Called it. 4.");
      expect(line(called("a", null, 3, 5), false)).toBe("You didn’t see that coming. You said 3, gave 5.");
    }
  });

  it("has nothing to say of a guess kept with no call", () => {
    expect(keptLine(kept("a", 4.3, 4), false)).toBe("");
    expect(resultLine(kept("a", 4.3, 4), false)).toBe("");
  });
});

describe("what a call is", () => {
  it("is said in one line by the button, and in one line after a call on what happens next", () => {
    expect(CALL_IS).toBe("The rating you expect to give, before you watch.");
    expect(CALL_IS_CHECKED).toBe("Checked against your rating when you log the film.");
  });

  it("opens the record with the same explanation, with the Your taste score hidden or shown", () => {
    expect(recordOpening(false)).toBe("A call is the rating you expect to give a film, before you watch. Yours are kept here, beside what you gave.");
    expect(recordOpening(true)).toBe(
      "Halation’s guesses of your ratings are kept here, beside what you gave. A call is the rating you expect to give a film, before you watch.",
    );
    // Without the site's side, nothing is said of a guess.
    expect(recordOpening(false)).not.toMatch(/guess|Halation/);
  });
});

describe("parseRecord", () => {
  const good = [kept("a", 4.3, 4), placeCall(NO_ENTRIES, film("kite"), 4, guess(3.5), MONDAY)[0], called("b", null, 3, 4)];

  it("reads back what was kept", () => {
    expect(parseRecord(JSON.stringify(good))).toEqual(good);
  });

  it("reads text that is not a list as nothing", () => {
    expect(parseRecord("{not json")).toBe(NO_ENTRIES);
    expect(parseRecord('{"film":1}')).toBe(NO_ENTRIES);
    expect(parseRecord("[]")).toBe(NO_ENTRIES);
  });

  it("drops an entry that is not one, and keeps the rest", () => {
    const stored = [
      good[0],
      { ...good[1], mine: 7 },
      { ...good[0], film: film("c"), site: { ...guess(4), value: 9 } },
      // Neither a call nor an answered guess.
      { film: film("d"), site: guess(4), madeAt: MONDAY },
      { film: film("e"), madeAt: MONDAY, settled: { gave: 4, at: TUESDAY } },
      "words",
    ];
    expect(parseRecord(JSON.stringify(stored))).toEqual([good[0]]);
  });

  it("keeps a film once", () => {
    expect(parseRecord(JSON.stringify([good[0], { ...good[0], settled: { gave: 1, at: WEDNESDAY } }]))).toEqual([good[0]]);
  });

  it("reads no more than the record holds", () => {
    const many = Array.from({ length: RECORD_MAX + 5 }, (_, i) => kept(`f${i}`, 3, 4));
    expect(parseRecord(JSON.stringify(many))).toHaveLength(RECORD_MAX);
  });

  it("tells settled from open", () => {
    const [answered, open] = parseRecord(JSON.stringify(good));
    expect(isSettled(answered)).toBe(true);
    expect(isSettled(open)).toBe(false);
  });
});
