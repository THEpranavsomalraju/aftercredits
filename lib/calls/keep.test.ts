import { describe, expect, it, vi } from "vitest";
import { GUESS_MIN_RATINGS } from "@/lib/config";
import { filmKeyOf, type LogFilm, type MyLog } from "@/lib/logs/mine";
import type { KeptGrading } from "./grading-store";
import { ratedSignature } from "./grading-store";
import { ratedFilms } from "./guess";
import { bringRecordUpToDate, workOutGrading, type AskUsual, type KeepStores } from "./keep";
import { NO_ENTRIES, placeCall, type Entry } from "./model";

// These describe the record with the Your taste score shown. The tests of it hidden say so by name.
vi.mock("@/lib/config", async (original) => ({ ...(await original<typeof import("@/lib/config")>()), TASTE_SCORE_SHOWN: true }));

const TUESDAY = "2026-12-22T10:00:00.000Z";
const WEDNESDAY = "2026-12-23T10:00:00.000Z";

const film = (filmId: string): LogFilm => ({ filmId, title: filmId });

let nextLog = 0;
function log(filmId: string, rating: number | undefined, more: Partial<MyLog> = {}): MyLog {
  nextLog += 1;
  return { id: `log-${nextLog}`, film: film(filmId), text: "", watchedOn: "2026-12-01", loggedAt: TUESDAY, ...(rating !== undefined && { rating }), ...more };
}

/** A store that keeps its value in memory. */
function memory<Value>(start: Value) {
  let value = start;
  return { read: () => value, write: vi.fn((next: Value) => void (value = next)), subscribe: () => () => {}, isReady: () => true, ready: async () => {} };
}

/** A server where every film usually gets `usuals[filmId]`, and films not named have no usual rating. */
function server(usuals: Record<string, number>) {
  return vi.fn<AskUsual>(async (films) =>
    films.flatMap((one) => (usuals[one.filmId] === undefined ? [] : [{ key: filmKeyOf(one), usual: { value: usuals[one.filmId], from: "everyone" as const } }])),
  );
}

function stores(usuals: Record<string, number>, entries: Entry[] = NO_ENTRIES, grading: KeptGrading | null = null) {
  return { record: memory(entries), grading: memory(grading), ask: server(usuals) } satisfies KeepStores;
}

// Five films rated a star over what they usually get. With the doubt of 5, that is a lift of 0.5.
const five = ["a", "b", "c", "d", "e"].slice(0, GUESS_MIN_RATINGS).map((id) => log(id, 4));
const usuals = { a: 3, b: 3, c: 3, d: 3, e: 3, kite: 3.6, pears: 2 };

describe("workOutGrading", () => {
  it("asks nothing with no rated films", async () => {
    const ask = server({});
    expect(await workOutGrading([], ask)).toEqual({ lift: 0, ratings: 0, leftOut: 0 });
    expect(ask).not.toHaveBeenCalled();
  });

  it("counts the films with a usual rating and says how many it left out", async () => {
    const grading = await workOutGrading(ratedFilms([...five, log("obscure", 5)]), server(usuals));
    expect(grading).toEqual({ lift: 0.5, ratings: 5, leftOut: 1 });
  });

  it("is null when the server cannot be asked", async () => {
    const ask = vi.fn<AskUsual>(async () => {
      throw new Error("offline");
    });
    expect(await workOutGrading(ratedFilms(five), ask)).toBeNull();
  });
});

describe("bringRecordUpToDate with the Your taste score hidden", () => {
  it("keeps no guess beside a rating made here, and asks the server nothing", async () => {
    const s = stores(usuals);
    await bringRecordUpToDate(five, [...five, log("kite", 5)], WEDNESDAY, s, false);
    expect(s.record.read()).toBe(NO_ENTRIES);
    expect(s.ask).not.toHaveBeenCalled();
  });

  it("still settles an open call with the rating the person gave", async () => {
    const open = placeCall(NO_ENTRIES, film("kite"), 4, null, TUESDAY);
    const s = stores(usuals, open);
    await bringRecordUpToDate(five, [...five, log("kite", 5)], WEDNESDAY, s, false);
    expect(s.record.read()).toEqual([{ film: film("kite"), mine: 4, madeAt: TUESDAY, settled: { gave: 5, at: WEDNESDAY } }]);
    expect(s.ask).not.toHaveBeenCalled();
  });
});

