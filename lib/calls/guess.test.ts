import { describe, expect, it } from "vitest";
import {
  EVERYONE_MIN_RATINGS,
  GUESS_MIN_RATINGS,
  GUESS_RATINGS_READ,
  RATING_MAX,
  RATING_MIN,
  TASTE_SCORE_DOUBT,
  TMDB_AVERAGE_MIN_VOTES,
} from "@/lib/config";
import type { MyLog } from "@/lib/logs/mine";
import {
  gradingOf,
  guessLine,
  leftOutLine,
  noGuessLine,
  ratedFilms,
  siteGuess,
  toOneDecimal,
  usualRatingOf,
  type Grading,
  type RatedFilm,
  type UsualRating,
} from "./guess";

const everyone = (value: number): UsualRating => ({ value, from: "everyone" });

/** `count` rated films, each rated `lift` above what it usually gets. */
function rated(count: number, lift: number, usual = 3): RatedFilm[] {
  return Array.from({ length: count }, () => ({ rating: usual + lift, usual }));
}

describe("usualRatingOf", () => {
  const tmdbRating = { average: 7.8, votes: TMDB_AVERAGE_MIN_VOTES };

  it("is the Everyone score where the film has one", () => {
    expect(usualRatingOf({ everyoneScore: 3.8, ratingCount: EVERYONE_MIN_RATINGS, tmdbRating })).toEqual({ value: 3.8, from: "everyone" });
  });

  it("is TMDB's average turned into stars where the film has no Everyone score", () => {
    const usual = usualRatingOf({ everyoneScore: 5, ratingCount: EVERYONE_MIN_RATINGS - 1, tmdbRating });
    expect(usual?.from).toBe("tmdb");
    expect(usual?.value).toBeCloseTo(3.9);
  });

  it("is nothing when too few people voted on TMDB", () => {
    const few = { average: 9, votes: TMDB_AVERAGE_MIN_VOTES - 1 };
    expect(usualRatingOf({ everyoneScore: 0, ratingCount: 0, tmdbRating: few })).toBeNull();
  });

  it("is nothing for a film with neither", () => {
    expect(usualRatingOf({ everyoneScore: 0, ratingCount: 0 })).toBeNull();
  });

  it("keeps a very low TMDB average on the rating scale", () => {
    const low = { average: 0.4, votes: TMDB_AVERAGE_MIN_VOTES };
    expect(usualRatingOf({ everyoneScore: 0, ratingCount: 0, tmdbRating: low })?.value).toBe(RATING_MIN);
  });
});

describe("gradingOf", () => {
  it("is how far the person's ratings sit from the usual ones, pulled toward zero by the doubt", () => {
    const count = 15;
    expect(gradingOf(rated(count, -1)).lift).toBeCloseTo(-count / (count + TASTE_SCORE_DOUBT));
    expect(gradingOf(rated(count, 1)).lift).toBeCloseTo(count / (count + TASTE_SCORE_DOUBT));
  });

  it("trusts few ratings less than many", () => {
    expect(gradingOf(rated(GUESS_MIN_RATINGS, 1)).lift).toBeLessThan(gradingOf(rated(40, 1)).lift);
  });

  it("counts the films it read and the ones it could not", () => {
    expect(gradingOf(rated(3, 0), 2)).toEqual({ lift: 0, ratings: 3, leftOut: 2 });
    expect(gradingOf([])).toEqual({ lift: 0, ratings: 0, leftOut: 0 });
  });
});

