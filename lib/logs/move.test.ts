import { describe, expect, it } from "vitest";
import type { MyLog } from "./mine";
import { logsToMove } from "./move";

// Every film and log here is made up.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orbit = { filmId: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019 };
const halogen = { filmId: "tmdb-555", tmdbId: 555, title: "Halogen", year: 2001 };
const log = (n: number, more: Partial<MyLog> = {}): MyLog => ({ id: id(n), film: orbit, watchedOn: "2026-03-01", rating: 4, text: "", loggedAt: "2025-06-01T10:00:00.000Z", ...more });

/** New ids, counted from 900, so a test can tell a new one from a kept one. */
function ids() {
  let next = 900;
  return () => id(next++);
}

describe("logsToMove", () => {
  it("moves a log as it is: its id, the moment it was logged, its import and its privacy", () => {
    const mine = log(1, { text: "Slow, and right to be.", unpublished: true, onlyMe: true, importId: id(50), loggedAt: "2024-01-05T09:30:00.000Z", tags: ["35mm"] });
    const { toMove, alreadyThere, cannotMove } = logsToMove([], [mine], ids());
    expect(toMove).toEqual([mine]);
    expect(toMove[0]).toBe(mine);
    expect(alreadyThere).toEqual([]);
    expect(cannotMove).toEqual([]);
  });

  it("adds nothing the second time: a log the account holds under the same id is already there", () => {
    const browser = [log(1), log(2, { film: halogen })];
    const first = logsToMove([], browser, ids());
    const second = logsToMove(first.toMove, browser, ids());
    expect(second.toMove).toEqual([]);
    expect(second.alreadyThere).toEqual(browser);
  });

  it("moves only what is still missing after a part was saved", () => {
    const browser = [log(1), log(2, { film: halogen }), log(3, { watchedOn: "2026-04-01" })];
    const { toMove, alreadyThere } = logsToMove([log(2, { film: halogen })], browser, ids());
    expect(toMove).toEqual([browser[0], browser[2]]);
    expect(alreadyThere).toEqual([browser[1]]);
  });

  it("gives a new id to one that is not a uuid, and keeps everything else", () => {
    const kept = log(0, { id: "kept-27205", importId: id(50), unpublished: true, text: "From an old import." });
    const { toMove } = logsToMove([], [kept], ids());
    expect(toMove).toEqual([{ ...kept, id: id(900) }]);
  });

  it("finds a log it gave a new id in the account afterwards, so it is not added twice", () => {
    const kept = log(0, { id: "kept-27205", importId: id(50), text: "From an old import." });
    const first = logsToMove([], [kept], ids());
    const second = logsToMove(first.toMove, [kept], ids());
    expect(second.toMove).toEqual([]);
    expect(second.alreadyThere).toEqual([kept]);
  });

  it("gives logs of one import with an id the account cannot take one new import id between them", () => {
    const browser = [log(1, { importId: "old-import" }), log(2, { film: halogen, importId: "old-import" }), log(3, { watchedOn: "2026-04-01", importId: "another" })];
    const { toMove } = logsToMove([], browser, ids());
    expect(toMove.map((one) => one.importId)).toEqual([id(900), id(900), id(901)]);
    expect(toMove.map((one) => one.id)).toEqual([id(1), id(2), id(3)]);
  });

  it("does not double a film the account already has a log for on the same day", () => {
    const there = log(70);
    const { toMove, alreadyThere } = logsToMove([there], [log(1)], ids());
    expect(toMove).toEqual([]);
    expect(alreadyThere).toEqual([log(1)]);
  });

  it("moves a log of the same film on another day", () => {
    const { toMove } = logsToMove([log(70)], [log(1, { watchedOn: "2026-03-02" })], ids());
    expect(toMove).toHaveLength(1);
  });

  it("takes a log with no day as there already when the account has any log of the film", () => {
    const { toMove, alreadyThere } = logsToMove([log(70)], [log(1, { watchedOn: undefined })], ids());
    expect(toMove).toEqual([]);
    expect(alreadyThere).toHaveLength(1);
  });

  it("never calls a log already there when it says more than the account's: it stays in the browser", () => {
    const there = log(70);
    for (const more of [{ text: "Words the account does not have." }, { rating: 2 }, { where: "Prism Cinema" }, { watchedWith: "Mara" }, { tags: ["35mm"] }] satisfies Partial<MyLog>[]) {
      const mine = log(1, more);
      const { toMove, alreadyThere, cannotMove } = logsToMove([there], [mine], ids());
      expect(toMove).toEqual([]);
      expect(alreadyThere).toEqual([]);
      expect(cannotMove).toEqual([mine]);
    }
  });

  it("calls it already there when the account's log says all of it and more", () => {
    const there = log(70, { text: "Slow, and right to be.", where: "Prism Cinema", tags: ["35mm", "rewatch"] });
    const { alreadyThere } = logsToMove([there], [log(1, { tags: ["35mm"] })], ids());
    expect(alreadyThere).toHaveLength(1);
  });

  it("moves two logs the browser holds of one film on one day, the second time as well", () => {
    const browser = [log(1), log(2)];
    expect(logsToMove([], browser, ids()).toMove).toEqual(browser);
    // The first was saved and the second was not. The second is not taken for the first.
    const again = logsToMove([log(1)], browser, ids());
    expect(again.toMove).toEqual([log(2)]);
    expect(again.alreadyThere).toEqual([log(1)]);
  });

  it("counts a log with no TMDB id apart: the account cannot hold it", () => {
    const made = log(1, { film: { filmId: "the-orchard", title: "The Orchard" } });
    const { toMove, cannotMove } = logsToMove([], [made, log(2)], ids());
    expect(toMove).toEqual([log(2)]);
    expect(cannotMove).toEqual([made]);
  });

  it("reads an id in capitals as the id the account gives back", () => {
    const loud = log(1, { id: id(1).replace("8000", "A000").toUpperCase() });
    const { toMove } = logsToMove([], [loud], ids());
    expect(toMove[0].id).toBe(loud.id.toLowerCase());
    expect(logsToMove(toMove, [loud], ids()).alreadyThere).toEqual([loud]);
  });
});
