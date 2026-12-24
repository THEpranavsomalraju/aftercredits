import { describe, expect, it } from "vitest";
import { toShownReview } from "./shown";
import { cursorSchema, reviewsRequestSchema, writeCursor, type PublicReview } from "./wire";

const ID = "00000000-0000-4000-8000-000000000001";

describe("the cursor of a page of reviews", () => {
  it("reads back exactly what was written, with a watch day and without one", () => {
    for (const cursor of [
      { watchedOn: "2026-12-20", madeAt: "2026-12-22T19:30:00.123456Z", id: ID },
      { watchedOn: null, madeAt: "1999-02-28T00:00:00.000000Z", id: ID },
    ]) {
      expect(cursorSchema.parse(writeCursor(cursor))).toEqual(cursor);
    }
  });

  it("refuses anything it did not write", () => {
    for (const text of ["", "~~", "-~-~-", `2026-12-20~2026-12-22T19:30:00.123Z~${ID}`, `2026-02-30~2026-12-22T19:30:00.123456Z~${ID}`, `-~2026-12-22T24:00:00.000000Z~${ID}`]) {
      expect(cursorSchema.safeParse(text).success, text).toBe(false);
    }
  });
});

describe("the film in the address of the reviews route", () => {
  it("is tmdb- and a TMDB id, and nothing else", () => {
    expect(reviewsRequestSchema.parse({ filmId: "tmdb-27205" })).toEqual({ filmId: 27205, tab: "reviews" });
    for (const filmId of ["27205", "tmdb-", "tmdb-0", "tmdb-027", "tmdb-1234567890", "orbit", "TMDB-27205", " tmdb-27205"]) {
      expect(reviewsRequestSchema.safeParse({ filmId }).success, filmId).toBe(false);
    }
  });
});

describe("toShownReview", () => {
  const review: PublicReview = {
    id: ID,
    filmId: "tmdb-27205",
    author: { username: "tess", displayName: "Tess Okafor" },
    text: "Left at the hour mark.",
    spoilers: false,
    rewatch: false,
    didNotFinish: true,
  };

  it("draws the writer by their username, and leaves out what the review does not have", () => {
    expect(toShownReview(review)).toEqual({ id: ID, filmId: "tmdb-27205", author: "tess", authorHasPage: true, text: "Left at the hour mark.", didNotFinish: true });
  });

  it("keeps everything a review has", () => {
    const full: PublicReview = { ...review, rating: 4.5, spoilers: true, watchedOn: "2026-12-20", howWatched: "35mm", cut: "restoration", versionNote: "Archive print", where: "Prism Cinema", rewatch: true, didNotFinish: false };
    expect(toShownReview(full)).toEqual({
      id: ID,
      filmId: "tmdb-27205",
      author: "tess",
      authorHasPage: true,
      rating: 4.5,
      text: "Left at the hour mark.",
      spoilers: true,
      watchedOn: "2026-12-20",
      howWatched: "35mm",
      cut: "restoration",
      versionNote: "Archive print",
      where: "Prism Cinema",
      rewatch: true,
    });
  });
});
