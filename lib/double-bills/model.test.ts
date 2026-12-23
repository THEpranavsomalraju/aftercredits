import { describe, expect, it } from "vitest";
import { DOUBLE_BILL_LINE_MAX_CHARS, DOUBLE_BILLS_MAX } from "@/lib/config";
import type { FilmToSave } from "@/lib/saved/model";
import {
  addBill,
  arePaired,
  editLine,
  hasEveryBill,
  moveBill,
  moveBillBy,
  nearestPlace,
  pairedWith,
  pairProblem,
  parseBills,
  removeBill,
  swapFilms,
  tidyLine,
  type DoubleBill,
} from "./model";

const NOW = "2026-12-22T10:00:00.000Z";

// Made-up films. Each test changes only the parts it is about.
function film(filmId: string, parts: Partial<FilmToSave> = {}): FilmToSave {
  return { filmId, title: `Film ${filmId}`, inCatalogue: true, year: 2001, ...parts };
}

/** A bill of two made-up films, named by its id: bill("a") pairs "a-1" with "a-2". */
function bill(id: string, parts: Partial<DoubleBill> = {}): DoubleBill {
  return { id, first: film(`${id}-1`), second: film(`${id}-2`), line: `Why ${id}`, createdAt: NOW, ...parts };
}

/** As many bills as a profile holds. */
function everyBill(): DoubleBill[] {
  return Array.from({ length: DOUBLE_BILLS_MAX }, (_, at) => bill(`b${at}`));
}

const ids = (bills: DoubleBill[]) => bills.map((one) => one.id);

describe("tidyLine", () => {
  it("puts the line on one line with no space at either end", () => {
    expect(tidyLine("  Both end\n\n at   sea.  ")).toBe("Both end at sea.");
  });

  it("cuts a line that is too long", () => {
    expect(tidyLine("x".repeat(DOUBLE_BILL_LINE_MAX_CHARS + 20))).toHaveLength(DOUBLE_BILL_LINE_MAX_CHARS);
  });

  it("gives nothing for only spaces", () => {
    expect(tidyLine(" \n ")).toBe("");
  });
});

describe("addBill", () => {
  it("puts a new bill at the end, with a tidy line and the moment it was made", () => {
    const before = [bill("a")];
    const after = addBill(before, { id: "b", first: film("x"), second: film("y"), line: "  Two  heists. " }, NOW);
    expect(after).toEqual([bill("a"), { id: "b", first: film("x"), second: film("y"), line: "Two heists.", createdAt: NOW }]);
    expect(before).toEqual([bill("a")]);
  });

  it("changes nothing without a line", () => {
    const before = [bill("a")];
    expect(addBill(before, { id: "b", first: film("x"), second: film("y"), line: "   " }, NOW)).toBe(before);
  });

  it("does not pair a film with itself", () => {
    const before: DoubleBill[] = [];
    expect(addBill(before, { id: "b", first: film("x"), second: film("x"), line: "Twice." }, NOW)).toBe(before);
  });

  it("knows a film by its TMDB id too, so one film under two ids is still itself", () => {
    const before: DoubleBill[] = [];
    const fromPage = film("orbit", { tmdbId: 7 });
    const fromCrew = film("tmdb-7", { tmdbId: 7 });
    expect(addBill(before, { id: "b", first: fromPage, second: fromCrew, line: "Twice." }, NOW)).toBe(before);
  });

  it("does not keep the same pair twice, in either order", () => {
    const before = [bill("a")];
    expect(addBill(before, { id: "b", first: film("a-1"), second: film("a-2"), line: "Again." }, NOW)).toBe(before);
    expect(addBill(before, { id: "c", first: film("a-2"), second: film("a-1"), line: "Turned." }, NOW)).toBe(before);
  });

  it("lets one film be in several bills with different partners", () => {
    const after = addBill([bill("a")], { id: "b", first: film("a-1"), second: film("z"), line: "Another side." }, NOW);
    expect(ids(after)).toEqual(["a", "b"]);
  });

  it("stops at the limit", () => {
    const full = everyBill();
    expect(hasEveryBill(full)).toBe(true);
    expect(addBill(full, { id: "more", first: film("x"), second: film("y"), line: "One more." }, NOW)).toBe(full);
  });

  it("refuses an id that is taken or is not an id", () => {
    const before = [bill("a")];
    expect(addBill(before, { id: "a", first: film("x"), second: film("y"), line: "Line." }, NOW)).toBe(before);
    expect(addBill(before, { id: "not an id!", first: film("x"), second: film("y"), line: "Line." }, NOW)).toBe(before);
  });
});

describe("pairProblem", () => {
  it("says why two films cannot be paired, or null when they can", () => {
    expect(pairProblem([bill("a")], film("x"), film("x"))).toBe("same film");
    expect(pairProblem([bill("a")], film("a-2"), film("a-1"))).toBe("already paired");
    expect(pairProblem(everyBill(), film("x"), film("y"))).toBe("full");
    expect(pairProblem([bill("a")], film("x"), film("y"))).toBeNull();
  });

  it("arePaired looks in both orders", () => {
    expect(arePaired([bill("a")], film("a-2"), film("a-1"))).toBe(true);
    expect(arePaired([bill("a")], film("a-1"), film("x"))).toBe(false);
  });
});

describe("editLine", () => {
  it("gives a bill a new tidy line", () => {
    expect(editLine([bill("a"), bill("b")], "b", " New   words. ")).toEqual([bill("a"), bill("b", { line: "New words." })]);
  });

  it("changes nothing for an empty line, the same line, or a bill that is not there", () => {
    const before = [bill("a")];
    expect(editLine(before, "a", "  ")).toBe(before);
    expect(editLine(before, "a", "Why a")).toBe(before);
    expect(editLine(before, "gone", "Words.")).toBe(before);
  });
});

