import { describe, expect, it } from "vitest";
import {
  BURST_MIN_RATINGS,
  BURST_WINDOW_HOURS,
  EVERYONE_FALLBACK_MEAN,
  EVERYONE_START_RATINGS,
  EVERYONE_TRIM_MIN_RATINGS,
  RATER_FULL_WEIGHT_FILMS,
  RATER_MIN_WEIGHT,
  RATER_ONE_EXTREME_WEIGHT,
  TMDB_AVERAGE_MIN_VOTES,
} from "@/lib/config";
import { totalRatings } from "./breakdown";
import {
  everyoneScoreOf,
  hasScreened,
  holdBurst,
  pulledToStart,
  raterWeight,
  spreadOf,
  startingPoint,
  trim,
  type CountedRating,
  type EveryoneInput,
  type RaterHistory,
} from "./measures";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.parse("2026-12-23T12:00:00Z");

/** A person with a long history who uses the whole scale. */
const seasoned: RaterHistory = { films: 240, low: 14, high: 22 };
/** An account made to rate one film. */
const fresh = (rating: number): RaterHistory => ({ films: 1, low: rating <= 1 ? 1 : 0, high: rating >= 5 ? 1 : 0 });

/** `count` ratings of `rating`, one a day, the newest `newestDaysAgo` days before NOW. */
const many = (count: number, rating: number, rater: RaterHistory, newestDaysAgo = 30): CountedRating[] =>
  Array.from({ length: count }, (_, index) => ({ rating, rater, at: NOW - (newestDaysAgo + index) * DAY }));

/** The plain average: what the score would be with no measures at all. */
const plain = (ratings: CountedRating[]) => ratings.reduce((sum, one) => sum + one.rating, 0) / ratings.length;

/** A film that came out long ago, with a TMDB average of `stars` from plenty of votes. */
const film = (ratings: CountedRating[], stars: number, more: Partial<EveryoneInput> = {}): EveryoneInput => ({
  ratings,
  tmdbRating: { average: stars * 2, votes: 5000 },
  siteMean: EVERYONE_FALLBACK_MEAN,
  firstShown: "1979-05-25",
  now: NOW,
  ...more,
});

describe("startingPoint", () => {
  it("is TMDB’s average in stars when enough people voted there", () => {
    expect(startingPoint({ tmdbRating: { average: 7.8, votes: TMDB_AVERAGE_MIN_VOTES }, siteMean: 3 })).toBeCloseTo(3.9);
  });

  it("is the site’s average when TMDB has too few votes, or none", () => {
    expect(startingPoint({ tmdbRating: { average: 9.9, votes: TMDB_AVERAGE_MIN_VOTES - 1 }, siteMean: 3.1 })).toBe(3.1);
    expect(startingPoint({ siteMean: 3.1 })).toBe(3.1);
  });
});

describe("hasScreened", () => {
  it("is true from midnight UTC on the film’s first day", () => {
    expect(hasScreened("2026-12-23", Date.parse("2026-12-22T23:59:59Z"))).toBe(false);
    expect(hasScreened("2026-12-23", Date.parse("2026-12-23T00:00:00Z"))).toBe(true);
    expect(hasScreened("1979-05-25", NOW)).toBe(true);
  });

  it("is false for a film with no day, or a day that is not one", () => {
    expect(hasScreened(null, NOW)).toBe(false);
    expect(hasScreened("soon", NOW)).toBe(false);
  });
});

describe("raterWeight", () => {
  it("grows with rated films, from the minimum to a full rating", () => {
    expect(raterWeight({ films: 1, low: 1, high: 0 })).toBe(RATER_MIN_WEIGHT);
    expect(raterWeight({ films: 5, low: 0, high: 1 })).toBe(5 / RATER_FULL_WEIGHT_FILMS);
    expect(raterWeight({ films: RATER_FULL_WEIGHT_FILMS, low: 2, high: 2 })).toBe(1);
    expect(raterWeight(seasoned)).toBe(1);
  });

  it("is never zero, and never above a full rating", () => {
    for (const films of [0, 1, 3, 10, 5000]) {
      for (const share of [0, 0.5, 1]) {
        const weight = raterWeight({ films, low: Math.round(films * share), high: 0 });
        expect(weight).toBeGreaterThanOrEqual(RATER_MIN_WEIGHT);
        expect(weight).toBeLessThanOrEqual(1);
      }
    }
  });

  it("counts an account with nearly every rating at one end for less", () => {
    expect(raterWeight({ films: 200, low: 195, high: 0 })).toBe(RATER_ONE_EXTREME_WEIGHT);
    expect(raterWeight({ films: 200, low: 0, high: 190 })).toBe(RATER_ONE_EXTREME_WEIGHT);
  });

  it("gives it back as their ratings spread out", () => {
    expect(raterWeight({ films: 20, low: 19, high: 0 })).toBe(RATER_ONE_EXTREME_WEIGHT);
    expect(raterWeight({ films: 30, low: 19, high: 0 })).toBe(1);
  });

  it("does not punish a tough rater, or a generous one, who uses the scale", () => {
    // Half of everything at one star or less is harsh. It is not one note.
    expect(raterWeight({ films: 300, low: 150, high: 3 })).toBe(1);
    expect(raterWeight({ films: 300, low: 0, high: 200 })).toBe(1);
    // Low and high together are a spread, not an extreme.
    expect(raterWeight({ films: 100, low: 50, high: 50 })).toBe(1);
  });
});

