import { describe, expect, it } from "vitest";
import { changesBetween, countChanges, nothingChanged, stillToMake, withAccountIds, withChanges, type LogChanges } from "./changes";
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

const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const changes = (more: Partial<LogChanges>): LogChanges => ({ added: [], changed: [], removed: [], ...more });

describe("withChanges", () => {
  it("removes, changes and adds, and counts each", () => {
    const [a, b, c] = [log("a"), log("b"), log("c")];
    const b2 = { ...b, rating: 5 };
    const made = changes({ added: [c], changed: [{ from: b, to: b2 }], removed: ["a"] });
    expect(withChanges([a, b], made)).toEqual([b2, c]);
    expect(countChanges(made)).toBe(3);
  });

  it("is the same as making the changes once when they are made twice", () => {
    const [a, b] = [log("a"), log("b")];
    const made = changes({ added: [b], removed: ["zzz"] });
    const once = withChanges([a], made);
    expect(once).toEqual([a, b]);
    // The very same list, so a store that is handed it sends nothing.
    expect(withChanges(once, made)).toBe(once);
  });

  it("undoes exactly what changesBetween found", () => {
    const before = [log("a"), log("b"), log("c")];
    const after = [before[0], { ...before[1], text: "Changed." }, log("d")];
    expect(withChanges(before, changesBetween(before, after))).toEqual(after);
  });
});

describe("stillToMake", () => {
  const differs = (now: MyLog, to: MyLog) => now.rating !== to.rating;

  it("drops what the account turned out to hold already, and keeps the rest", () => {
    const [a, b, c] = [log("a"), log("b"), log("c")];
    const notSaved = changes({ added: [b, c], changed: [{ from: a, to: { ...a, rating: 2 } }], removed: ["a", "gone"] });
    // The account as read again: b was saved though its answer was lost, c was not, and "gone" is gone.
    expect(stillToMake(notSaved, [a, b], differs)).toEqual({ left: changes({ added: [c], changed: notSaved.changed, removed: ["a"] }), gone: 0 });
  });

  it("leaves nothing when the account holds it all", () => {
    const { left, gone } = stillToMake(changes({ added: [log("b")], removed: ["a"] }), [log("b")], differs);
    expect(countChanges(left)).toBe(0);
    expect(gone).toBe(0);
  });

  it("does not keep a change the account already shows, whose answer was lost", () => {
    const a = log("a", { rating: 4 });
    const change = { from: a, to: { ...a, rating: 2 } };
    // The account, read again, says 2: the change was saved.
    expect(stillToMake(changes({ changed: [change] }), [log("a", { rating: 2 })], differs)).toEqual({ left: changes({}), gone: 0 });
    // It still says 4: the change is still to make, from the log as the account holds it.
    const now = log("a", { rating: 4, text: "As the account has it." });
    expect(stillToMake(changes({ changed: [change] }), [now], differs)).toEqual({ left: changes({ changed: [{ from: now, to: change.to }] }), gone: 0 });
  });

  it("counts a change to a log that is gone, which no try can make, and does not call it left or saved", () => {
    const a = log("a", { rating: 4 });
    expect(stillToMake(changes({ changed: [{ from: a, to: { ...a, rating: 2 } }] }), [], differs)).toEqual({ left: changes({}), gone: 1 });
  });
});

describe("withAccountIds", () => {
  it("hands back the same list when every new log has an id the account can take", () => {
    const before = [log("kept-1")];
    const after = [...before, log(UUID(2))];
    expect(withAccountIds(before, after, () => UUID(99))).toBe(after);
    expect(withAccountIds(before, before, () => UUID(99))).toBe(before);
  });

  it("gives a new id to a new log whose id is of another kind, and to one in capitals, and touches nothing else", () => {
    const before = [log("kept-1"), log(UUID(1))];
    const after = [...before, log("kept-27205", { rating: 4 }), log(UUID(3).replace("4000", "4ABC")), log(UUID(4))];
    let made = 10;
    const fitted = withAccountIds(before, after, () => UUID(made++));
    expect(fitted.map((one) => one.id)).toEqual(["kept-1", UUID(1), UUID(10), UUID(11), UUID(4)]);
    expect(fitted[2]).toEqual({ ...after[2], id: UUID(10) });
    // A log that was there before is the very same object, so it is not sent as a change.
    expect(fitted[0]).toBe(before[0]);
    expect(fitted[4]).toBe(after[4]);
  });
});
