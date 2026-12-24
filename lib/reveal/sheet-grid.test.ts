import { describe, expect, it } from "vitest";
import { REVEAL_POSTER_MIN_CELL_PX } from "@/lib/config";
import { sheetCell, sheetGrid, sheetRoom, tierNames, tierOf, type SheetScreen } from "./sheet-grid";

const phone: SheetScreen = { width: 390, height: 844, phone: true };
const small: SheetScreen = { width: 360, height: 640, phone: true };
const laptop: SheetScreen = { width: 1440, height: 900, phone: false };
const wide: SheetScreen = { width: 2560, height: 1440, phone: false, scale: 1.27 };
const sizes = [10, 24, 25, 40, 89, 300, 1000, 3000];

describe("the contact sheet's grid", () => {
  it("has a frame for every film at any size of log, on any screen", () => {
    for (const screen of [phone, small, laptop, wide]) {
      for (const films of sizes) {
        const grid = sheetGrid(films, 9, screen);
        expect(grid.cols * grid.rows).toBeGreaterThanOrEqual(films + (grid.decadeFrames ? 9 : 0));
        expect(grid.cell.w).toBeGreaterThanOrEqual(2.5);
      }
    }
  });

  it("keeps the whole sheet inside its room on the screen", () => {
    for (const screen of [phone, small, laptop, wide]) {
      const room = sheetRoom(screen);
      for (const films of sizes) {
        const { box } = sheetGrid(films, 9, screen);
        expect(box.x).toBeGreaterThanOrEqual(room.x - 0.5);
        expect(box.x + box.w).toBeLessThanOrEqual(room.x + room.w + 0.5);
        expect(box.y).toBeGreaterThanOrEqual(room.y - 0.5);
        expect(box.y + box.h).toBeLessThanOrEqual(room.y + room.h + 0.5);
      }
    }
  });

  it("makes the frames smaller as the log gets longer, never fewer", () => {
    for (const screen of [phone, laptop]) {
      const widths = sizes.map((films) => sheetGrid(films, 9, screen).cell.w);
      for (let n = 1; n < widths.length; n++) expect(widths[n]).toBeLessThanOrEqual(widths[n - 1] + 0.01);
    }
  });

  it("is a few large prints with their names for a short log, and has no decade frames then", () => {
    const grid = sheetGrid(10, 4, phone);
    expect(grid.few).toBe(true);
    expect(grid.decadeFrames).toBe(false);
    expect(grid.caption).toBeGreaterThan(0);
    expect(grid.cell.w).toBeGreaterThan(80);
    expect(sheetGrid(25, 4, phone).few).toBe(false);
  });

  it("shows posters only in frames wide enough for one, and colour tiles in narrower ones", () => {
    for (const screen of [phone, small, laptop, wide]) {
      for (const films of sizes) {
        const grid = sheetGrid(films, 9, screen);
        expect(grid.posters).toBe(grid.cell.w >= REVEAL_POSTER_MIN_CELL_PX);
      }
    }
    expect(sheetGrid(40, 6, phone).posters).toBe(true);
    expect(sheetGrid(3000, 9, phone).posters).toBe(false);
    expect(sheetGrid(3000, 9, laptop).posters).toBe(false);
  });

  it("draws a very long log once and brings it up in layers", () => {
    expect(sheetGrid(300, 9, laptop).many).toBe(false);
    expect(sheetGrid(1000, 9, laptop).many).toBe(true);
  });

  it("is two wide and three tall in every frame, composed upright on a phone", () => {
    const grid = sheetGrid(89, 9, phone);
    expect(grid.cell.h / grid.cell.w).toBeCloseTo(1.5, 6);
    expect(grid.box.h).toBeGreaterThan(grid.box.w);
  });

  it("puts cells in reading order, each a little later than the one before it in the sweep", () => {
    const grid = sheetGrid(89, 9, laptop);
    const [a, b] = [sheetCell(grid, 0), sheetCell(grid, 1)];
    expect(a.x).toBeCloseTo(grid.box.x, 6);
    expect(a.y).toBeCloseTo(grid.box.y, 6);
    expect(b.x - a.x).toBeCloseTo(grid.cell.w + grid.gap, 6);
    expect(sheetCell(grid, grid.cols).y - a.y).toBeCloseTo(grid.cell.h + grid.gap, 6);
    expect(b.lag).toBeGreaterThan(a.lag);
    expect(sheetCell(grid, grid.cols * grid.rows - 1).lag).toBeLessThan(1.1);
  });
});

describe("the order the sheet develops in", () => {
  it("goes from five stars down, a rating at a time, with everything under three last", () => {
    expect([5, 4.5, 4, 3.5, 3].map(tierOf)).toEqual([0, 1, 2, 3, 4]);
    expect([2.5, 2, 1, 0.5, null].map(tierOf)).toEqual([5, 5, 5, 5, 5]);
  });

  it("names the last turn for what is in it", () => {
    expect(tierNames(false)).toEqual(["5 stars", "4½ stars", "4 stars", "3½ stars", "3 stars", "Under 3 stars"]);
    expect(tierNames(true)[5]).toBe("Under 3, or not rated");
  });
});
