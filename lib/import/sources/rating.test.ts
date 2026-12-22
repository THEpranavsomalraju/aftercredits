import { describe, expect, it } from "vitest";
import { isValidRating } from "@/lib/reviews";
import { guessRatingScale, toHalfStars } from "./rating";

describe("toHalfStars", () => {
  it("halves a rating out of ten and keeps the half step", () => {
    expect(toHalfStars(10, 10)).toBe(5);
    expect(toHalfStars(7, 10)).toBe(3.5);
    expect(toHalfStars(2, 10)).toBe(1);
  });

  it("turns 1 out of 10 into half a star", () => {
    expect(toHalfStars(1, 10)).toBe(0.5);
  });

  it("gives a valid rating for every whole number out of ten", () => {
    for (let value = 1; value <= 10; value++) expect(isValidRating(toHalfStars(value, 10) as number)).toBe(true);
  });

  it("rounds to the nearer half star, and up from the middle", () => {
    expect(toHalfStars(7.5, 10)).toBe(4);
    expect(toHalfStars(7.4, 10)).toBe(3.5);
    expect(toHalfStars(73, 100)).toBe(3.5);
    expect(toHalfStars(4.2, 5)).toBe(4);
  });

  it("never rounds a low rating away", () => {
    expect(toHalfStars(3, 100)).toBe(0.5);
    expect(toHalfStars(0.2, 5)).toBe(0.5);
  });

  it("keeps a rating out of five as it is", () => {
    expect(toHalfStars(3.5, 5)).toBe(3.5);
  });

  it("says zero, a negative, too much and not-a-number are not ratings", () => {
    expect(toHalfStars(0, 10)).toBeNull();
    expect(toHalfStars(-2, 10)).toBeNull();
    expect(toHalfStars(11, 10)).toBeNull();
    expect(toHalfStars(Number.NaN, 10)).toBeNull();
  });
});

describe("guessRatingScale", () => {
  it("picks the smallest scale that holds the largest rating", () => {
    expect(guessRatingScale([3, 4.5, 5])).toBe(5);
    expect(guessRatingScale([3, 8])).toBe(10);
    expect(guessRatingScale([55, 10.5])).toBe(100);
  });

  it("has no guess without a rating above zero, or with one too large", () => {
    expect(guessRatingScale([])).toBeNull();
    expect(guessRatingScale([0, Number.NaN])).toBeNull();
    expect(guessRatingScale([4, 250])).toBeNull();
  });
});
