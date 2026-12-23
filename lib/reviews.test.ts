import { describe, expect, it } from "vitest";
import { REVIEW_OPENING_CHARS } from "./config";
import { canPublish, isValidRating, openingLine, openingWords, SPOILER_NOTICE } from "./reviews";

describe("canPublish", () => {
  it("accepts a review of any length", () => {
    expect(canPublish("Loved the ending.")).toBe(true);
    expect(canPublish("a")).toBe(true);
    expect(canPublish("a".repeat(5000))).toBe(true);
  });

  it("refuses nothing at all, and nothing but spaces", () => {
    expect(canPublish("")).toBe(false);
    expect(canPublish("  \n\t ")).toBe(false);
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

  it("says a covered review contains spoilers, in the words the owner chose", () => {
    expect(SPOILER_NOTICE).toBe("This review contains spoilers.");
  });

  it("is the short line, and none of the review, when it is marked as a spoiler", () => {
    expect(openingWords({ text: "She was the guest all along.", spoilers: true })).toBe(SPOILER_NOTICE);
  });
});

describe("openingLine", () => {
  it("is the first paragraph", () => {
    expect(openingLine({ text: "The gloves are the whole film.\n\nWhat I’d forgotten is the glass." })).toBe("The gloves are the whole film.");
  });

  it("never carries the words of a review marked as a spoiler", () => {
    expect(openingLine({ text: "She dies at the end.", spoilers: true })).toBe(SPOILER_NOTICE);
  });

  it("is cut short by whole characters", () => {
    const line = openingLine({ text: "🎬".repeat(REVIEW_OPENING_CHARS + 50) });
    expect([...line]).toHaveLength(REVIEW_OPENING_CHARS);
    expect(line).toBe("🎬".repeat(REVIEW_OPENING_CHARS));
  });
});
