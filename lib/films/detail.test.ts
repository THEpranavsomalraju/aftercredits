import { describe, expect, it } from "vitest";
import { MORE_LIKE_THIS_COUNT } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoReviews } from "@/lib/demo/reviews";
import { moreLikeThis, reviewsOf } from "./detail";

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

describe("reviewsOf", () => {
  it("keeps only that film's reviews, most helpful first", () => {
    const reviews = reviewsOf(demoReviews, "orbit");
    expect(reviews.length).toBeGreaterThan(1);
    expect(reviews.every((review) => review.filmId === "orbit")).toBe(true);
    const counts = reviews.map((review) => review.helpfulCount);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it("is empty for a film nobody reviewed", () => {
    expect(reviewsOf(demoReviews, "no-such-film")).toEqual([]);
  });
});
