import { describe, expect, it } from "vitest";
import { RATING_MAX, RATING_MIN } from "@/lib/config";
import { ratingValues, starFillPercent } from "@/lib/ratings";

describe("ratingValues", () => {
  it("lists every half step from the lowest rating to the highest", () => {
    expect(ratingValues()).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
  });

  it("starts and ends at the configured limits", () => {
    const values = ratingValues();
    expect(values[0]).toBe(RATING_MIN);
    expect(values[values.length - 1]).toBe(RATING_MAX);
  });
});

describe("starFillPercent", () => {
  it("fills the whole row for the highest rating", () => {
    expect(starFillPercent(RATING_MAX)).toBe(100);
  });

  it("fills half a star for 0.5", () => {
    expect(starFillPercent(0.5)).toBe(10);
  });

  it("fills nothing when there is no rating", () => {
    expect(starFillPercent(0)).toBe(0);
  });

  it("stays between 0 and 100 for ratings outside the range", () => {
    expect(starFillPercent(-1)).toBe(0);
    expect(starFillPercent(9)).toBe(100);
  });
});
