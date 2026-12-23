import { describe, expect, it } from "vitest";
import { RATING_MAX, RATING_MIN, TASTE_SCORE_DOUBT } from "@/lib/config";
import { buildTasteLayers, guessFromUsual, guessRating, personLiftFrom, type TasteLayers, type TasteRating } from "./score";

// Ann gives every film one star more than Ben, and both like Cars one star more than Up.
const ratings: TasteRating[] = [
  { userId: "ann", filmId: "cars", value: 5 },
  { userId: "ann", filmId: "up", value: 4 },
  { userId: "ben", filmId: "cars", value: 4 },
  { userId: "ben", filmId: "up", value: 3 },
];

// Each film and each person has two ratings here, and their differences add up to 1 star or -1 star.
const LIFT = 1 / (2 + TASTE_SCORE_DOUBT);

function layersOf(list: TasteRating[]): TasteLayers {
  const layers = buildTasteLayers(list);
  if (!layers) throw new Error("Expected layers");
  return layers;
}

describe("buildTasteLayers", () => {
  it("has nothing to say without ratings", () => {
    expect(buildTasteLayers([])).toBeNull();
  });

  it("finds the average of every rating", () => {
    expect(layersOf(ratings).usual).toBe(4);
  });

  it("lifts the film people liked more, and lowers the other", () => {
    const { filmLifts } = layersOf(ratings);
    expect(filmLifts.get("cars")).toBeCloseTo(LIFT);
    expect(filmLifts.get("up")).toBeCloseTo(-LIFT);
  });

  it("lifts a generous grader, and lowers a tough one", () => {
    const { personLifts } = layersOf(ratings);
    expect(personLifts.get("ann")).toBeCloseTo(LIFT);
    expect(personLifts.get("ben")).toBeCloseTo(-LIFT);
  });

  it("trusts many ratings more than one", () => {
    const fans = Array.from({ length: 50 }, (_, i) => ({ userId: `fan ${i}`, filmId: "loved by many", value: 5 }));
    const others = Array.from({ length: 51 }, (_, i) => ({ userId: `other ${i}`, filmId: "plain", value: 3 }));
    const { filmLifts } = layersOf([...fans, ...others, { userId: "one fan", filmId: "loved by one", value: 5 }]);
    expect(filmLifts.get("loved by one")).toBeGreaterThan(0);
    expect(filmLifts.get("loved by many")).toBeGreaterThan(filmLifts.get("loved by one")! * 2);
  });

  it("does not call a person generous for rating a great film the way everyone does", () => {
    const crowd = (filmId: string, value: number) =>
      Array.from({ length: 200 }, (_, i) => ({ userId: `${filmId} ${i}`, filmId, value }));
    const { personLifts } = layersOf([...crowd("great", 5), ...crowd("poor", 2)]);
    expect(personLifts.get("great 0")).toBeCloseTo(0, 1);
    expect(personLifts.get("poor 0")).toBeCloseTo(0, 1);
  });
});

describe("guessRating", () => {
  const layers = layersOf(ratings);

  it("adds the film and the person to the usual rating", () => {
    expect(guessRating(layers, "ann", "cars")).toBeCloseTo(4 + 2 * LIFT);
    expect(guessRating(layers, "ben", "up")).toBeCloseTo(4 - 2 * LIFT);
  });

  it("uses only the person for a film nobody has rated", () => {
    expect(guessRating(layers, "ann", "new film")).toBeCloseTo(4 + LIFT);
  });

  it("uses only the film for a person with no ratings", () => {
    expect(guessRating(layers, "new person", "cars")).toBeCloseTo(4 + LIFT);
  });

  it("falls back to the usual rating when both are new", () => {
    expect(guessRating(layers, "new person", "new film")).toBe(4);
  });

  it("stays on the rating scale", () => {
    const extreme: TasteLayers = {
      usual: 3,
      filmLifts: new Map([["best", 2], ["worst", -2]]),
      personLifts: new Map([["generous", 2], ["tough", -2]]),
    };
    expect(guessRating(extreme, "generous", "best")).toBe(RATING_MAX);
    expect(guessRating(extreme, "tough", "worst")).toBe(RATING_MIN);
  });
});

describe("personLiftFrom", () => {
  it("is the average difference, pulled toward 0 by the doubt", () => {
    expect(personLiftFrom([1, 1, 1, 1, 1])).toBeCloseTo(5 / (5 + TASTE_SCORE_DOUBT));
    expect(personLiftFrom([-1, 0.5])).toBeCloseTo(-0.5 / (2 + TASTE_SCORE_DOUBT));
  });

  it("is 0 for a person with no ratings", () => {
    expect(personLiftFrom([])).toBe(0);
  });

  it("gives what buildTasteLayers gives the same person", () => {
    // Three others give each film 3, 4 and 5, and ann gives each a 5. Every film averages 4.25, so no film is lifted.
    const films = ["a", "b", "c"];
    const others = films.flatMap((filmId) => [3, 4, 5].map((value, index) => ({ userId: `other-${index}`, filmId, value })));
    const anns = films.map((filmId) => ({ userId: "ann", filmId, value: 5 }));
    const layers = buildTasteLayers([...others, ...anns]);
    expect(layers?.personLifts.get("ann")).toBeCloseTo(personLiftFrom([0.75, 0.75, 0.75]));
  });
});

describe("guessFromUsual", () => {
  it("adds the person's lift to the film's usual rating", () => {
    expect(guessFromUsual(3.8, -0.3)).toBeCloseTo(3.5);
  });

  it("stays on the rating scale", () => {
    expect(guessFromUsual(4.8, 1)).toBe(RATING_MAX);
    expect(guessFromUsual(0.7, -1)).toBe(RATING_MIN);
  });
});
