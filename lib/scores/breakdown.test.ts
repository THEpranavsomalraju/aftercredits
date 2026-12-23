import { describe, expect, it } from "vitest";
import {
  EVERYONE_HIGH_MIN_RATING,
  EVERYONE_LOW_MAX_RATING,
  EVERYONE_MIN_RATINGS,
  EVERYONE_SHAPE_MIN_RATINGS,
} from "@/lib/config";
import {
  averageRating,
  followedAverage,
  formatShare,
  hasEnoughRatings,
  medianRating,
  ratingShape,
  scoreFigures,
  shapeMeaning,
  shareNearMostGiven,
  shareOfRatings,
  totalRatings,
  twoCamps,
  type RatingCount,
} from "./breakdown";

/** Counts from a plain list of ratings: [4, 4, 5] is two at 4 and one at 5. */
function countsOf(given: number[]): RatingCount[] {
  const ratings = [...new Set(given)];
  return ratings.map((rating) => ({ rating, count: given.filter((one) => one === rating).length }));
}

/** Counts for a whole chart: one number for each half star, from 0.5 up to 5. */
function chart(...counts: number[]): RatingCount[] {
  return counts.map((count, index) => ({ rating: (index + 1) / 2, count }));
}

// Hand-made charts, each 1,000 ratings, from 0.5 on the left to 5 on the right.
const charts = {
  // One tight hump around 4.
  tightHump: chart(0, 0, 5, 15, 30, 80, 220, 400, 200, 50),
  // The same number at every half star.
  flat: chart(100, 100, 100, 100, 100, 100, 100, 100, 100, 100),
  // Flat, with whole stars picked more often than halves.
  flatZigzag: chart(80, 120, 80, 120, 80, 120, 80, 120, 80, 120),
  // Two camps: one around 2 and one around 4.5, with few ratings at 3 and 3.5.
  twoCamps: chart(30, 90, 150, 200, 100, 40, 40, 100, 150, 100),
  // Loved or hated: most ratings at the two ends of the scale.
  loveOrHate: chart(250, 150, 50, 20, 10, 10, 20, 60, 150, 280),
  // A hump at 4 with a long tail down to the bottom.
  humpWithTail: chart(20, 30, 40, 60, 80, 120, 180, 250, 150, 70),
  // The same hump, with a small bump of very low ratings at the end of the tail.
  humpWithLowBump: chart(60, 30, 20, 30, 60, 110, 180, 270, 160, 80),
  // J-shaped: climbing all the way, with 5 the rating most people gave and fewer at 4.5 than at 4.
  manyFives: chart(10, 10, 15, 25, 40, 70, 110, 200, 170, 350),
  // Two humps too close to be camps: 3 and 4, a star apart.
  closeHumps: chart(0, 10, 40, 110, 150, 240, 90, 240, 90, 30),
  // Two peaks far apart, but the bars between them are nearly as high.
  shallowDip: chart(40, 80, 120, 140, 110, 100, 100, 130, 110, 70),
};

describe("twoCamps", () => {
  it("finds two peaks with a dip between them, and says where each is", () => {
    expect(twoCamps(charts.twoCamps)).toEqual({ high: 4.5, low: 2 });
  });

  it("finds camps at the two ends of the scale", () => {
    expect(twoCamps(charts.loveOrHate)).toEqual({ high: 5, low: 0.5 });
  });

  it("does not call a flat chart two camps, which a spread number would", () => {
    expect(twoCamps(charts.flat)).toBeNull();
    expect(twoCamps(charts.flatZigzag)).toBeNull();
  });

  it("finds none in one hump, with or without a long tail", () => {
    expect(twoCamps(charts.tightHump)).toBeNull();
    expect(twoCamps(charts.humpWithTail)).toBeNull();
  });

  it("does not count a small bump at the end of a tail as a camp", () => {
    expect(twoCamps(charts.humpWithLowBump)).toBeNull();
  });

  it("does not split many 5s from the 4s beside them", () => {
    expect(twoCamps(charts.manyFives)).toBeNull();
  });

  it("needs the peaks far enough apart, and a dip well below them", () => {
    expect(twoCamps(charts.closeHumps)).toBeNull();
    expect(twoCamps(charts.shallowDip)).toBeNull();
  });

  it("finds none with no ratings", () => {
    expect(twoCamps([])).toBeNull();
    expect(twoCamps(chart(0, 0, 0, 0, 0, 0, 0, 0, 0, 0))).toBeNull();
  });

  it("does not depend on the order of the counts", () => {
    expect(twoCamps([...charts.twoCamps].reverse())).toEqual({ high: 4.5, low: 2 });
  });
});

