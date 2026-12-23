import { describe, expect, it } from "vitest";
import {
  EVERYONE_AGREED_MAX_SPREAD,
  EVERYONE_DIVIDED_MIN_SPREAD,
  EVERYONE_HIGH_MIN_RATING,
  EVERYONE_LOW_MAX_RATING,
  EVERYONE_MIN_RATINGS,
} from "@/lib/config";
import {
  averageRating,
  formatShare,
  hasEnoughRatings,
  medianRating,
  ratingSpread,
  scoreFigures,
  shareOfRatings,
  splitWord,
  totalRatings,
  type RatingCount,
} from "./breakdown";

/** Counts from a plain list of ratings: [4, 4, 5] is two at 4 and one at 5. */
function countsOf(given: number[]): RatingCount[] {
  const ratings = [...new Set(given)];
  return ratings.map((rating) => ({ rating, count: given.filter((one) => one === rating).length }));
}

describe("totalRatings and averageRating", () => {
  it("add up the counts and weigh each rating by its count", () => {
    const ratings = countsOf([2, 4, 4, 5]);
    expect(totalRatings(ratings)).toBe(4);
    expect(averageRating(ratings)).toBe(3.75);
  });

  it("give 0 with no ratings", () => {
    expect(totalRatings([])).toBe(0);
    expect(averageRating([])).toBe(0);
  });
});

describe("medianRating", () => {
  it("is the middle rating of an odd number", () => {
    expect(medianRating(countsOf([1, 3.5, 5]))).toBe(3.5);
  });

  it("can be a half star", () => {
    expect(medianRating(countsOf([2.5, 2.5, 4.5, 4.5, 4.5]))).toBe(4.5);
  });

  it("is halfway between the two middle ratings of an even number", () => {
    expect(medianRating(countsOf([3, 3.5, 4, 5]))).toBe(3.75);
    expect(medianRating(countsOf([3, 4, 4, 5]))).toBe(4);
  });

  it("does not depend on the order of the counts", () => {
    const highestFirst = [
      { rating: 5, count: 1 },
      { rating: 3.5, count: 1 },
      { rating: 1, count: 1 },
    ];
    expect(medianRating(highestFirst)).toBe(3.5);
  });

  it("skips ratings nobody gave", () => {
    const ratings = [
      { rating: 0.5, count: 0 },
      { rating: 2, count: 3 },
      { rating: 5, count: 0 },
    ];
    expect(medianRating(ratings)).toBe(2);
  });

  it("is 0 with no ratings", () => {
    expect(medianRating([])).toBe(0);
  });
});

describe("ratingSpread", () => {
  it("is 0 when everyone gave the same rating", () => {
    expect(ratingSpread(countsOf([4, 4, 4]))).toBe(0);
  });

  it("is how far a rating sits from the average, on average", () => {
    // The average is 3. The four ratings sit 2, 1, 1 and 2 away from it.
    expect(ratingSpread(countsOf([1, 2, 4, 5]))).toBe(1.5);
  });

  it("is 0 with no ratings", () => {
    expect(ratingSpread([])).toBe(0);
  });
});

describe("splitWord", () => {
  it("says Agreed up to and at the lower limit", () => {
    expect(splitWord(0)).toBe("Agreed");
    expect(splitWord(EVERYONE_AGREED_MAX_SPREAD)).toBe("Agreed");
  });

  it("says Mixed between the two limits", () => {
    expect(splitWord(EVERYONE_AGREED_MAX_SPREAD + 0.01)).toBe("Mixed");
    expect(splitWord(EVERYONE_DIVIDED_MIN_SPREAD - 0.01)).toBe("Mixed");
  });

  it("says Divided at the higher limit and past it", () => {
    expect(splitWord(EVERYONE_DIVIDED_MIN_SPREAD)).toBe("Divided");
    expect(splitWord(2)).toBe("Divided");
  });
});

describe("shareOfRatings", () => {
  it("is the part of all ratings that pass the test", () => {
    expect(shareOfRatings(countsOf([1, 3, 5, 5]), (rating) => rating === 5)).toBe(0.5);
  });

  it("is 0 with no ratings", () => {
    expect(shareOfRatings([], () => true)).toBe(0);
  });
});

describe("scoreFigures", () => {
  it("counts the ratings at the limits themselves in the high and low shares", () => {
    const ratings = countsOf([
      EVERYONE_LOW_MAX_RATING,
      EVERYONE_LOW_MAX_RATING + 0.5,
      EVERYONE_HIGH_MIN_RATING - 0.5,
      EVERYONE_HIGH_MIN_RATING,
    ]);
    const figures = scoreFigures(ratings);
    expect(figures.total).toBe(4);
    expect(figures.highShare).toBe(0.25);
    expect(figures.lowShare).toBe(0.25);
  });

  it("gives the word that matches its spread", () => {
    expect(scoreFigures(countsOf([4, 4, 4, 4.5])).split).toBe("Agreed");
    expect(scoreFigures(countsOf([0.5, 1, 5, 5])).split).toBe("Divided");
  });
});

describe("hasEnoughRatings", () => {
  it("needs the minimum number of ratings", () => {
    const one = { rating: 4, count: 1 };
    expect(hasEnoughRatings([{ ...one, count: EVERYONE_MIN_RATINGS - 1 }])).toBe(false);
    expect(hasEnoughRatings([{ ...one, count: EVERYONE_MIN_RATINGS }])).toBe(true);
    expect(hasEnoughRatings([])).toBe(false);
  });
});

describe("formatShare", () => {
  it("writes a share as a whole percent", () => {
    expect(formatShare(0.314)).toBe("31%");
    expect(formatShare(1)).toBe("100%");
    expect(formatShare(0)).toBe("0%");
  });

  it("does not call a small share nothing", () => {
    expect(formatShare(0.0004)).toBe("<1%");
    expect(formatShare(0.005)).toBe("1%");
  });
});