describe("holdBurst", () => {
  const usual = many(8, 3.5, seasoned, 2);
  const pile = (count: number, rating = 0.5, rater = fresh(rating)) =>
    Array.from({ length: count }, (_, index) => ({ rating, rater, at: NOW - index * 60 * 1000 }));

  it("holds a pile of new accounts at one end, and nothing older", () => {
    const { counted, held } = holdBurst([...usual, ...pile(50)], NOW);
    expect(held).toHaveLength(50);
    expect(counted).toEqual(usual);
  });

  it("holds a pile of fives the same way", () => {
    expect(holdBurst([...usual, ...pile(50, 5)], NOW).held).toHaveLength(50);
  });

  it("lets them through when the window has passed", () => {
    const later = NOW + (BURST_WINDOW_HOURS + 1) * HOUR;
    expect(holdBurst([...usual, ...pile(50)], later).held).toEqual([]);
  });

  it("holds nothing under the minimum number of ratings", () => {
    expect(holdBurst([...usual, ...pile(BURST_MIN_RATINGS - 1)], NOW).held).toEqual([]);
    expect(holdBurst([...usual, ...pile(BURST_MIN_RATINGS)], NOW).held).toHaveLength(BURST_MIN_RATINGS);
  });

  it("holds nothing when the film gets that many every day", () => {
    // Twelve a day for four weeks, then twelve more today.
    const busy = Array.from({ length: 28 * 12 }, (_, index) => ({ rating: 0.5, rater: fresh(0.5), at: NOW - DAY - index * 2 * HOUR }));
    expect(holdBurst([...busy, ...pile(12)], NOW).held).toEqual([]);
  });

  it("does not hold a real rush: people with a history, or new people spread along the scale", () => {
    expect(holdBurst([...usual, ...pile(50, 0.5, seasoned)], NOW).held).toEqual([]);
    const mixed = [0.5, 2, 3, 3.5, 4, 4.5, 5].flatMap((rating) => pile(8, rating));
    expect(holdBurst([...usual, ...mixed], NOW).held).toEqual([]);
  });

  it("holds the whole day’s ratings, so no one rating is picked out", () => {
    const honestToday = { rating: 4, rater: seasoned, at: NOW - HOUR };
    expect(holdBurst([...usual, honestToday, ...pile(50)], NOW).held).toContainEqual(honestToday);
  });

  it("holds nothing a person has let through, and still holds what came after", () => {
    const first = pile(50);
    expect(holdBurst([...usual, ...first], NOW, NOW).held).toEqual([]);
    const second = pile(20).map((one) => ({ ...one, at: one.at + 2 * HOUR }));
    expect(holdBurst([...usual, ...first, ...second], NOW + 2 * HOUR, NOW).held).toEqual(second);
  });
});

describe("trim", () => {
  const even = (ratings: number[]) => ratings.map((rating) => ({ rating, weight: 1 }));

  it("leaves too few ratings alone", () => {
    const few = even(Array.from({ length: EVERYONE_TRIM_MIN_RATINGS - 1 }, () => 4));
    expect(trim(few)).toBe(few);
  });

  it("takes the same weight off each end, and a rating on the cut keeps part of its weight", () => {
    // 20 ratings: 5% of the weight is one whole rating at each end.
    const trimmed = trim(even([0.5, ...Array.from({ length: 18 }, () => 4), 5]));
    expect(trimmed[0]).toEqual({ rating: 0.5, weight: 0 });
    expect(trimmed[19]).toEqual({ rating: 5, weight: 0 });
    expect(trimmed.reduce((sum, one) => sum + one.weight, 0)).toBeCloseTo(18);

    // 30 ratings: one and a half at each end.
    const thirty = trim(even([0.5, 1, ...Array.from({ length: 26 }, () => 4), 4.5, 5]));
    expect(thirty.slice(0, 2).map((one) => one.weight)).toEqual([0, 0.5]);
    expect(thirty.slice(-2).map((one) => one.weight)).toEqual([0.5, 0]);
  });

  it("trims by weight, so light ratings at one end go first", () => {
    const light = Array.from({ length: 4 }, () => ({ rating: 0.5, weight: 0.25 }));
    const trimmed = trim([...light, ...even(Array.from({ length: 19 }, () => 4))]);
    // 20 of weight in all, so 1 comes off each end: all four light ratings.
    expect(trimmed.slice(0, 4).every((one) => one.weight === 0)).toBe(true);
  });
});

