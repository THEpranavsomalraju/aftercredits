import { describe, expect, it } from "vitest";
import { MORE_LIKE_THIS_COUNT } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoReviews } from "@/lib/demo/reviews";
import { moreLikeThis, orderForReader, reviewsOf } from "./detail";
import type { Review } from "./types";

const film = (id: string) => demoFilms.find((one) => one.id === id)!;

describe("moreLikeThis", () => {
  it("never suggests the film itself", () => {
    const picks = moreLikeThis(demoFilms, film("motel"));
    expect(picks).toHaveLength(MORE_LIKE_THIS_COUNT);
    expect(picks.map((pick) => pick.id)).not.toContain("motel");
  });

  it("puts the same genre first, highest rated first", () => {
    const picks = moreLikeThis(demoFilms, film("motel"));
    const dramas = demoFilms
      .filter((one) => one.genre === "Drama" && one.id !== "motel")
      .sort((a, b) => b.everyoneScore - a.everyoneScore);
    expect(picks.map((pick) => pick.id)).toEqual(dramas.slice(0, MORE_LIKE_THIS_COUNT).map((one) => one.id));
  });

  it("fills up with other genres when the genre runs out", () => {
    const picks = moreLikeThis(demoFilms, film("orbit"));
    expect(picks).toHaveLength(MORE_LIKE_THIS_COUNT);
  });

  it("is empty when there is no other film", () => {
    expect(moreLikeThis([film("orbit")], film("orbit"))).toEqual([]);
  });
});

const review = (id: string, author: string, watchedOn: string): Review => ({
  id,
  filmId: "orbit",
  author,
  rating: 4,
  watchedOn,
  text: "A review.",
});

describe("reviewsOf", () => {
  it("keeps only that film's reviews, newest first", () => {
    const reviews = reviewsOf(demoReviews, "orbit");
    expect(reviews.length).toBeGreaterThan(1);
    expect(reviews.every((one) => one.filmId === "orbit")).toBe(true);
    const days = reviews.map((one) => one.watchedOn);
    expect(days).toEqual([...days].sort().reverse());
  });

  it("puts the one added later first when two were watched the same day", () => {
    const reviews = reviewsOf([review("1", "ann", "2025-12-01"), review("2", "bo", "2025-12-01")], "orbit");
    expect(reviews.map((one) => one.id)).toEqual(["2", "1"]);
  });

  it("is empty for a film nobody reviewed", () => {
    expect(reviewsOf(demoReviews, "no-such-film")).toEqual([]);
  });
});

describe("orderForReader", () => {
  // Newest first, as reviewsOf gives them.
  const newest = [
    review("5", "stranger", "2025-12-05"),
    review("4", "far", "2025-12-04"),
    review("3", "friend", "2025-12-03"),
    review("2", "close", "2025-12-02"),
    review("1", "pal", "2025-12-01"),
    review("0", "other", "2025-11-30"),
  ];
  const ids = (reviews: Review[]) => reviews.map((one) => one.id);

  it("puts people the reader follows first, then the closest taste, then the rest, each newest first", () => {
    const reader = { following: ["pal", "friend"], matches: { far: 20, close: 80 } };
    expect(ids(orderForReader(newest, reader))).toEqual(["3", "1", "2", "4", "5", "0"]);
  });

  it("orders people the reader follows by date, not by their match", () => {
    const reader = { following: ["pal", "friend"], matches: { pal: 99, friend: 5 } };
    expect(ids(orderForReader(newest, reader)).slice(0, 2)).toEqual(["3", "1"]);
  });

  it("is newest first with no reader", () => {
    expect(orderForReader(newest, null)).toBe(newest);
  });

  it("is newest first when the reader follows nobody and has no match", () => {
    expect(ids(orderForReader(newest, { following: [], matches: {} }))).toEqual(ids(newest));
  });

  it("goes follows then newest when there is no match", () => {
    expect(ids(orderForReader(newest, { following: ["pal"], matches: {} }))).toEqual(["1", "5", "4", "3", "2", "0"]);
  });

  it("does not count a match of zero or less", () => {
    expect(ids(orderForReader(newest, { following: [], matches: { other: 0, pal: -12 } }))).toEqual(ids(newest));
  });

  it("puts writers with the same match newest first", () => {
    const reader = { following: [], matches: { other: 50, close: 50 } };
    expect(ids(orderForReader(newest, reader)).slice(0, 2)).toEqual(["2", "0"]);
  });

  it("leaves the list it was given as it was", () => {
    const before = ids(newest);
    orderForReader(newest, { following: ["other"], matches: {} });
    expect(ids(newest)).toEqual(before);
  });
});