describe("bringRecordUpToDate", () => {
  it("keeps the site's guess beside a rating made here", async () => {
    const s = stores(usuals);
    await bringRecordUpToDate(five, [...five, log("kite", 5)], WEDNESDAY, s);
    expect(s.record.read()).toEqual([
      { film: film("kite"), site: { value: 4.1, usual: 3.6, from: "everyone" }, madeAt: WEDNESDAY, settled: { gave: 5, at: WEDNESDAY } },
    ]);
  });

  it("works the guess out from the ratings as they were before, so a film never informs its own guess", async () => {
    const s = stores(usuals);
    // Rating the film 0.5 would pull the lift down if it counted. The guess is still 3.6 + 0.5.
    await bringRecordUpToDate(five, [...five, log("kite", 0.5)], WEDNESDAY, s);
    expect(s.record.read()[0].site?.value).toBe(4.1);
    // The films the lift came from were asked about. The new one was asked about on its own.
    expect(s.ask.mock.calls.map(([films]) => films.map((one) => one.filmId))).toEqual([["a", "b", "c", "d", "e"], ["kite"]]);
  });

  it("uses the grading kept for the ratings as they were before, and asks only about the new film", async () => {
    const keptGrading = { signature: ratedSignature(ratedFilms(five)), lift: -1, ratings: 5, leftOut: 0 };
    const s = stores(usuals, NO_ENTRIES, keptGrading);
    await bringRecordUpToDate(five, [...five, log("kite", 5)], WEDNESDAY, s);
    expect(s.record.read()[0].site?.value).toBe(2.6);
    expect(s.ask).toHaveBeenCalledTimes(1);
  });

  it("keeps nothing and asks nothing about the film while the person has too few ratings", async () => {
    const four = five.slice(0, GUESS_MIN_RATINGS - 1);
    const s = stores(usuals);
    await bringRecordUpToDate(four, [...four, log("kite", 5)], WEDNESDAY, s);
    expect(s.record.read()).toBe(NO_ENTRIES);
    expect(s.ask).toHaveBeenCalledTimes(1);
    expect(s.record.write).not.toHaveBeenCalled();
  });

  it("keeps nothing for a film with no usual rating", async () => {
    const s = stores(usuals);
    await bringRecordUpToDate(five, [...five, log("obscure", 5)], WEDNESDAY, s);
    expect(s.record.read()).toBe(NO_ENTRIES);
  });

  it("does not back-fill guesses for ratings that came in a file, and asks the server nothing", async () => {
    const fromFile = ["kite", "pears", "f", "g", "h", "i"].map((id) => log(id, 4, { importId: "file-1" }));
    const s = stores(usuals);
    await bringRecordUpToDate(five, [...five, ...fromFile], WEDNESDAY, s);
    expect(s.record.read()).toBe(NO_ENTRIES);
    expect(s.ask).not.toHaveBeenCalled();
  });

  it("settles an open call from a rating that came in a file", async () => {
    const open = placeCall(NO_ENTRIES, film("kite"), 4, { value: 3.9, usual: 3.6, from: "everyone" }, TUESDAY);
    const s = stores(usuals, open);
    await bringRecordUpToDate(five, [...five, log("kite", 2, { importId: "file-1" })], WEDNESDAY, s);
    expect(s.record.read()).toEqual([{ ...open[0], settled: { gave: 2, at: WEDNESDAY } }]);
    expect(s.ask).not.toHaveBeenCalled();
  });

  it("settles a call with the guess frozen when it was made, not a new one", async () => {
    const open = placeCall(NO_ENTRIES, film("kite"), 4, { value: 2.2, usual: 2, from: "everyone" }, TUESDAY);
    const s = stores(usuals, open);
    await bringRecordUpToDate(five, [...five, log("kite", 5)], WEDNESDAY, s);
    expect(s.record.read()).toEqual([{ ...open[0], settled: { gave: 5, at: WEDNESDAY } }]);
    expect(s.ask).not.toHaveBeenCalled();
  });

  it("changes nothing when run again, or with nothing new", async () => {
    const s = stores(usuals);
    const after = [...five, log("kite", 5)];
    await bringRecordUpToDate(five, after, WEDNESDAY, s);
    const first = s.record.read();
    await bringRecordUpToDate(five, after, "2026-12-24T10:00:00.000Z", s);
    await bringRecordUpToDate(after, after, "2026-12-24T10:00:00.000Z", s);
    expect(s.record.read()).toBe(first);
    expect(s.record.write).toHaveBeenCalledTimes(1);
  });

  it("keeps several films rated in one step, each from the same ratings before", async () => {
    const s = stores(usuals);
    await bringRecordUpToDate(five, [...five, log("kite", 5), log("pears", 1)], WEDNESDAY, s);
    expect(s.record.read().map((entry) => [entry.film.filmId, entry.site?.value]).sort()).toEqual([["kite", 4.1], ["pears", 2.5]]);
  });

  it("keeps nothing when the server cannot be asked, and does not throw", async () => {
    const s = { ...stores(usuals), ask: vi.fn<AskUsual>(async () => Promise.reject(new Error("offline"))) };
    await bringRecordUpToDate(five, [...five, log("kite", 5)], WEDNESDAY, s);
    expect(s.record.read()).toBe(NO_ENTRIES);
  });
});
