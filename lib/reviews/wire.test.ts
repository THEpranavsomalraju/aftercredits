import { describe, expect, it } from "vitest";
import { toShownReview } from "./shown";
import { cursorSchema, reviewsAddress, reviewsRequestSchema, reviewTabFrom, REVIEWS_SECTION_ID, writeCursor, type PublicReview } from "./wire";

const ID = "00000000-0000-4000-8000-000000000001";

describe("the address of a tab of a film's reviews", () => {
  const film = "/films/tmdb-27205";

  it("names the section, so the film's page opens on the reviews and not at its top", () => {
    expect(reviewsAddress(film)).toBe("/films/tmdb-27205#reviews");
    expect(reviewsAddress(film, "reviews")).toBe("/films/tmdb-27205#reviews");
    expect(reviewsAddress(film, "thoughts")).toBe("/films/tmdb-27205?tab=thoughts#reviews");
  });

  it("is read back as the same tab and the same section", () => {
    for (const tab of ["reviews", "thoughts"] as const) {
      const address = new URL(reviewsAddress(film, tab), "https://example.com");
      expect(address.pathname).toBe(film);
      expect(reviewTabFrom(address.searchParams.get("tab") ?? undefined)).toBe(tab);
      expect(address.hash).toBe(`#${REVIEWS_SECTION_ID}`);
    }
  });
});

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

describe("the cursor of a page in the reader's order", () => {
  const place = { watchedOn: "2026-12-20", madeAt: "2026-12-22T19:30:00.123456Z", id: ID };
  const after = (text: string) => reviewsRequestSchema.parse({ filmId: "tmdb-27205", after: text }).after;

  it("reads back exactly what was written, among the followed and after them, and apart from a newest-first one", () => {
    for (const cursor of [{ ...place, followed: true }, { ...place, followed: false }, { ...place, watchedOn: null, followed: true }, place]) {
      expect(after(writeCursor(cursor))).toEqual(cursor);
    }
    expect(new Set([place, { ...place, followed: true }, { ...place, followed: false }].map(writeCursor)).size).toBe(3);
  });

  it("is refused wherever only newest first is paged", () => {
    expect(cursorSchema.safeParse(writeCursor({ ...place, followed: true })).success).toBe(false);
    expect(cursorSchema.safeParse(writeCursor({ ...place, followed: false })).success).toBe(false);
  });

  it("is refused with order=newest and with Thoughts, which a newest-first cursor is not", () => {
    const [forReader, newest] = [writeCursor({ ...place, followed: false }), writeCursor(place)];
    const asks = (more: object) => reviewsRequestSchema.safeParse({ filmId: "tmdb-27205", ...more }).success;
    expect(asks({ after: forReader })).toBe(true);
    expect(asks({ after: forReader, order: "newest" })).toBe(false);
    expect(asks({ after: forReader, tab: "thoughts" })).toBe(false);
    expect(asks({ after: newest })).toBe(true);
    expect(asks({ after: newest, order: "newest" })).toBe(true);
    expect(asks({ after: newest, tab: "thoughts" })).toBe(true);
    expect(asks({ order: "reader" })).toBe(false);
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

  it("says the reader follows the writer only when they do", () => {
    expect(toShownReview({ ...review, followed: true })).toMatchObject({ followed: true });
    expect(toShownReview(review)).not.toHaveProperty("followed");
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