describe("swapFilms", () => {
  it("turns one bill around and leaves the others", () => {
    const after = swapFilms([bill("a"), bill("b")], "a");
    expect(after).toEqual([bill("a", { first: film("a-2"), second: film("a-1") }), bill("b")]);
  });

  it("changes nothing for a bill that is not there", () => {
    const before = [bill("a")];
    expect(swapFilms(before, "gone")).toBe(before);
  });
});

describe("removeBill", () => {
  it("takes one bill out", () => {
    expect(ids(removeBill([bill("a"), bill("b"), bill("c")], "b"))).toEqual(["a", "c"]);
  });

  it("hands back the same bills when it was not there", () => {
    const before = [bill("a")];
    expect(removeBill(before, "gone")).toBe(before);
  });
});

describe("moving a bill", () => {
  const four = [bill("a"), bill("b"), bill("c"), bill("d")];

  it("moves a bill to a position and shifts the ones between", () => {
    expect(ids(moveBill(four, "a", 2))).toEqual(["b", "c", "a", "d"]);
    expect(ids(moveBill(four, "d", 0))).toEqual(["d", "a", "b", "c"]);
  });

  it("takes a position past either end as that end", () => {
    expect(ids(moveBill(four, "b", 99))).toEqual(["a", "c", "d", "b"]);
    expect(ids(moveBill(four, "b", -5))).toEqual(["b", "a", "c", "d"]);
  });

  it("changes nothing when the bill is already there or is not in the bills", () => {
    expect(moveBill(four, "b", 1)).toBe(four);
    expect(moveBill(four, "gone", 0)).toBe(four);
  });

  it("moves one place earlier or later, and stays put at the ends", () => {
    expect(ids(moveBillBy(four, "c", -1))).toEqual(["a", "c", "b", "d"]);
    expect(ids(moveBillBy(four, "c", 1))).toEqual(["a", "b", "d", "c"]);
    expect(moveBillBy(four, "a", -1)).toBe(four);
    expect(moveBillBy(four, "d", 1)).toBe(four);
    expect(moveBillBy(four, "gone", 1)).toBe(four);
  });
});

describe("pairedWith", () => {
  it("gives the other film of every bill that shows the film, in order", () => {
    const bills = [bill("a"), bill("b", { first: film("z"), second: film("a-1") }), bill("c")];
    expect(pairedWith(bills, film("a-1"))).toEqual([film("a-2"), film("z")]);
  });

  it("gives nothing for a film in no bill", () => {
    expect(pairedWith([bill("a")], film("x"))).toEqual([]);
  });
});

describe("nearestPlace", () => {
  // Three bills across, two rows.
  const grid = [
    { x: 100, y: 100 },
    { x: 400, y: 100 },
    { x: 700, y: 100 },
    { x: 100, y: 500 },
    { x: 400, y: 500 },
    { x: 700, y: 500 },
  ];

  it("gives the place the carried bill is closest to, across and down", () => {
    expect(nearestPlace(grid, { x: 120, y: 90 })).toBe(0);
    expect(nearestPlace(grid, { x: 650, y: 140 })).toBe(2);
    expect(nearestPlace(grid, { x: 380, y: 420 })).toBe(4);
  });

  it("works for one column", () => {
    const column = [
      { x: 180, y: 100 },
      { x: 180, y: 350 },
      { x: 180, y: 600 },
    ];
    expect(nearestPlace(column, { x: 180, y: 520 })).toBe(2);
    expect(nearestPlace(column, { x: 180, y: -400 })).toBe(0);
  });
});

describe("parseBills", () => {
  it("reads back what was kept", () => {
    const bills = [bill("a"), bill("b")];
    expect(parseBills(JSON.stringify(bills))).toEqual(bills);
  });

  it("gives no bills for nothing, damaged text, or something that is not an array", () => {
    expect(parseBills(null)).toEqual([]);
    expect(parseBills("{not json")).toEqual([]);
    expect(parseBills('{"id":"a"}')).toEqual([]);
  });

  it("drops a bill that is not a bill and keeps the rest", () => {
    const kept = [
      bill("a"),
      { id: "no-films", line: "Words.", createdAt: NOW },
      bill("no-line", { line: "" }),
      bill("only-spaces", { line: "   " }),
      bill("long-line", { line: "x".repeat(DOUBLE_BILL_LINE_MAX_CHARS + 1) }),
      bill("bad-date", { createdAt: "yesterday" }),
      bill("bad-film", { second: { filmId: "", title: "", inCatalogue: true } }),
      bill("bad-poster", { first: film("p", { poster: "https://example.com/poster.jpg" }) }),
      "words",
      null,
      bill("z"),
    ];
    expect(ids(parseBills(JSON.stringify(kept)))).toEqual(["a", "z"]);
  });

  it("drops a film paired with itself, a pair kept twice, and a second bill with the same id", () => {
    const kept = [
      bill("a"),
      bill("self", { first: film("x"), second: film("x") }),
      bill("turned", { first: film("a-2"), second: film("a-1") }),
      bill("a", { first: film("m"), second: film("n") }),
      bill("b"),
    ];
    expect(ids(parseBills(JSON.stringify(kept)))).toEqual(["a", "b"]);
  });

  it("keeps no more than the limit", () => {
    const kept = [...everyBill(), bill("extra")];
    expect(parseBills(JSON.stringify(kept))).toEqual(everyBill());
  });

  it("drops anything the bill should not carry", () => {
    const kept = [{ ...bill("a"), html: "<b>bold</b>" }];
    expect(parseBills(JSON.stringify(kept))).toEqual([bill("a")]);
  });
});
