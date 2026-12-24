import { describe, expect, it } from "vitest";
import { DRAG_STEADY_SHARE, edgeScroll, placesWhileCarried, steadyGridPlace, steadyRowPlace } from "./drag-order";

// Five posters, two across: the favourites in the profile's side column.
const grid = [
  { x: 60, y: 100 },
  { x: 190, y: 100 },
  { x: 60, y: 330 },
  { x: 190, y: 330 },
  { x: 60, y: 560 },
];

describe("steadyGridPlace", () => {
  it("takes the nearest place once the item is clearly closer to it", () => {
    expect(steadyGridPlace(grid, { x: 180, y: 100 }, 0)).toBe(1);
    expect(steadyGridPlace(grid, { x: 70, y: 540 }, 0)).toBe(4);
  });

  it("keeps the place it holds while the item rests on the line between two places", () => {
    const line = 125;
    for (const x of [line - 6, line - 1, line + 1, line + 6]) {
      expect(steadyGridPlace(grid, { x, y: 100 }, 0)).toBe(0);
      expect(steadyGridPlace(grid, { x, y: 100 }, 1)).toBe(1);
    }
  });

  it("changes place once on the way across, and once on the way back", () => {
    const places: number[] = [];
    let place = 0;
    const visit = (x: number) => {
      place = steadyGridPlace(grid, { x, y: 100 }, place);
      if (places.at(-1) !== place) places.push(place);
    };
    for (let x = 60; x <= 190; x++) visit(x);
    for (let x = 190; x >= 60; x--) visit(x);
    expect(places).toEqual([0, 1, 0]);
  });

  it("needs the item to be closer by a share of the way between the two places", () => {
    const between = 130;
    const past = (between * DRAG_STEADY_SHARE) / 2;
    expect(steadyGridPlace(grid, { x: 125 + past - 1, y: 100 }, 0)).toBe(0);
    expect(steadyGridPlace(grid, { x: 125 + past + 1, y: 100 }, 0)).toBe(1);
  });

  it("takes the nearest place when the one it held is gone", () => {
    expect(steadyGridPlace(grid, { x: 190, y: 330 }, 9)).toBe(3);
  });
});

describe("steadyRowPlace", () => {
  // The middles of three other rows.
  const others = [100, 200, 300];

  it("lands below every row whose middle it has clearly passed", () => {
    expect(steadyRowPlace(others, 50, 0, 8)).toBe(0);
    expect(steadyRowPlace(others, 150, 0, 8)).toBe(1);
    expect(steadyRowPlace(others, 350, 0, 8)).toBe(3);
    expect(steadyRowPlace(others, 50, 3, 8)).toBe(0);
  });

  it("keeps its place while it rests on a middle", () => {
    for (const y of [193, 199, 201, 207]) {
      expect(steadyRowPlace(others, y, 1, 8)).toBe(1);
      expect(steadyRowPlace(others, y, 2, 8)).toBe(2);
    }
  });

  it("changes place once for each middle it crosses", () => {
    const places: number[] = [];
    let place = 0;
    for (let y = 50; y <= 350; y++) {
      place = steadyRowPlace(others, y, place, 8);
      if (places.at(-1) !== place) places.push(place);
    }
    expect(places).toEqual([0, 1, 2, 3]);
  });
});

describe("placesWhileCarried", () => {
  it("leaves every item where it is when nothing has moved", () => {
    expect(placesWhileCarried(4, 2, 2)).toEqual([0, 1, 2, 3]);
  });

  it("moves the items between one place earlier when an item is carried later", () => {
    expect(placesWhileCarried(5, 0, 3)).toEqual([3, 0, 1, 2, 4]);
  });

  it("moves the items between one place later when an item is carried earlier", () => {
    expect(placesWhileCarried(5, 4, 1)).toEqual([0, 2, 3, 4, 1]);
  });
});

describe("edgeScroll", () => {
  const view = { top: 0, bottom: 900 };

  it("does not scroll away from the edges", () => {
    expect(edgeScroll(450, view, { top: -200, bottom: 1200 }, 96, 10)).toBe(0);
  });

  it("scrolls towards items that are out of view on the pointer's side", () => {
    expect(edgeScroll(880, view, { top: 300, bottom: 1200 }, 96, 10)).toBe(10);
    expect(edgeScroll(20, view, { top: -200, bottom: 600 }, 96, 10)).toBe(-10);
  });

  it("stops once the items end inside the view, however long the pointer stays at the edge", () => {
    expect(edgeScroll(880, view, { top: 300, bottom: 900 }, 96, 10)).toBe(0);
    expect(edgeScroll(20, view, { top: 0, bottom: 600 }, 96, 10)).toBe(0);
  });
});