describe("siteGuess", () => {
  const level: Grading = { lift: 0, ratings: GUESS_MIN_RATINGS, leftOut: 0 };

  it("is the film's usual rating for a person who grades level with everyone", () => {
    expect(siteGuess({ usual: everyone(3.5), grading: level })).toMatchObject({ kind: "guess", value: 3.5, lift: 0 });
  });

  it("goes down for a tough grader and up for a generous one", () => {
    expect(siteGuess({ usual: everyone(3.5), grading: { ...level, lift: -0.84, ratings: 15 } })).toMatchObject({ value: 2.7, lift: -0.8, ratings: 15 });
    expect(siteGuess({ usual: everyone(3.5), grading: { ...level, lift: 0.76 } })).toMatchObject({ value: 4.3, lift: 0.8 });
  });

  it("is to one decimal, not to a half star", () => {
    expect(siteGuess({ usual: everyone(4.2), grading: { ...level, lift: 0.1 } })).toMatchObject({ value: 4.3 });
  });

  it("is always the sum of the two numbers its line states", () => {
    // 4.24 and 0.14 add up to 4.38, but the line says 4.2 and 0.1, so the guess is 4.3.
    const guess = siteGuess({ usual: everyone(4.24), grading: { ...level, lift: 0.14 } });
    expect(guess).toMatchObject({ value: 4.3, usual: { value: 4.2 }, lift: 0.1 });
    for (const usual of [0.9, 2.37, 3.05, 3.85, 4.44]) {
      for (const lift of [-0.86, -0.25, -0.04, 0, 0.04, 0.15, 0.55]) {
        const one = siteGuess({ usual: everyone(usual), grading: { ...level, lift } });
        if (one.kind !== "guess") throw new Error("should guess");
        const sum = Math.round((one.usual.value + one.lift) * 10) / 10;
        expect(one.value).toBe(Math.min(Math.max(sum, RATING_MIN), RATING_MAX));
      }
    }
  });

  it("stays on the rating scale", () => {
    expect(siteGuess({ usual: everyone(4.9), grading: { ...level, lift: 1.8 } })).toMatchObject({ value: RATING_MAX });
    expect(siteGuess({ usual: everyone(0.6), grading: { ...level, lift: -1.8 } })).toMatchObject({ value: RATING_MIN });
  });

  it("says how many more ratings it needs under the minimum, counting only the films that count", () => {
    expect(siteGuess({ usual: everyone(4), grading: gradingOf([]) })).toEqual({ kind: "few-ratings", more: GUESS_MIN_RATINGS, leftOut: 0 });
    expect(siteGuess({ usual: everyone(4), grading: gradingOf(rated(GUESS_MIN_RATINGS - 1, 0)) })).toEqual({ kind: "few-ratings", more: 1, leftOut: 0 });
    // Twelve films rated, but nine of them have no usual rating: three count.
    expect(siteGuess({ usual: everyone(4), grading: gradingOf(rated(3, 0), 9) })).toEqual({ kind: "few-ratings", more: GUESS_MIN_RATINGS - 3, leftOut: 9 });
  });

  it("has no guess for a film with no usual rating, however much the person has rated", () => {
    expect(siteGuess({ usual: null, grading: gradingOf(rated(40, 0)) })).toEqual({ kind: "no-usual" });
    expect(siteGuess({ usual: null, grading: gradingOf([]) })).toEqual({ kind: "no-usual" });
  });
});

describe("toOneDecimal", () => {
  it("rounds to the nearest tenth of a star", () => {
    expect(toOneDecimal(3.74)).toBe(3.7);
    expect(toOneDecimal(3.75)).toBe(3.8);
    expect(toOneDecimal(4)).toBe(4);
    expect(toOneDecimal(-0.04)).toBe(-0);
  });
});

