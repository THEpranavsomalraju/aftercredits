import { describe, expect, it } from "vitest";
import type { MyLog } from "./mine";
import { accountIdOf, logsToMove } from "./move";
import { idSchema } from "./wire";

// Every person, film and log here is made up.

const TESS = "7f0c3a52-1111-4222-8333-444455556666";
const MARA = "9a1b2c3d-1111-4222-8333-444455556666";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const orbit = { filmId: "tmdb-27205", tmdbId: 27205, title: "A Quiet Orbit", year: 2019 };
const halogen = { filmId: "tmdb-555", tmdbId: 555, title: "Halogen", year: 2001 };
const log = (n: number, more: Partial<MyLog> = {}): MyLog => ({ id: id(n), film: orbit, watchedOn: "2026-03-01", rating: 4, text: "", loggedAt: "2025-06-01T10:00:00.000Z", ...more });

const NOW = new Date("2026-12-23T12:00:00.000Z");
const move = (inAccount: MyLog[], fromBrowser: MyLog[], person = TESS, now = NOW) => logsToMove(inAccount, fromBrowser, person, now);
/** The logs as the account would hold them after everything to move was saved. */
const saved = (plan: ReturnType<typeof logsToMove>) => plan.toMove.map((one) => one.as);

describe("logsToMove", () => {
  it("moves a log as it is: its id, the moment it was logged, its import and its privacy", () => {
    const mine = log(1, { text: "Slow, and right to be.", unpublished: true, onlyMe: true, importId: id(50), loggedAt: "2024-01-05T09:30:00.000Z", tags: ["35mm"] });
    const plan = move([], [mine]);
    expect(plan.toMove).toEqual([{ from: mine, as: mine }]);
    expect(plan.toMove[0].as).toBe(mine);
    expect(plan.alreadyThere).toEqual([]);
    expect(plan.differ).toEqual([]);
    expect(plan.noFilm).toEqual([]);
  });

  it("adds nothing the second time: a log the account holds under the same id is already there", () => {
    const browser = [log(1), log(2, { film: halogen })];
    const second = move(saved(move([], browser)), browser);
    expect(second.toMove).toEqual([]);
    expect(second.alreadyThere).toEqual(browser);
  });

  it("moves only what is still missing after a part was saved", () => {
    const browser = [log(1), log(2, { film: halogen }), log(3, { watchedOn: "2026-04-01" })];
    const plan = move([log(2, { film: halogen })], browser);
    expect(plan.toMove.map((one) => one.from)).toEqual([browser[0], browser[2]]);
    expect(plan.alreadyThere).toEqual([browser[1]]);
  });

  it("counts a log with no TMDB id apart: the account cannot hold it", () => {
    const made = log(1, { film: { filmId: "the-orchard", title: "The Orchard" } });
    const plan = move([], [made, log(2)]);
    expect(plan.toMove.map((one) => one.from)).toEqual([log(2)]);
    expect(plan.noFilm).toEqual([made]);
  });

  it("reads an id in capitals as the id the account gives back", () => {
    const loud = log(1, { id: id(1).replace("8000", "A000").toUpperCase() });
    const plan = move([], [loud]);
    expect(plan.toMove[0].as.id).toBe(loud.id.toLowerCase());
    expect(move(saved(plan), [loud]).alreadyThere).toEqual([loud]);
  });
});

