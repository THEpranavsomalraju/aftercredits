import { describe, expect, it } from "vitest";
import { MORE_LIKE_THIS_COUNT } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoReviews } from "@/lib/demo/reviews";
import { moreFromWriter, moreLikeThis, neighbours, notForMeLast, orderForReader, reviewsOf } from "./detail";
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

  it("puts a writer the reader pressed “Not for me” on last, even one they follow or match", () => {
    const reader = { following: ["pal", "friend"], matches: { far: 20, close: 80 } };
    expect(ids(orderForReader(newest, reader, ["friend"]))).toEqual(["1", "2", "4", "5", "0", "3"]);
    expect(ids(orderForReader(newest, reader, ["close", "stranger"]))).toEqual(["3", "1", "4", "0", "5", "2"]);
  });

  it("puts such a writer last with no reader too, and leaves the rest newest first", () => {
    expect(ids(orderForReader(newest, null, ["far"]))).toEqual(["5", "3", "2", "1", "0", "4"]);
  });

  it("changes nothing for a marked writer who wrote none of these", () => {
    expect(ids(orderForReader(newest, null, ["nobody_here"]))).toEqual(ids(newest));
  });
});

describe("notForMeLast", () => {
  const feed = [review("a", "ann", "2025-12-03"), review("b", "bo", "2025-12-02"), review("c", "ann", "2025-12-01"), review("d", "cy", "2025-11-30")];
  const writerOf = (one: Review) => one.author;

  it("moves the marked writers' reviews to the end and keeps every other order", () => {
    expect(notForMeLast(feed, writerOf, ["ann"]).map((one) => one.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("is the very same list when nobody here is marked", () => {
    expect(notForMeLast(feed, writerOf, [])).toBe(feed);
    expect(notForMeLast(feed, writerOf, ["someone_else"])).toBe(feed);
  });
});

describe("neighbours", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("gives the reviews either side", () => {
    expect(neighbours(list, "b")).toEqual({ previous: { id: "a" }, next: { id: "c" } });
  });

  it("has no previous at the start and no next at the end", () => {
    expect(neighbours(list, "a")).toEqual({ previous: null, next: { id: "b" } });
    expect(neighbours(list, "c")).toEqual({ previous: { id: "b" }, next: null });
  });

  it("has neither for a review alone, or one that is not in the list", () => {
    expect(neighbours([{ id: "a" }], "a")).toEqual({ previous: null, next: null });
    expect(neighbours(list, "z")).toEqual({ previous: null, next: null });
    expect(neighbours([], "a")).toEqual({ previous: null, next: null });
  });

  it("follows the order made for the reader, so “Not for me” changes what comes next", () => {
    const newest = [review("3", "ann", "2025-12-03"), review("2", "bo", "2025-12-02"), review("1", "cy", "2025-12-01")];
    expect(neighbours(orderForReader(newest, null), "3").next?.id).toBe("2");
    expect(neighbours(orderForReader(newest, null, ["bo"]), "3").next?.id).toBe("1");
  });
});

describe("moreFromWriter", () => {
  // Oldest first, as the reviews are kept.
  const all = [
    review("1", "ann", "2025-11-01"),
    review("2", "bo", "2025-11-02"),
    review("3", "ann", "2025-11-03"),
    review("4", "ann", "2025-11-04"),
    review("5", "ann", "2025-11-05"),
    review("6", "ann", "2025-11-06"),
  ];

  it("gives the writer's other reviews, newest first, and no more than asked", () => {
    expect(moreFromWriter(all, all[2], 3).map((one) => one.id)).toEqual(["6", "5", "4"]);
  });

  it("never includes the review itself or another writer's", () => {
    const more = moreFromWriter(all, all[5], 10).map((one) => one.id);
    expect(more).toEqual(["5", "4", "3", "1"]);
  });

  it("is empty for a writer with one review", () => {
    expect(moreFromWriter(all, all[1], 3)).toEqual([]);
  });
});