describe("shareNearMostGiven", () => {
  it("is the share of ratings within half a star of the rating most people gave", () => {
    // 4 has the most. 3.5, 4 and 4.5 hold 220 + 400 + 200 of 1,000.
    expect(shareNearMostGiven(charts.tightHump)).toEqual({ around: 4, share: 0.82 });
  });

  it("has less of the scale to count at the top", () => {
    // 5 has the most. Only 4.5 and 5 are within half a star of it.
    expect(shareNearMostGiven(charts.manyFives)).toEqual({ around: 5, share: 0.52 });
  });

  it("takes the higher rating when two tie for the most", () => {
    expect(shareNearMostGiven(charts.closeHumps).around).toBe(4);
  });
});

describe("ratingShape", () => {
  it("says Agreed for one tight hump", () => {
    expect(ratingShape(charts.tightHump)).toEqual({ word: "Agreed", around: 4, share: 0.82 });
  });

  it("says Divided for two camps", () => {
    expect(ratingShape(charts.twoCamps)).toEqual({ word: "Divided", high: 4.5, low: 2 });
    expect(ratingShape(charts.loveOrHate)).toEqual({ word: "Divided", high: 5, low: 0.5 });
  });

  it("says Mixed for a flat chart", () => {
    expect(ratingShape(charts.flat)).toEqual({ word: "Mixed" });
    expect(ratingShape(charts.flatZigzag)).toEqual({ word: "Mixed" });
  });

  it("says Mixed for a hump with a long tail, and for many 5s", () => {
    expect(ratingShape(charts.humpWithTail)).toEqual({ word: "Mixed" });
    expect(ratingShape(charts.humpWithLowBump)).toEqual({ word: "Mixed" });
    expect(ratingShape(charts.manyFives)).toEqual({ word: "Mixed" });
  });

  it("says Mixed for humps too close, or a dip too shallow, to be two camps", () => {
    expect(ratingShape(charts.closeHumps)).toEqual({ word: "Mixed" });
    expect(ratingShape(charts.shallowDip)).toEqual({ word: "Mixed" });
  });

  it("gives no word below the minimum number of ratings", () => {
    const everyoneGave4 = (count: number) => chart(0, 0, 0, 0, 0, 0, 0, count, 0, 0);
    expect(ratingShape(everyoneGave4(EVERYONE_SHAPE_MIN_RATINGS - 1))).toBeNull();
    expect(ratingShape(everyoneGave4(EVERYONE_SHAPE_MIN_RATINGS))).toEqual({ word: "Agreed", around: 4, share: 1 });
    expect(ratingShape([])).toBeNull();
  });
});

describe("shapeMeaning", () => {
  it("says what was found, in plain words", () => {
    expect(shapeMeaning({ word: "Agreed", around: 4, share: 0.82 })).toBe(
      "Most people landed close together: 82% of ratings are within half a star of 4.",
    );
    expect(shapeMeaning({ word: "Divided", high: 4.5, low: 2 })).toBe(
      "Two camps: one around 4.5, one around 2, with fewer ratings between them.",
    );
    expect(shapeMeaning({ word: "Mixed" })).toBe(
      "Ratings are spread along the scale. They are not close around one rating, and not in two camps.",
    );
  });
});

describe("followedAverage", () => {
  const person = (rating: number) => ({ name: `person ${rating}`, color: "#fff", rating });

  it("is the plain average of what the followed people rated the film", () => {
    expect(followedAverage([person(5), person(4.5), person(2)])).toBeCloseTo(3.8333);
    expect(followedAverage([person(3.5)])).toBe(3.5);
  });

  it("is null when none of them rated it", () => {
    expect(followedAverage([])).toBeNull();
  });
});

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

  it("gives the shape of the chart, and none for a handful of ratings", () => {
    expect(scoreFigures(charts.twoCamps).shape?.word).toBe("Divided");
    expect(scoreFigures(countsOf([0.5, 1, 5, 5])).shape).toBeNull();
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
