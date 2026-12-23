import { describe, expect, it } from "vitest";
import { guessLine, siteGuess, usualRatingOf } from "@/lib/calls/guess";
import { EVERYONE_MIN_RATINGS, GUESS_MIN_RATINGS, TMDB_AVERAGE_MIN_VOTES } from "@/lib/config";
import { everyonePlace } from "./everyone";

const tmdbRating = { average: 8.6, votes: 21480 };

describe("everyonePlace", () => {
  it("is the average of the ratings made here, with how many, at the minimum number of ratings", () => {
    const place = everyonePlace({ everyoneScore: 3.8, ratingCount: EVERYONE_MIN_RATINGS, tmdbRating });
    expect(place).toEqual({ kind: "everyone", score: "3.8", ratings: String(EVERYONE_MIN_RATINGS) });
  });

  it("is TMDB’s average in stars, named as TMDB’s, one rating under the minimum", () => {
    const place = everyonePlace({ everyoneScore: 5, ratingCount: EVERYONE_MIN_RATINGS - 1, tmdbRating });
    expect(place).toEqual({ kind: "tmdb", score: "4.3", source: "TMDB’s average, until enough people rate it here", shortSource: "TMDB’s average" });
  });

  it("is the line about too few ratings when TMDB has too few votes as well, or no average", () => {
    const none = { kind: "none", words: "Not enough ratings yet" };
    const few = { average: 9.9, votes: TMDB_AVERAGE_MIN_VOTES - 1 };
    expect(everyonePlace({ everyoneScore: 0, ratingCount: 0, tmdbRating: few })).toEqual(none);
    expect(everyonePlace({ everyoneScore: 4.5, ratingCount: EVERYONE_MIN_RATINGS - 1 })).toEqual(none);
  });

  it("switches at the minimum, and never counts TMDB’s votes as ratings made here", () => {
    for (let ratingCount = 0; ratingCount <= EVERYONE_MIN_RATINGS + 1; ratingCount++) {
      const place = everyonePlace({ everyoneScore: 2.1, ratingCount, tmdbRating });
      const under = ratingCount < EVERYONE_MIN_RATINGS;
      expect(place.kind).toBe(under ? "tmdb" : "everyone");
      expect("score" in place && place.score).toBe(under ? "4.3" : "2.1");
      expect("source" in place && place.source.includes("TMDB")).toBe(under);
      expect("ratings" in place).toBe(!under);
    }
  });

  it("shows the number the line under Your taste names", () => {
    // 8.69 out of 10 is 4.345 stars, which the two places could round differently if each did its own sum.
    const film = { everyoneScore: 0, ratingCount: 0, tmdbRating: { average: 8.69, votes: 900 } };
    const place = everyonePlace(film);
    const guess = siteGuess({ usual: usualRatingOf(film), grading: { lift: 0, ratings: GUESS_MIN_RATINGS, leftOut: 0 } });
    if (place.kind !== "tmdb" || guess.kind !== "guess") throw new Error("expected TMDB’s average and a guess");
    expect(guessLine(guess)).toContain(`TMDB’s average is ${place.score} stars.`);
  });
});
