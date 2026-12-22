import { describe, expect, it } from "vitest";
import { REVIEW_LONGER_CHARS } from "./config";
import { canPublish, charsToPublish, isLongerReview, isValidRating, openingWords, SPOILER_NOTICE } from "./reviews";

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

describe("isLongerReview", () => {
  it("refuses text one character under the length", () => {
    expect(isLongerReview("a".repeat(REVIEW_LONGER_CHARS - 1))).toBe(false);
  });

  it("accepts text of exactly the length", () => {
    expect(isLongerReview("a".repeat(REVIEW_LONGER_CHARS))).toBe(true);
  });

  it("accepts text over the length", () => {
    expect(isLongerReview("a".repeat(REVIEW_LONGER_CHARS + 1))).toBe(true);
  });

  it("ignores spaces at the ends", () => {
    expect(isLongerReview("  " + "a".repeat(REVIEW_LONGER_CHARS - 2) + "  ")).toBe(false);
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

describe("openingWords", () => {
  it("is the review's own words when it gives nothing away", () => {
    expect(openingWords({ text: "The pink light fades." })).toBe("The pink light fades.");
    expect(openingWords({ text: "The pink light fades.", spoilers: false })).toBe("The pink light fades.");
  });

  it("is the short line, and none of the review, when it gives away the plot", () => {
    expect(openingWords({ text: "She was the guest all along.", spoilers: true })).toBe(SPOILER_NOTICE);
  });
});
