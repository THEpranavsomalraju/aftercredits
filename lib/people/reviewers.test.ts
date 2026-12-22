import { describe, expect, it } from "vitest";
import { PEOPLE_RECENT_FILMS } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoPeople } from "@/lib/demo/people";
import { demoReviews } from "@/lib/demo/reviews";
import type { Person, Review } from "@/lib/films/types";
import { buildReviewers, reviewerFacts } from "./reviewers";

const person = (name: string): Person => ({ name, color: "#ffffff" });

const review = (id: string, filmId: string, author: string, helpfulCount = 0): Review => ({
  id,
  filmId,
  author,
  rating: 4,
  helpfulCount,
  text: "A review.",
});

const names = (people: Person[], reviews: Review[]) =>
  buildReviewers(people, demoFilms, reviews).map((reviewer) => reviewer.person.name);

describe("buildReviewers", () => {
  it("ranks people by the Helpful votes on all of their reviews", () => {
    const reviews = [
      review("1", "orbit", "ann", 30),
      review("2", "orbit", "bo", 20),
      review("3", "motel", "bo", 20),
      review("4", "orbit", "cy", 5),
    ];
    const reviewers = buildReviewers([person("ann"), person("bo"), person("cy")], demoFilms, reviews);
    expect(reviewers.map((reviewer) => reviewer.person.name)).toEqual(["bo", "ann", "cy"]);
    expect(reviewers[0]).toMatchObject({ reviewCount: 2, helpfulCount: 40 });
  });

  it("puts the person with more reviews first on a tie", () => {
    const reviews = [review("1", "orbit", "ann", 10), review("2", "orbit", "bo", 4), review("3", "motel", "bo", 6)];
    expect(names([person("ann"), person("bo")], reviews)).toEqual(["bo", "ann"]);
  });

  it("goes by name when votes and review counts are both tied", () => {
    const reviews = [review("1", "orbit", "zed", 10), review("2", "orbit", "ann", 10)];
    expect(names([person("zed"), person("ann")], reviews)).toEqual(["ann", "zed"]);
  });

  it("leaves out a person with no reviews", () => {
    expect(names([person("ann"), person("quiet")], [review("1", "orbit", "ann")])).toEqual(["ann"]);
  });

  it("returns nothing when there are no people or no reviews", () => {
    expect(buildReviewers([], demoFilms, [review("1", "orbit", "ann")])).toEqual([]);
    expect(buildReviewers([person("ann")], demoFilms, [])).toEqual([]);
  });

  it("shows recent films newest first, up to the cap", () => {
    const filmIds = demoFilms.slice(0, PEOPLE_RECENT_FILMS + 2).map((film) => film.id);
    const reviews = filmIds.map((filmId, index) => review(String(index), filmId, "ann"));
    const [ann] = buildReviewers([person("ann")], demoFilms, reviews);
    expect(ann.recent).toHaveLength(PEOPLE_RECENT_FILMS);
    expect(ann.recent.map((entry) => entry.film.id)).toEqual(filmIds.reverse().slice(0, PEOPLE_RECENT_FILMS));
    expect(ann.reviewCount).toBe(PEOPLE_RECENT_FILMS + 2);
  });

  it("shows a film once when a person reviewed it twice, with the newer review", () => {
    const reviews = [review("old", "orbit", "ann"), review("2", "motel", "ann"), review("new", "orbit", "ann")];
    const [ann] = buildReviewers([person("ann")], demoFilms, reviews);
    expect(ann.recent.map((entry) => entry.review.id)).toEqual(["new", "2"]);
  });

  it("skips reviews of films it does not know, in the films and in the counts", () => {
    const reviews = [review("1", "orbit", "ann", 3), review("2", "not-a-film", "ann", 500)];
    const [ann] = buildReviewers([person("ann")], demoFilms, reviews);
    expect(ann.recent.map((entry) => entry.film.id)).toEqual(["orbit"]);
    expect(ann).toMatchObject({ reviewCount: 1, helpfulCount: 3 });
    expect(ann.mostHelpful.review.id).toBe("1");
  });

  it("leaves out a person whose every review is of an unknown film", () => {
    expect(names([person("ann")], [review("1", "not-a-film", "ann", 9)])).toEqual([]);
  });

  it("picks each person's most helpful review", () => {
    const reviews = [review("1", "orbit", "ann", 2), review("2", "motel", "ann", 40), review("3", "halogen", "ann", 7)];
    const [ann] = buildReviewers([person("ann")], demoFilms, reviews);
    expect(ann.mostHelpful.review.id).toBe("2");
    expect(ann.mostHelpful.film.id).toBe("motel");
  });

  it("lists every demo person who wrote a review, most helpful first", () => {
    const reviewers = buildReviewers(demoPeople, demoFilms, demoReviews);
    const votes = reviewers.map((reviewer) => reviewer.helpfulCount);
    expect(reviewers.length).toBeGreaterThan(0);
    expect(votes).toEqual([...votes].sort((a, b) => b - a));
  });
});

describe("reviewerFacts", () => {
  it("says how many reviews and how often they were found helpful", () => {
    expect(reviewerFacts(3, 1512)).toBe("3 reviews, found helpful 1,512 times");
  });

  it("uses the singular for one", () => {
    expect(reviewerFacts(1, 1)).toBe("1 review, found helpful 1 time");
  });

  it("says nothing about Helpful votes when there are none", () => {
    expect(reviewerFacts(2, 0)).toBe("2 reviews");
  });
});