describe("pulledToStart", () => {
  it("is the start with no ratings, and moves toward the ratings as they come", () => {
    expect(pulledToStart([], 3.2)).toBe(3.2);
    const five = { rating: 5, weight: 1 };
    expect(pulledToStart([five], 3.2)).toBeCloseTo((EVERYONE_START_RATINGS * 3.2 + 5) / (EVERYONE_START_RATINGS + 1));
    const hundred = pulledToStart(Array.from({ length: 100 }, () => five), 3.2);
    expect(hundred).toBeGreaterThan(4.9);
    expect(hundred).toBeLessThan(5);
  });
});

describe("spreadOf", () => {
  it("has every half star, lowest first, and one for each person whatever their weight", () => {
    const spread = spreadOf([...many(3, 0.5, fresh(0.5)), ...many(2, 4, seasoned)]);
    expect(spread.map((one) => one.rating)).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
    expect(spread.find((one) => one.rating === 0.5)!.count).toBe(3);
    expect(totalRatings(spread)).toBe(5);
  });
});

describe("everyoneScoreOf", () => {
  it("is where it starts, from no ratings, for a film nobody has rated", () => {
    expect(everyoneScoreOf(film([], 3.9))).toMatchObject({ score: 3.9, ratings: 0, waiting: { notScreened: 0, burst: 0 } });
  });

  it("stays on the scale whatever it is given", () => {
    for (const rating of [0.5, 5]) {
      const { score } = everyoneScoreOf(film(many(400, rating, seasoned), rating === 5 ? 0.5 : 5));
      expect(score).toBeGreaterThanOrEqual(0.5);
      expect(score).toBeLessThanOrEqual(5);
    }
  });

  it("counts as many ratings as the spread holds", () => {
    const result = everyoneScoreOf(film([...many(20, 4, seasoned), ...many(10, 0.5, fresh(0.5))], 3.9));
    expect(result.ratings).toBe(30);
    expect(totalRatings(result.spread)).toBe(30);
  });
});

