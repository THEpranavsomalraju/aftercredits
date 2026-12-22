import { describe, expect, it } from "vitest";
import { ACCENT_MIN_CONTRAST, ACCENT_PAGE_COLOR, DEFAULT_ACCENT } from "@/lib/config";
import { contrast, fromHex, liftAccent, strongestColor } from "./accent";

const page = fromHex(ACCENT_PAGE_COLOR);
const readable = (hex: string) => contrast(fromHex(hex), page) >= ACCENT_MIN_CONTRAST;

describe("liftAccent", () => {
  it("brightens a dark poster color until it reads on the page", () => {
    const navy = { r: 12, g: 20, b: 70 };
    expect(contrast(navy, page)).toBeLessThan(ACCENT_MIN_CONTRAST);
    expect(readable(liftAccent(navy))).toBe(true);
  });

  it("keeps the hue: a dark red stays red", () => {
    const { r, g, b } = fromHex(liftAccent({ r: 90, g: 10, b: 10 }));
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
  });

  it("makes a muted color more vivid", () => {
    const { r, g, b } = fromHex(liftAccent({ r: 150, g: 130, b: 120 }));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(30);
  });

  it("leaves a color that is already bright and vivid as it is", () => {
    expect(liftAccent({ r: 245, g: 160, b: 106 })).toBe("#f5a06a");
  });

  it("gives the fallback accent for gray, black, and white posters", () => {
    expect(liftAccent({ r: 128, g: 128, b: 128 })).toBe(DEFAULT_ACCENT);
    expect(liftAccent({ r: 0, g: 0, b: 0 })).toBe(DEFAULT_ACCENT);
    expect(liftAccent({ r: 255, g: 255, b: 255 })).toBe(DEFAULT_ACCENT);
    expect(liftAccent({ r: 100, g: 104, b: 100 })).toBe(DEFAULT_ACCENT);
  });

  it("always returns a readable hex color", () => {
    for (const color of [
      { r: 1, g: 0, b: 40 },
      { r: 30, g: 60, b: 30 },
      { r: 80, g: 40, b: 120 },
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 0, b: 255 },
    ]) {
      const accent = liftAccent(color);
      expect(accent).toMatch(/^#[0-9a-f]{6}$/);
      expect(readable(accent)).toBe(true);
    }
  });
});

describe("strongestColor", () => {
  const many = (count: number, color: { r: number; g: number; b: number }) => Array.from({ length: count }, () => color);
  const black = { r: 8, g: 8, b: 8 };
  const white = { r: 250, g: 250, b: 250 };
  const red = { r: 200, g: 30, b: 30 };
  const blue = { r: 30, g: 40, b: 200 };

  it("finds the color in a mostly black poster", () => {
    expect(strongestColor([...many(90, black), ...many(10, red)])).toEqual(red);
  });

  it("picks the color that covers more of the poster", () => {
    expect(strongestColor([...many(30, red), ...many(60, blue), ...many(10, white)])).toEqual(blue);
  });

  it("lets a small vivid area beat a larger dull one", () => {
    const dullGreen = { r: 90, g: 130, b: 90 };
    expect(strongestColor([...many(30, dullGreen), ...many(10, red)])).toEqual(red);
  });

  it("averages shades of the same color", () => {
    const color = strongestColor([...many(10, { r: 200, g: 20, b: 20 }), ...many(10, { r: 220, g: 40, b: 40 })])!;
    expect(color.r).toBeGreaterThan(200);
    expect(color.r).toBeLessThan(220);
  });

  it("is null for a poster with only black, white, and gray", () => {
    expect(strongestColor([...many(50, black), ...many(50, white), ...many(20, { r: 128, g: 128, b: 128 })])).toBeNull();
    expect(strongestColor([])).toBeNull();
  });
});