describe("an id the account cannot take", () => {
  it("gets the same uuid every time, so a log sent twice is saved once", () => {
    const kept = log(0, { id: "kept-27205", importId: id(50), unpublished: true, text: "From an old import." });
    const first = move([], [kept]);
    const again = move([], [kept]);
    expect(first.toMove[0].as).toEqual({ ...kept, id: accountIdOf("kept-27205", TESS) });
    expect(again.toMove[0].as.id).toBe(first.toMove[0].as.id);
    expect(idSchema.safeParse(first.toMove[0].as.id).success).toBe(true);
  });

  it("is found in the account by that id afterwards, and is already there while the account's says the same", () => {
    const kept = log(0, { id: "kept-27205" });
    const second = move(saved(move([], [kept])), [kept]);
    expect(second.toMove).toEqual([]);
    expect(second.alreadyThere).toEqual([kept]);
  });

  it("is not the same uuid for two people: each account has its own id for it", () => {
    expect(accountIdOf("kept-27205", TESS)).not.toBe(accountIdOf("kept-27205", MARA));
    expect(accountIdOf(id(7), TESS)).toBe(id(7));
  });

  it("gives logs of one old import one import id between them, the same every time", () => {
    const browser = [log(1, { importId: "old-import" }), log(2, { film: halogen, importId: "old-import" }), log(3, { watchedOn: "2026-04-01", importId: "another" })];
    const imports = saved(move([], browser)).map((one) => one.importId);
    expect(imports[0]).toBe(imports[1]);
    expect(imports[2]).not.toBe(imports[0]);
    expect(saved(move([], browser)).map((one) => one.importId)).toEqual(imports);
    expect(imports.every((one) => idSchema.safeParse(one).success)).toBe(true);
    expect(saved(move([], browser)).map((one) => one.id)).toEqual([id(1), id(2), id(3)]);
  });

  it("never lets a log that was refused be taken for the kept film that was saved beside it", () => {
    // The browser holds the same film and day twice: once from an old import, once under a uuid.
    const kept = log(0, { id: "kept-27205" });
    const other = log(5);
    const first = move([], [kept, other]);
    // The kept film was saved. The other was refused.
    const second = move([first.toMove[0].as], [kept, other]);
    expect(second.alreadyThere).toEqual([kept]);
    expect(second.toMove.map((one) => one.from)).toEqual([other]);
  });
});

describe("a film the account already has a log for on the same day", () => {
  const there = log(70);

  it("is not added a second time", () => {
    expect(move([there], [log(1)]).toMove).toEqual([]);
    expect(move([there], [log(1, { text: "Other words." })]).toMove).toEqual([]);
  });

  it("is moved when it is of another day", () => {
    expect(move([there], [log(1, { watchedOn: "2026-03-02" })]).toMove).toHaveLength(1);
  });

  it("is already there only when the account's log is the same log over again", () => {
    const plan = move([log(70, { where: "Prism Cinema", tags: ["35mm", "late"] })], [log(1, { tags: ["35mm"] })]);
    expect(plan.alreadyThere).toEqual([log(1, { tags: ["35mm"] })]);
    expect(plan.differ).toEqual([]);
  });

  it("is not already there when the browser's log was not finished and the account's is rated", () => {
    const unfinished = log(1, { rating: undefined, didNotFinish: true });
    const plan = move([there], [unfinished]);
    expect(plan.alreadyThere).toEqual([]);
    expect(plan.differ).toEqual([unfinished]);
    expect(plan.toMove).toEqual([]);
  });

  it("is not already there when the two differ in anything a person said, chose, or when it was logged", () => {
    const differences: Partial<MyLog>[] = [
      { text: "Words the account does not have." },
      { rating: 2 },
      { where: "Prism Cinema" },
      { watchedWith: "Mara" },
      { tags: ["35mm"] },
      { didNotFinish: true },
      { rewatch: true },
      { onlyMe: true },
      { unpublished: true },
      { loggedAt: "2025-06-01T10:00:01.000Z" },
    ];
    for (const more of differences) {
      const mine = log(1, more);
      const plan = move([there], [mine]);
      expect(plan.alreadyThere, JSON.stringify(more)).toEqual([]);
      expect(plan.differ, JSON.stringify(more)).toEqual([mine]);
    }
    // And the other way: the account's log has a choice the browser's does not.
    for (const choice of ["didNotFinish", "rewatch", "onlyMe", "unpublished"] as const) {
      expect(move([log(70, { [choice]: true })], [log(1)]).alreadyThere, choice).toEqual([]);
    }
    // The spoiler mark is about the words, so it counts where there are words.
    const words = { text: "The ending is the whole film." };
    expect(move([log(70, words)], [log(1, { ...words, spoilers: true })]).differ).toHaveLength(1);
    expect(move([log(70, { ...words, spoilers: true })], [log(1, words)]).differ).toHaveLength(1);
  });

  it("lets one log of the account stand for one log of the browser, and no more", () => {
    const browser = [log(1), log(2)];
    const plan = move([there], browser);
    expect(plan.alreadyThere).toEqual([log(1)]);
    expect(plan.differ).toEqual([log(2)]);
    // Two in the account stand for two.
    expect(move([there, log(71)], browser).alreadyThere).toEqual(browser);
  });

  it("takes a log with no day as there when the film has the same log with a day, and as different otherwise", () => {
    expect(move([there], [log(1, { watchedOn: undefined })]).alreadyThere).toHaveLength(1);
    const plan = move([there], [log(1, { watchedOn: undefined, rating: 1 })]);
    expect(plan.differ).toHaveLength(1);
    expect(plan.toMove).toEqual([]);
  });

  it("moves two logs the browser holds of one film on one day, the second time as well", () => {
    const browser = [log(1), log(2)];
    expect(move([], browser).toMove.map((one) => one.from)).toEqual(browser);
    // The first was saved and the second was not. The second is not taken for the first.
    const again = move([log(1)], browser);
    expect(again.toMove.map((one) => one.from)).toEqual([log(2)]);
    expect(again.alreadyThere).toEqual([log(1)]);
  });
});

