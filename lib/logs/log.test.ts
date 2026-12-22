import { describe, expect, it } from "vitest";
import { REVIEW_MAX_CHARS, REVIEW_MIN_CHARS } from "@/lib/config";
import { FILM_CUTS, HOW_WATCHED } from "@/lib/config";
import { logSchema, logStatus, reviewHint, watchDetailsLine } from "./log";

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

  it("accepts every way of watching and every cut", () => {
    for (const { id } of HOW_WATCHED) {
      expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", howWatched: id }).success).toBe(true);
    }
    for (const { id } of FILM_CUTS) {
      expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", cut: id }).success).toBe(true);
    }
  });

  it("keeps both details when both are sent, and leaves them out when neither is", () => {
    const both = logSchema.parse({ filmId: "orbit", rating: 4, text: "", howWatched: "70mm", cut: "directors" });
    expect(both.howWatched).toBe("70mm");
    expect(both.cut).toBe("directors");

    const neither = logSchema.parse({ filmId: "orbit", rating: 4, text: "" });
    expect(neither.howWatched).toBeUndefined();
    expect(neither.cut).toBeUndefined();
  });

  it("rejects a way of watching or a cut that is not on the list", () => {
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", howWatched: "imax" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", cut: "On 70mm" }).success).toBe(false);
    expect(logSchema.safeParse({ filmId: "orbit", rating: 4, text: "", howWatched: null }).success).toBe(false);
  });
});

describe("watchDetailsLine", () => {
  it("joins both details, with the cut in lower case", () => {
    expect(watchDetailsLine({ howWatched: "70mm", cut: "directors" })).toBe("On 70mm, director\u2019s cut");
    expect(watchDetailsLine({ howWatched: "home", cut: "theatrical" })).toBe("At home, theatrical");
  });

  it("shows one detail on its own", () => {
    expect(watchDetailsLine({ howWatched: "cinema" })).toBe("In a cinema");
    expect(watchDetailsLine({ cut: "restoration", howWatched: null })).toBe("Restoration");
  });

  it("is empty when neither is set", () => {
    expect(watchDetailsLine({})).toBe("");
    expect(watchDetailsLine({ howWatched: null, cut: null })).toBe("");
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

describe("logStatus", () => {
  it("names the three kinds of log", () => {
    expect(logStatus("a".repeat(REVIEW_MIN_CHARS))).toBe("Reviewed");
    expect(logStatus("Loved the ending.")).toBe("Private note");
    expect(logStatus("  ")).toBe("No review yet");
  });
});