// What the measures do to whole films. Each case gives the plain average first, which is the score with no
// measures at all. The numbers are in the pull request for #192.
describe("simulations", () => {
  const rows: Record<string, { plain: string; measured: string }> = {};
  const note = (name: string, before: number | null, after: number | null) => {
    const show = (score: number | null) => (score === null ? "no score" : score.toFixed(2));
    rows[name] = { plain: show(before), measured: show(after) };
  };

  // Twenty people who liked it: 3.5, 4 and 4.5, with one 5. Their average is 4.05.
  const honest = [...many(5, 3.5, seasoned), ...many(9, 4, seasoned, 35), ...many(5, 4.5, seasoned, 44), ...many(1, 5, seasoned, 49)];

  it("twenty honest ratings around 4, and ten new accounts giving half a star", () => {
    const ratings = [...honest, ...many(10, 0.5, fresh(0.5), 3)];
    const { score, ratings: count } = everyoneScoreOf(film(ratings, 3.9));
    note("20 honest around 4 + 10 new accounts at 0.5", plain(ratings), score);

    expect(plain(honest)).toBeCloseTo(4.05);
    expect(plain(ratings)).toBeCloseTo(2.87, 2);
    expect(count).toBe(30);
    // The ten take 1.18 stars off the plain average, and about a quarter of a star off the score.
    expect(score).toBeCloseTo(3.79, 2);
    expect(score).toBeGreaterThan(everyoneScoreOf(film(honest, 3.9)).score - 0.3);
  });

  it("a burst of fifty in an hour on a film that gets two a week", () => {
    // Two a week for half a year, around 3.5.
    const steady: CountedRating[] = Array.from({ length: 52 }, (_, index) => ({
      rating: [3, 3.5, 3.5, 4][index % 4],
      rater: seasoned,
      at: NOW - 2 * DAY - index * 3.5 * DAY,
    }));
    const burst: CountedRating[] = Array.from({ length: 50 }, (_, index) => ({ rating: 0.5, rater: fresh(0.5), at: NOW - index * 60 * 1000 }));
    const ratings = [...steady, ...burst];

    const during = everyoneScoreOf(film(ratings, 3.6));
    note("burst of 50 at 0.5 in an hour, film gets 2 a week: during", plain(ratings), during.score);
    expect(during.waiting.burst).toBe(50);
    expect(during.ratings).toBe(52);
    // Held, the film scores exactly what it scored the hour before.
    expect(during.score).toBe(everyoneScoreOf(film(steady, 3.6)).score);
    expect(plain(ratings)).toBeCloseTo(2.03, 2);
    expect(during.score).toBeCloseTo(3.51, 2);

    // A day later they are in, each at a quarter of a rating, and the lowest of them trimmed.
    const after = everyoneScoreOf(film(ratings, 3.6, { now: NOW + (BURST_WINDOW_HOURS + 1) * HOUR }));
    note("the same film a day later, the burst let in", plain(ratings), after.score);
    expect(after.waiting.burst).toBe(0);
    expect(after.ratings).toBe(102);
    expect(after.score).toBeCloseTo(3.04, 2);
  });

  it("a film with three ratings", () => {
    const loved = [...many(2, 5, seasoned), ...many(1, 4.5, seasoned)];
    const { score } = everyoneScoreOf(film(loved, 3.2));
    note("3 ratings (5, 5, 4.5), TMDB's average 3.2", plain(loved), score);
    expect(plain(loved)).toBeCloseTo(4.83, 2);
    expect(score).toBeCloseTo(3.81, 2);

    const joke = many(3, 0.5, fresh(0.5));
    const joked = everyoneScoreOf(film(joke, 3.2));
    note("3 ratings (all 0.5, new accounts), TMDB's average 3.2", plain(joke), joked.score);
    expect(joked.score).toBeCloseTo(2.85, 2);
  });

  it("a tough but honest rater", () => {
    // 300 films, a third of them at one star or less, and almost no fives. Harsh, and it uses the scale.
    const tough: RaterHistory = { films: 300, low: 100, high: 2 };
    expect(raterWeight(tough)).toBe(1);

    const liked = many(9, 4, seasoned);
    const theirs: CountedRating = { rating: 1, rater: tough, at: NOW - 40 * DAY };
    const ratings = [...liked, theirs];
    const { score } = everyoneScoreOf(film(ratings, 3.8));
    note("9 ratings of 4 and a tough rater's 1", plain(ratings), score);
    // Their one star counts in full: the score is the same as if anyone else with a history had given it.
    expect(score).toBe(everyoneScoreOf(film([...liked, { ...theirs, rater: seasoned }], 3.8)).score);
    expect(plain(ratings)).toBeCloseTo(3.7);
    expect(score).toBeCloseTo(3.73, 2);

    // An account that gives everything half a star is the one that counts for less.
    const oneNote: RaterHistory = { films: 300, low: 298, high: 0 };
    const withOneNote = everyoneScoreOf(film([...liked, { ...theirs, rater: oneNote }], 3.8));
    note("9 ratings of 4 and a 1 from an account that gives everything 1 or less", plain(ratings), withOneNote.score);
    expect(withOneNote.score).toBeGreaterThan(score);
  });

  it("a pre-release pile-on", () => {
    const pileOn = [...many(200, 0.5, fresh(0.5), 2), ...many(40, 5, fresh(5), 2)];
    // It opens in ten days. TMDB has a handful of votes, so the score would start from the site's average.
    const unreleased = film(pileOn, 0, { tmdbRating: { average: 2.1, votes: 12 }, firstShown: "2027-01-02" });

    const before = everyoneScoreOf(unreleased);
    note("240 ratings before the film has opened: before its first day", plain(pileOn), null);
    expect(before.ratings).toBe(0);
    expect(before.waiting.notScreened).toBe(240);
    expect(totalRatings(before.spread)).toBe(0);
    expect(plain(pileOn)).toBeCloseTo(1.25);

    // On its first day they count, each at a quarter of a rating. The measures only delayed them.
    const opened = everyoneScoreOf({ ...unreleased, now: Date.parse("2027-01-02T09:00:00Z") });
    note("the same film on its first day", plain(pileOn), opened.score);
    expect(opened.ratings).toBe(240);
    expect(opened.score).toBeCloseTo(1.27, 2);
  });

  it("prints the table", () => {
    console.table(rows);
  });
});