describe("a log the account holds under the same id", () => {
  it("is not already there when the account's says something else: it differs, and is not sent again", () => {
    const differences: Partial<MyLog>[] = [
      { rating: 2 },
      { text: "Changed in this browser since." },
      { watchedOn: "2020-01-01" },
      { where: "Prism Cinema" },
      { tags: ["35mm"] },
      { didNotFinish: true },
      { rewatch: true },
      { onlyMe: true },
      { unpublished: true },
      // An earlier moment than the account's. (A later one is what the server's clock does to a fast browser's: see below.)
      { loggedAt: "2025-06-01T09:59:59.000Z" },
    ];
    for (const more of differences) {
      const here = log(1, more);
      const plan = move([log(1)], [here]);
      expect(plan.alreadyThere, JSON.stringify(more)).toEqual([]);
      expect(plan.differ, JSON.stringify(more)).toEqual([here]);
      expect(plan.toMove, JSON.stringify(more)).toEqual([]);
    }
  });

  it("differs when the account's says more than the browser's: one of the two was changed", () => {
    const plan = move([log(1, { text: "Written in another browser.", where: "Prism Cinema" })], [log(1)]);
    expect(plan.alreadyThere).toEqual([]);
    expect(plan.differ).toEqual([log(1)]);
  });

  it("differs for an old import's film that another browser moved with another rating", () => {
    const here = log(0, { id: "kept-27205", rating: 2 });
    const fromTheOther = saved(move([], [log(0, { id: "kept-27205", rating: 5 })]));
    const plan = move(fromTheOther, [here]);
    expect(plan.alreadyThere).toEqual([]);
    expect(plan.differ).toEqual([here]);
    expect(plan.toMove).toEqual([]);
  });

  it("is already there whichever import brought it: an import is how a log came, not what it says", () => {
    expect(move([log(1, { importId: id(60) })], [log(1)]).alreadyThere).toEqual([log(1)]);
  });
});

describe("a log as the account keeps it", () => {
  it("is held when the account trimmed its words, tidied its tags and dropped a spoiler mark with no words", () => {
    const here = [
      log(1, { text: "  Slow, and right to be. \n" }),
      log(2, { film: halogen, tags: [" 35mm ", "35MM", ""] as string[], spoilers: true }),
    ];
    const inAccount = [log(1, { text: "Slow, and right to be." }), log(2, { film: halogen, tags: ["35mm"] })];
    const plan = move(inAccount, here);
    expect(plan.alreadyThere).toEqual(here);
    expect(plan.differ).toEqual([]);
  });

  it("is held when the browser's clock ran fast and the account kept its own clock's earlier moment", () => {
    const here = log(1, { loggedAt: "2026-12-23T12:05:00.000Z" });
    expect(move([log(1, { loggedAt: "2026-12-23T12:00:03.000Z" })], [here]).alreadyThere).toEqual([here]);
    // A later moment in the account is never the server's clamp.
    expect(move([log(1, { loggedAt: "2026-12-23T12:06:00.000Z" })], [here]).differ).toEqual([here]);
  });
});
