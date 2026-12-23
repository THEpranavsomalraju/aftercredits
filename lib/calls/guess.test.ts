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
import { guessLine, noGuessLine, ratedFilms, siteGuess, toHalfStars, usualRatingOf, type RatedFilm, type UsualRating } from "./guess";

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

describe("siteGuess", () => {
  it("is the film's usual rating for a person who grades level with everyone", () => {
    expect(siteGuess({ usual: everyone(3.5), rated: rated(GUESS_MIN_RATINGS, 0) })).toMatchObject({ kind: "guess", value: 3.5, lift: 0 });
  });

  it("goes down for a tough grader and up for a generous one, pulled toward zero by the doubt", () => {
    const count = 15;
    const pulled = (1 * count) / (count + TASTE_SCORE_DOUBT);
    const tough = siteGuess({ usual: everyone(3.5), rated: rated(count, -1) });
    const generous = siteGuess({ usual: everyone(3.5), rated: rated(count, 1) });
    expect(tough).toMatchObject({ kind: "guess", value: 3, ratings: count });
    expect(generous).toMatchObject({ kind: "guess", value: 4.5 });
    if (tough.kind === "guess") expect(tough.lift).toBeCloseTo(-pulled);
    if (generous.kind === "guess") expect(generous.lift).toBeCloseTo(pulled);
  });

  it("trusts few ratings less than many", () => {
    const few = siteGuess({ usual: everyone(3), rated: rated(GUESS_MIN_RATINGS, 1) });
    const many = siteGuess({ usual: everyone(3), rated: rated(40, 1) });
    if (few.kind !== "guess" || many.kind !== "guess") throw new Error("both should guess");
    expect(few.lift).toBeLessThan(many.lift);
  });

  it("stays on the rating scale", () => {
    expect(siteGuess({ usual: everyone(4.9), rated: rated(40, 2, 3) })).toMatchObject({ value: RATING_MAX });
    expect(siteGuess({ usual: everyone(0.6), rated: rated(40, -2, 3) })).toMatchObject({ value: RATING_MIN });
  });

  it("says how many more ratings it needs under the minimum", () => {
    expect(siteGuess({ usual: everyone(4), rated: [] })).toEqual({ kind: "few-ratings", more: GUESS_MIN_RATINGS });
    expect(siteGuess({ usual: everyone(4), rated: rated(GUESS_MIN_RATINGS - 1, 0) })).toEqual({ kind: "few-ratings", more: 1 });
  });

  it("has no guess for a film with no usual rating, however much the person has rated", () => {
    expect(siteGuess({ usual: null, rated: rated(40, 0) })).toEqual({ kind: "no-usual" });
    expect(siteGuess({ usual: null, rated: [] })).toEqual({ kind: "no-usual" });
  });
});

describe("toHalfStars", () => {
  it("gives the nearest half star, and the higher one from exactly between two", () => {
    expect(toHalfStars(3.74)).toBe(3.5);
    expect(toHalfStars(3.75)).toBe(4);
    expect(toHalfStars(3.24)).toBe(3);
    expect(toHalfStars(3.25)).toBe(3.5);
    expect(toHalfStars(4)).toBe(4);
  });

  it("never leaves the rating scale", () => {
    expect(toHalfStars(0.1)).toBe(RATING_MIN);
    expect(toHalfStars(5.2)).toBe(RATING_MAX);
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
  const other = { filmId: "the film being guessed" };

  it("gives each rated film once, newest first", () => {
    const logs = [log("old", 3, "2026-01-01"), log("new", 4, "2026-03-01"), log("old", 5, "2026-02-01")];
    expect(ratedFilms(logs, other)).toEqual([
      { film: { filmId: "new" }, rating: 4 },
      { film: { filmId: "old" }, rating: 5 },
    ]);
  });

  it("leaves out logs with no rating and the film being guessed", () => {
    const logs = [log("stopped", undefined, "2026-01-01", { didNotFinish: true }), log("the film being guessed", 4, "2026-01-02"), log("seen", 2, "2026-01-03")];
    expect(ratedFilms(logs, other)).toEqual([{ film: { filmId: "seen" }, rating: 2 }]);
  });

  it("leaves out the film being guessed when a log knows it by its TMDB id", () => {
    const logs = [log("tmdb-77", 4, "2026-01-02", { film: { filmId: "tmdb-77", tmdbId: 77, title: "Memento" } })];
    expect(ratedFilms(logs, { filmId: "static", tmdbId: 77 })).toEqual([]);
  });

  it("prefers a rating made here to a newer one from a file", () => {
    const logs = [log("both", 2, "2026-01-01"), log("both", 5, "2026-02-01", { importId: "file" })];
    expect(ratedFilms(logs, other)).toEqual([{ film: { filmId: "both" }, rating: 2 }]);
  });

  it("reads no more than the newest GUESS_RATINGS_READ films", () => {
    const logs = Array.from({ length: GUESS_RATINGS_READ + 5 }, (_, index) => log(`film-${index}`, 3, `2026-01-${String(index + 1).padStart(2, "0")}`));
    const read = ratedFilms(logs, other);
    expect(read).toHaveLength(GUESS_RATINGS_READ);
    expect(read[0].film.filmId).toBe(`film-${GUESS_RATINGS_READ + 4}`);
  });
});

describe("the lines under a guess", () => {
  const guess = { kind: "guess", value: 3.5, usual: everyone(3.8), lift: -0.31, ratings: 24 } as const;

  it("names the Everyone score and what the person's grading took off", () => {
    expect(guessLine(guess)).toBe("The Everyone score is 3.8. Your 24 ratings run lower than those films usually get, which takes off 0.3.");
  });

  it("names TMDB when the usual rating is TMDB's, and what the person's grading added", () => {
    expect(guessLine({ ...guess, usual: { value: 3.9, from: "tmdb" }, lift: 0.2 })).toBe(
      "TMDB’s average is 3.9 stars. Your 24 ratings run higher than those films usually get, which adds 0.2.",
    );
  });

  it("says level when the grading moves it by less than the line can show", () => {
    expect(guessLine({ ...guess, lift: 0.04 })).toBe("The Everyone score is 3.8. Your 24 ratings run level with what those films usually get.");
  });

  it("says newest when the person has more ratings than were read", () => {
    expect(guessLine({ ...guess, ratings: GUESS_RATINGS_READ })).toContain(`Your newest ${GUESS_RATINGS_READ} ratings`);
  });

  it("says how many more ratings are needed, or that the film has too few", () => {
    expect(noGuessLine({ kind: "few-ratings", more: 4 })).toBe("4 more ratings needed");
    expect(noGuessLine({ kind: "few-ratings", more: 1 })).toBe("1 more rating needed");
    expect(noGuessLine({ kind: "no-usual" })).toBe("Too few ratings of this film");
  });
});