describe("ratedFilms", () => {
  let made = 0;
  function log(filmId: string, rating: number | undefined, watchedOn: string, more: Partial<MyLog> = {}): MyLog {
    made += 1;
    return {
      id: `log-${made}`,
      film: { filmId, title: filmId },
      text: "",
      watchedOn,
      loggedAt: "2026-12-22T10:00:00.000Z",
      ...(rating !== undefined && { rating }),
      ...more,
    };
  }
  it("gives each rated film once, newest first", () => {
    const logs = [log("old", 3, "2026-01-01"), log("new", 4, "2026-03-01"), log("old", 5, "2026-02-01")];
    expect(ratedFilms(logs)).toEqual([
      { film: { filmId: "new" }, rating: 4 },
      { film: { filmId: "old" }, rating: 5 },
    ]);
  });

  it("leaves out logs with no rating", () => {
    const logs = [log("stopped", undefined, "2026-01-01", { didNotFinish: true }), log("seen", 2, "2026-01-03")];
    expect(ratedFilms(logs)).toEqual([{ film: { filmId: "seen" }, rating: 2 }]);
  });

  it("counts a film once when one log knows it by our id and another by its TMDB id", () => {
    const memento = { tmdbId: 77, title: "Memento" };
    const logs = [
      log("static", 4, "2026-01-02", { film: { filmId: "static", ...memento } }),
      log("tmdb-77", 3, "2026-01-05", { film: { filmId: "tmdb-77", ...memento }, importId: "file" }),
    ];
    expect(ratedFilms(logs)).toEqual([{ film: { filmId: "tmdb-77", tmdbId: 77 }, rating: 4 }]);
  });

  it("prefers a rating made here to a newer one from a file", () => {
    const logs = [log("both", 2, "2026-01-01"), log("both", 5, "2026-02-01", { importId: "file" })];
    expect(ratedFilms(logs)).toEqual([{ film: { filmId: "both" }, rating: 2 }]);
  });

  it("reads no more than the newest GUESS_RATINGS_READ films", () => {
    const logs = Array.from({ length: GUESS_RATINGS_READ + 5 }, (_, index) => log(`film-${index}`, 3, `2026-01-${String(index + 1).padStart(2, "0")}`));
    const read = ratedFilms(logs);
    expect(read).toHaveLength(GUESS_RATINGS_READ);
    expect(read[0].film.filmId).toBe(`film-${GUESS_RATINGS_READ + 4}`);
  });
});

describe("the lines under a guess", () => {
  const guess = { kind: "guess", value: 3.5, usual: everyone(3.8), lift: -0.3, ratings: 24 } as const;

  it("names the Everyone score and what the person's grading took off", () => {
    expect(guessLine(guess)).toBe("The Everyone score is 3.8. Across 24 films you rate lower than most people, which takes off 0.3.");
  });

  it("names TMDB when the usual rating is TMDB's, and what the person's grading added", () => {
    expect(guessLine({ ...guess, usual: { value: 3.9, from: "tmdb" }, lift: 0.2 })).toBe(
      "TMDB’s average is 3.9 stars. Across 24 films you rate higher than most people, which adds 0.2.",
    );
  });

  it("says level when the grading moves it by nothing the line can show", () => {
    expect(guessLine({ ...guess, lift: 0 })).toBe("The Everyone score is 3.8. Across 24 films you rate level with most people.");
    const barely = siteGuess({ usual: everyone(3.8), grading: { lift: -0.04, ratings: 24, leftOut: 0 } });
    if (barely.kind !== "guess") throw new Error("should guess");
    expect(guessLine(barely)).toContain("level with most people");
  });

  it("says newest when the person has more ratings than were read", () => {
    expect(guessLine({ ...guess, ratings: GUESS_RATINGS_READ })).toContain(`Across your newest ${GUESS_RATINGS_READ} films`);
  });

  it("says how many more ratings are needed, or that the film has too few", () => {
    expect(noGuessLine({ kind: "few-ratings", more: 4, leftOut: 0 })).toBe("4 more ratings needed");
    expect(noGuessLine({ kind: "few-ratings", more: 1, leftOut: 0 })).toBe("1 more rating needed");
    expect(noGuessLine({ kind: "no-usual" })).toBe("Too few ratings of this film");
  });

  it("tells a person whose rated films did not all count how many did not", () => {
    expect(leftOutLine({ kind: "few-ratings", more: 4, leftOut: 0 })).toBe("");
    expect(leftOutLine({ kind: "few-ratings", more: 4, leftOut: 1 })).toBe("1 film you rated has too few ratings to count.");
    expect(leftOutLine({ kind: "few-ratings", more: 2, leftOut: 9 })).toBe("9 films you rated have too few ratings to count.");
  });
});
