import { describe, expect, it } from "vitest";
import { HOME_CAROUSEL_SIZE, HOME_REVIEWS_PER_PERSON, HOME_REVIEWS_SHOWN } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoFollowing } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import type { Review } from "@/lib/films/types";
import { buildHomeFeed, lovedByLine } from "./feed";

const review = (id: string, filmId: string, author: string, rating: number, watchedOn = "2025-12-01"): Review => ({
  id,
  filmId,
  author,
  rating,
  watchedOn,
  text: "A review.",
});

describe("buildHomeFeed", () => {
  it("ranks loved films by how many followed people loved them, then by which was loved most lately", () => {
    const reviews = [
      review("1", "orbit", "ann", 5, "2025-12-01"),
      review("2", "motel", "ann", 4, "2025-12-02"),
      review("3", "motel", "bo", 4.5, "2025-12-03"),
      review("4", "halogen", "bo", 5, "2025-12-04"),
    ];
    const feed = buildHomeFeed(demoFilms, reviews, ["ann", "bo"]);
    expect(feed.loved.map((entry) => entry.film.id)).toEqual(["motel", "halogen", "orbit"]);
    expect(feed.loved[0].lovedBy).toEqual(["ann", "bo"]);
  });

  it("leaves out films nobody rated 4 or higher", () => {
    const feed = buildHomeFeed(demoFilms, [review("1", "orbit", "ann", 3.5)], ["ann"]);
    expect(feed.loved).toEqual([]);
  });

  it("ignores people the viewer does not follow", () => {
    const reviews = [review("1", "orbit", "ann", 5), review("2", "motel", "stranger", 5)];
    const feed = buildHomeFeed(demoFilms, reviews, ["ann"]);
    expect(feed.loved.map((entry) => entry.film.id)).toEqual(["orbit"]);
    expect(feed.justWatched.map((entry) => entry.review.author)).toEqual(["ann"]);
  });

  it("uses everyone's reviews for the carousel when the viewer follows nobody", () => {
    const feed = buildHomeFeed(demoFilms, [review("1", "motel", "stranger", 5)], []);
    expect(feed.followsAnyone).toBe(false);
    expect(feed.loved.map((entry) => entry.film.id)).toEqual(["motel"]);
    expect(feed.justWatched).toEqual([]);
    expect(feed.reviews).toEqual([]);
  });

  it("shows each film once in just watched, newest first", () => {
    const reviews = [review("1", "orbit", "ann", 3), review("2", "motel", "ann", 4), review("3", "orbit", "bo", 5)];
    const feed = buildHomeFeed(demoFilms, reviews, ["ann", "bo"]);
    expect(feed.justWatched.map((entry) => entry.review.id)).toEqual(["3", "2"]);
  });

  it("shows the newest reviews first", () => {
    const reviews = [review("1", "orbit", "ann", 3, "2025-12-01"), review("2", "motel", "ann", 4, "2025-12-09")];
    const feed = buildHomeFeed(demoFilms, reviews, ["ann"]);
    expect(feed.reviews.map((entry) => entry.review.id)).toEqual(["2", "1"]);
  });

  it("caps how many reviews one person gets", () => {
    const reviews = ["orbit", "motel", "halogen", "letters"].map((filmId, i) => review(`${i}`, filmId, "ann", 4, `2025-12-1${i}`));
    reviews.push(review("bo", "bus", "bo", 4, "2025-12-01"));
    const feed = buildHomeFeed(demoFilms, reviews, ["ann", "bo"]);
    const byAnn = feed.reviews.filter((entry) => entry.review.author === "ann");
    expect(byAnn).toHaveLength(HOME_REVIEWS_PER_PERSON);
    expect(feed.reviews.some((entry) => entry.review.author === "bo")).toBe(true);
  });

  it("skips reviews of films we do not have", () => {
    const feed = buildHomeFeed(demoFilms, [review("1", "missing", "ann", 5)], ["ann"]);
    expect(feed.justWatched).toEqual([]);
  });

  it("keeps to the configured sizes with the demo data", () => {
    const feed = buildHomeFeed(demoFilms, demoReviews, demoFollowing);
    expect(feed.followsAnyone).toBe(true);
    expect(feed.loved.length).toBeGreaterThan(0);
    expect(feed.loved.length).toBeLessThanOrEqual(HOME_CAROUSEL_SIZE);
    expect(feed.reviews).toHaveLength(HOME_REVIEWS_SHOWN);
  });
});

describe("lovedByLine", () => {
  it("names one person", () => {
    expect(lovedByLine(["marlowe"])).toBe("marlowe loved this");
  });

  it("counts one other", () => {
    expect(lovedByLine(["marlowe", "tessitura"])).toBe("marlowe and 1 other loved this");
  });

  it("counts several others", () => {
    expect(lovedByLine(["marlowe", "tessitura", "reelgrief"])).toBe("marlowe and 2 others loved this");
  });

  it("is empty for nobody", () => {
    expect(lovedByLine([])).toBe("");
  });
});
