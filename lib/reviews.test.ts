import { describe, expect, it } from "vitest";
import { canPublish, charsToPublish, isValidRating } from "./reviews";

describe("canPublish", () => {
  it("refuses text under 200 characters", () => {
    expect(canPublish("a".repeat(199))).toBe(false);
  });

  it("accepts text of 200 characters", () => {
    expect(canPublish("a".repeat(200))).toBe(true);
  });

  it("ignores spaces at the ends", () => {
    expect(canPublish("  " + "a".repeat(198) + "  ")).toBe(false);
  });
});

describe("charsToPublish", () => {
  it("counts down to zero", () => {
    expect(charsToPublish("")).toBe(200);
    expect(charsToPublish("a".repeat(150))).toBe(50);
    expect(charsToPublish("a".repeat(300))).toBe(0);
  });
});

describe("isValidRating", () => {
  it("accepts half steps from 0.5 to 5", () => {
    for (const v of [0.5, 1, 2.5, 4.5, 5]) expect(isValidRating(v)).toBe(true);
  });

  it("refuses everything else", () => {
    for (const v of [0, 0.25, 3.3, 5.5, -1, NaN]) expect(isValidRating(v)).toBe(false);
  });
});
