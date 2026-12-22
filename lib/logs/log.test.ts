import { describe, expect, it } from "vitest";
import { REVIEW_MAX_CHARS, REVIEW_MIN_CHARS } from "@/lib/config";
import { isFullReview, logSchema, reviewHint } from "./log";

describe("logSchema", () => {
  it("accepts a half-star rating with no review", () => {
    expect(logSchema.safeParse({ filmId: "orbit", rating: 3.5, text: "" }).success).toBe(true);
  });

  it("rejects ratings that are not on a half star", () => {
    for (const rating of [0, 0.25, 5.5, -1, Number.NaN]) {
      expect(logSchema.safeParse({ filmId: "orbit", rating, text: "" }).success).toBe(false);
    }
  });

  it("rejects a missing film and a review that is too long", () => {
    expect(logSchema.safeParse({ filmId: "", rating: 4, text: "" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "a".repeat(REVIEW_MAX_CHARS + 1) }).success).toBe(false);
  });

  it("trims the review", () => {
    expect(logSchema.parse({ filmId: "orbit", rating: 4, text: "  good  " }).text).toBe("good");
  });
});

describe("isFullReview", () => {
  it("needs the minimum length after trimming", () => {
    expect(isFullReview("a".repeat(REVIEW_MIN_CHARS))).toBe(true);
    expect(isFullReview("a".repeat(REVIEW_MIN_CHARS - 1))).toBe(false);
    expect(isFullReview(" ".repeat(REVIEW_MIN_CHARS + 50))).toBe(false);
  });
});

describe("reviewHint", () => {
  it("says the review is optional when the box is empty", () => {
    expect(reviewHint("   ")).toMatch(/^Optional/);
  });

  it("counts down the characters left", () => {
    expect(reviewHint("a".repeat(REVIEW_MIN_CHARS - 12))).toMatch(/^12 more characters to publish/);
    expect(reviewHint("a".repeat(REVIEW_MIN_CHARS - 1))).toMatch(/^1 more character to publish/);
  });

  it("says when the review is ready", () => {
    expect(reviewHint("a".repeat(REVIEW_MIN_CHARS))).toMatch(/^Ready to publish/);
  });
});
