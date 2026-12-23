import { describe, expect, it } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { ratingValues } from "@/lib/ratings";
import { averageRating, scoreFigures, totalRatings } from "./breakdown";
import { demoPartOf, demoRatingCounts, demoShapes, stableFraction } from "./demo";

const words = { agreed: "Agreed", mixed: "Mixed", divided: "Divided" };

describe("stableFraction", () => {
  it("is the same for the same text, and from 0 to 1", () => {
    expect(stableFraction("orbit:4.5")).toBe(stableFraction("orbit:4.5"));
    expect(stableFraction("orbit:4.5")).not.toBe(stableFraction("orbit:4"));
    expect(stableFraction("orbit:4.5")).toBeGreaterThanOrEqual(0);
    expect(stableFraction("orbit:4.5")).toBeLessThan(1);
  });
});

describe("demoRatingCounts", () => {
  it("gives the same counts every time for the same film", () => {
    for (const film of demoFilms) {
      expect(demoRatingCounts(film)).toEqual(demoRatingCounts(film));
    }
  });

  it("has every half star, lowest first, in whole counts that add up to the film's number of ratings", () => {
    for (const film of demoFilms) {
      const counts = demoRatingCounts(film);
      expect(counts.map(({ rating }) => rating)).toEqual(ratingValues());
      expect(counts.every(({ count }) => Number.isInteger(count) && count >= 0)).toBe(true);
      expect(totalRatings(counts)).toBe(film.ratingCount);
    }
  });

  it("averages close to the film's Everyone score", () => {
    for (const film of demoFilms.filter((one) => one.ratingCount >= 100)) {
      expect(Math.abs(averageRating(demoRatingCounts(film)) - film.everyoneScore)).toBeLessThan(0.05);
    }
  });

  it("gives each film the shape it was given, so every word shows somewhere", () => {
    const shown = new Set<string>();
    for (const film of demoFilms.filter((one) => one.ratingCount >= 100)) {
      const shape = demoShapes[film.id] ?? "mixed";
      expect(scoreFigures(demoRatingCounts(film)).shape?.word, film.id).toBe(words[shape]);
      shown.add(words[shape]);
    }
    expect([...shown].sort()).toEqual(["Agreed", "Divided", "Mixed"]);
  });

  it("gives different films different charts", () => {
    const charts = demoFilms.map((film) => demoRatingCounts({ ...film, ratingCount: 1000 }).map(({ count }) => count).join(" "));
    expect(new Set(charts).size).toBe(demoFilms.length);
  });

  it("counts the ratings the demo really has, without changing the total", () => {
    const film = { id: "orbit", everyoneScore: 3.1, ratingCount: 3 };
    const counts = demoRatingCounts(film, [0.5, 0.5, 5]);
    expect(counts.find(({ rating }) => rating === 0.5)?.count).toBe(2);
    expect(counts.find(({ rating }) => rating === 5)?.count).toBe(1);
    expect(totalRatings(counts)).toBe(3);
  });

  it("never counts more ratings than the film has", () => {
    const film = { id: "swans", everyoneScore: 3.5, ratingCount: 2 };
    expect(totalRatings(demoRatingCounts(film, [4, 4, 4, 4]))).toBe(2);
  });
});

describe("demoPartOf", () => {
  it("is a stable whole number between the two shares of the film's ratings", () => {
    const film = { id: "orbit", ratingCount: 1000 };
    const part = demoPartOf(film, "did not finish", 0.01, 0.05);
    expect(part).toBe(demoPartOf(film, "did not finish", 0.01, 0.05));
    expect(Number.isInteger(part)).toBe(true);
    expect(part).toBeGreaterThanOrEqual(10);
    expect(part).toBeLessThanOrEqual(50);
  });
});
