import { describe, expect, it } from "vitest";
import { changesBetween, nothingChanged } from "./changes";
import type { MyLog } from "./mine";

// Every film and log here is made up.
const log = (id: string, more: Partial<MyLog> = {}): MyLog => ({
  id,
  film: { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit", year: 2019 },
  watchedOn: "2026-03-01",
  text: "",
  loggedAt: "2026-12-22T10:00:00.000Z",
  ...more,
});

describe("changesBetween", () => {
  it("finds nothing between a list and itself", () => {
    const logs = [log("a"), log("b")];
    expect(nothingChanged(changesBetween(logs, logs))).toBe(true);
    // A new list of the very same logs is no change either.
    expect(nothingChanged(changesBetween(logs, [...logs]))).toBe(true);
    expect(nothingChanged(changesBetween([], []))).toBe(true);
  });

  it("finds a log that was added", () => {
    const a = log("a");
    const b = log("b");
    expect(changesBetween([a], [a, b])).toEqual({ added: [b], changed: [], removed: [] });
  });

  it("finds a log that was removed", () => {
    const a = log("a");
    const b = log("b");
    expect(changesBetween([a, b], [b])).toEqual({ added: [], changed: [], removed: ["a"] });
  });

  it("finds a log that is a different object under the same id, with how it was", () => {
    const a = log("a");
    const b = log("b");
    const rated = { ...a, rating: 4 };
    expect(changesBetween([a, b], [rated, b])).toEqual({ added: [], changed: [{ from: a, to: rated }], removed: [] });
  });

  it("finds all three in one step, whatever the order of the lists", () => {
    const a = log("a");
    const b = log("b");
    const c = log("c");
    const d = log("d");
    const changedB = { ...b, text: "Slow, and right to be." };
    const changes = changesBetween([a, b, c], [d, changedB, a]);
    expect(changes).toEqual({ added: [d], changed: [{ from: b, to: changedB }], removed: ["c"] });
    expect(nothingChanged(changes)).toBe(false);
  });

  it("takes an id that is in the new list twice only once", () => {
    const a = log("a");
    expect(changesBetween([], [a, { ...a, rating: 2 }])).toEqual({ added: [a], changed: [], removed: [] });
  });
});
