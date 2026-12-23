import { describe, expect, it } from "vitest";
import {
  TASTE_READ_HIGHEST_LOOKED_UP,
  TASTE_READ_LOOKUP_MAX,
  TASTE_READ_LOWEST_LOOKED_UP,
  TASTE_READ_MIN_GAP,
  TASTE_READ_MIN_RATED,
  TASTE_READ_MIN_VOTES,
  TASTE_READ_POSTERS,
} from "@/lib/config";
import {
  filmsToLookUp,
  findSplits,
  hasEnoughRatings,
  highestRated,
  lowestRated,
  posterRow,
  ratingSentences,
  readFilms,
  readKey,
  rowCandidates,
  splitPool,
  starsInWords,
  toStarAverage,
  type FoundFilm,
  type RatedFilm,
  type ReadFilm,
} from "./taste";

// Every film here is made up.

function film(title: string, rating: number | null, lastWatched = "", year: number | null = 2001): ReadFilm {
  return { title, year, rating, lastWatched };
}

function rated(title: string, rating: number, lastWatched = ""): RatedFilm {
  return { title, year: 2001, rating, lastWatched };
}

/** A film for each rating given, named by its place: "Film 0", "Film 1". */
function filmsRated(ratings: number[]): ReadFilm[] {
  return ratings.map((rating, index) => film(`Film ${index}`, rating, `2020-01-${String(index + 1).padStart(2, "0")}`));
}

/** What a lookup found, by film. Plenty of votes unless said otherwise. */
function found(entries: Record<string, FoundFilm>): Map<string, FoundFilm> {
  return new Map(Object.entries(entries).map(([title, match]) => [readKey({ title, year: 2001 }), match]));
}

const PLENTY = TASTE_READ_MIN_VOTES * 10;

describe("readFilms", () => {
  it("gives each film the last day it was watched, and none to a film with no viewing", () => {
    const films = readFilms({
      films: [
        { title: "Halogen", year: 2022, rating: 4, review: null },
        { title: "Nine Pears", year: null, rating: null, review: null },
      ],
      diary: [
        { title: "Halogen", year: 2022, watchedOn: "2023-01-05", rewatch: false, rating: 4 },
        { title: "Halogen", year: 2022, watchedOn: "2024-06-01", rewatch: true, rating: 4 },
        { title: "Halogen", year: 1990, watchedOn: "2025-01-01", rewatch: false, rating: null },
      ],
    });
    expect(films).toEqual([
      { title: "Halogen", year: 2022, rating: 4, lastWatched: "2024-06-01" },
      { title: "Nine Pears", year: null, rating: null, lastWatched: "" },
    ]);
  });
});

describe("highestRated and lowestRated", () => {
  const films = [
    film("Old five", 5, "2019-03-01"),
    film("Unrated", null, "2025-01-01"),
    film("New five", 5, "2024-03-01"),
    film("Undated five", 5),
    film("One", 1, "2020-01-01"),
    film("New one", 1, "2021-01-01"),
  ];

  it("puts the highest rating first, and of equal ratings the newest watch, with undated films last", () => {
    expect(highestRated(films).map((each) => each.title)).toEqual(["New five", "Old five", "Undated five", "New one", "One"]);
  });

  it("puts the lowest rating first, and of equal ratings the newest watch", () => {
    expect(lowestRated(films).map((each) => each.title)).toEqual(["New one", "One", "New five", "Old five", "Undated five"]);
  });
});

describe("rowCandidates", () => {
  it("is the highest rated films, more of them than the row holds", () => {
    const candidates = rowCandidates(filmsRated(Array.from({ length: 60 }, (_, index) => (index % 10) / 2 + 0.5)));
    expect(candidates).toHaveLength(TASTE_READ_HIGHEST_LOOKED_UP);
    expect(TASTE_READ_HIGHEST_LOOKED_UP).toBeGreaterThan(TASTE_READ_POSTERS);
    expect(candidates.every((each) => each.rating !== null && each.rating >= 4)).toBe(true);
  });

  it("leaves unrated films out when anything is rated", () => {
    const candidates = rowCandidates([film("Unrated", null, "2025-01-01"), film("Three", 3), film("Four", 4)]);
    expect(candidates.map((each) => each.title)).toEqual(["Four", "Three"]);
  });

  it("is the films watched most recently when nothing is rated", () => {
    const candidates = rowCandidates([film("Older", null, "2020-01-01"), film("Undated", null), film("Newer", null, "2024-01-01")]);
    expect(candidates.map((each) => each.title)).toEqual(["Newer", "Older", "Undated"]);
  });

  it("is empty for a file with no films", () => {
    expect(rowCandidates([])).toEqual([]);
  });
});

describe("posterRow", () => {
  // Ten films at five stars, newest watch first: Film 9, Film 8 ... Film 0.
  const fives = filmsRated(Array.from({ length: 10 }, () => 5));
  const poster = { poster: "https://image.tmdb.org/t/p/w500/p.jpg" };

  it("is the best films in order when every one has a poster", () => {
    const all = found(Object.fromEntries(fives.map((each) => [each.title, poster])));
    const row = posterRow(fives, all);
    expect(row).toHaveLength(TASTE_READ_POSTERS);
    expect(row.map((each) => each.title)).toEqual(["Film 9", "Film 8", "Film 7", "Film 6", "Film 5", "Film 4", "Film 3", "Film 2"]);
  });

  it("passes over a film with no poster when the next ones down can fill the row", () => {
    const all = found(Object.fromEntries(fives.map((each) => [each.title, each.title === "Film 8" ? {} : poster])));
    const row = posterRow(fives, new Map([...all].filter(([key]) => key !== readKey(fives[9]))));
    // Film 9 was not found and Film 8 has no poster. The eight below them all have one.
    expect(row.map((each) => each.title)).toEqual(["Film 7", "Film 6", "Film 5", "Film 4", "Film 3", "Film 2", "Film 1", "Film 0"]);
  });

  it("uses films with no poster, after the ones that have one, only when there are too few posters", () => {
    const some = found({ "Film 2": poster, "Film 6": poster });
    const row = posterRow(fives, some);
    expect(row).toHaveLength(TASTE_READ_POSTERS);
    expect(row.map((each) => each.title)).toEqual(["Film 6", "Film 2", "Film 9", "Film 8", "Film 7", "Film 5", "Film 4", "Film 3"]);
  });

  it("is the best films as they are when nothing was found", () => {
    expect(posterRow(fives, new Map()).map((each) => each.title)).toEqual(rowCandidates(fives).slice(0, TASTE_READ_POSTERS).map((each) => each.title));
  });
});

describe("splitPool", () => {
  it("is the highest and then the lowest rated films", () => {
    const pool = splitPool(filmsRated(Array.from({ length: 300 }, (_, index) => (index % 10) / 2 + 0.5)));
    expect(pool).toHaveLength(TASTE_READ_HIGHEST_LOOKED_UP + TASTE_READ_LOWEST_LOOKED_UP);
    expect(pool.slice(0, TASTE_READ_HIGHEST_LOOKED_UP).every((each) => each.rating === 5)).toBe(true);
    expect(pool.slice(TASTE_READ_HIGHEST_LOOKED_UP).every((each) => each.rating === 0.5)).toBe(true);
  });

  it("is empty when too few films are rated", () => {
    expect(splitPool(filmsRated([5, 1, 3]))).toEqual([]);
  });
});

describe("filmsToLookUp", () => {
  it("never asks for more than the limit, however many films the file has", () => {
    const films = filmsRated(Array.from({ length: 3000 }, (_, index) => (index % 10) / 2 + 0.5));
    const wanted = filmsToLookUp(films);
    expect(wanted).toHaveLength(TASTE_READ_LOOKUP_MAX);
    expect(new Set(wanted.map(readKey)).size).toBe(TASTE_READ_LOOKUP_MAX);
  });

  it("asks for the highest and the lowest rated, and nothing in between", () => {
    const films = filmsRated(Array.from({ length: 300 }, (_, index) => (index % 10) / 2 + 0.5));
    const ratings = new Set(filmsToLookUp(films).map((each) => each.rating));
    expect(ratings).toEqual(new Set([0.5, 5]));
  });

  it("asks for each film once when the two ends overlap", () => {
    const films = filmsRated([5, 4, 3, 2, 1, 0.5]);
    expect(filmsToLookUp(films)).toHaveLength(6);
  });

  it("asks only for the poster row when too few films are rated to find a split", () => {
    const films = [...filmsRated([5, 4, 3]), ...Array.from({ length: 40 }, (_, index) => film(`Unrated ${index}`, null))];
    expect(filmsToLookUp(films).map((each) => each.title)).toEqual(["Film 0", "Film 1", "Film 2"]);
  });

  it("asks for the films watched last when nothing is rated", () => {
    const films = Array.from({ length: 40 }, (_, index) => film(`Unrated ${index}`, null));
    expect(filmsToLookUp(films)).toHaveLength(TASTE_READ_HIGHEST_LOOKED_UP);
  });

  it("asks for nothing when the file has no films", () => {
    expect(filmsToLookUp([])).toEqual([]);
  });

  it("keeps the two ends inside the limit the server checks", () => {
    expect(TASTE_READ_HIGHEST_LOOKED_UP + TASTE_READ_LOWEST_LOOKED_UP).toBeLessThanOrEqual(TASTE_READ_LOOKUP_MAX);
  });
});

describe("toStarAverage", () => {
  it("halves a rating out of ten and keeps one decimal place", () => {
    expect(toStarAverage(8.4)).toBe(4.2);
    expect(toStarAverage(7.219)).toBe(3.6);
    expect(toStarAverage(10)).toBe(5);
    expect(toStarAverage(0)).toBe(0);
  });
});

describe("findSplits", () => {
  it("finds the film furthest above the public average and the one furthest below", () => {
    const films = [rated("Loved", 5), rated("Liked", 4.5), rated("Hated", 0.5), rated("Disliked", 1.5)];
    const splits = findSplits(
      films,
      found({
        Loved: { average: 2.9, votes: PLENTY, poster: "https://image.tmdb.org/t/p/w500/loved.jpg" },
        Liked: { average: 3, votes: PLENTY },
        Hated: { average: 4.3, votes: PLENTY },
        Disliked: { average: 4.4, votes: PLENTY },
      }),
    );
    expect(splits.above).toEqual({
      film: films[0],
      average: 2.9,
      votes: PLENTY,
      gap: 2.1,
      poster: "https://image.tmdb.org/t/p/w500/loved.jpg",
    });
    expect(splits.below).toMatchObject({ film: films[2], average: 4.3, gap: 3.8 });
    expect(splits.below).not.toHaveProperty("poster");
  });

  it("gives the first film given when two are equally far", () => {
    const films = [rated("First", 5), rated("Second", 5), rated("Low first", 1), rated("Low second", 1)];
    const same = { average: 3, votes: PLENTY };
    const splits = findSplits(films, found({ First: same, Second: same, "Low first": same, "Low second": same }));
    expect(splits.above?.film.title).toBe("First");
    expect(splits.below?.film.title).toBe("Low first");
  });

  it("leaves out a film with too few votes, however far the person is from it", () => {
    const films = [rated("Obscure", 5), rated("Known", 5)];
    const splits = findSplits(
      films,
      found({ Obscure: { average: 0.5, votes: TASTE_READ_MIN_VOTES - 1 }, Known: { average: 3.5, votes: TASTE_READ_MIN_VOTES } }),
    );
    expect(splits.above?.film.title).toBe("Known");
  });

  it("leaves out a film that was not found, or that has no average", () => {
    const splits = findSplits([rated("Missing", 5), rated("No average", 5)], found({ "No average": { poster: "https://image.tmdb.org/t/p/w500/n.jpg" } }));
    expect(splits).toEqual({});
  });

  it("leaves a side out when the person is never far enough on it", () => {
    const films = [rated("Loved", 5), rated("Close", 3)];
    const splits = findSplits(films, found({ Loved: { average: 3, votes: PLENTY }, Close: { average: 3 + TASTE_READ_MIN_GAP - 0.1, votes: PLENTY } }));
    expect(splits.above?.film.title).toBe("Loved");
    expect(splits.below).toBeUndefined();
  });

  it("counts a film that is exactly the smallest gap away", () => {
    const splits = findSplits([rated("Edge", 4)], found({ Edge: { average: 4 - TASTE_READ_MIN_GAP, votes: PLENTY } }));
    expect(splits.above?.gap).toBe(TASTE_READ_MIN_GAP);
  });

  it("measures the gap without stray digits", () => {
    const splits = findSplits([rated("Odd", 4.5)], found({ Odd: { average: 3.1, votes: PLENTY } }));
    expect(splits.above?.gap).toBe(1.4);
  });

  it("finds nothing when nothing was looked up", () => {
    expect(findSplits([rated("Loved", 5)], new Map())).toEqual({});
  });
});

describe("starsInWords", () => {
  it("writes a rating the way a sentence needs it", () => {
    expect(starsInWords(0.5)).toBe("half a star");
    expect(starsInWords(1)).toBe("1 star");
    expect(starsInWords(3.5)).toBe("3.5 stars");
    expect(starsInWords(5)).toBe("5 stars");
  });
});

describe("ratingSentences", () => {
  it("says nothing with fewer rated films than the read needs", () => {
    expect(ratingSentences(filmsRated(Array.from({ length: TASTE_READ_MIN_RATED - 1 }, () => 4)))).toEqual([]);
    expect(hasEnoughRatings(filmsRated(Array.from({ length: TASTE_READ_MIN_RATED - 1 }, () => 4)))).toBe(false);
    expect(ratingSentences([])).toEqual([]);
  });

  it("names the rating given most often, the highest rating and its latest film", () => {
    const films = filmsRated([0.5, 2, 3, 4, 4, 4, 4.5, 5, 5, 3.5]);
    expect(hasEnoughRatings(films)).toBe(true);
    expect(ratingSentences(films)).toEqual([
      "Your ratings run the whole scale, and you give 4 stars most often: 3 of your 10 ratings.",
      "Your highest rating is 5 stars, given to 2 films, about 1 in 5, most recently Film 8.",
    ]);
  });

  it("names both ratings when two are given equally often", () => {
    const films = filmsRated([0.5, 3, 3, 4, 4, 5]);
    expect(ratingSentences(films)[0]).toBe("Your ratings run the whole scale, and you give 3 and 4 stars most often, 2 times each.");
  });

  it("names no rating when three or more are given equally often", () => {
    const films = filmsRated([2, 3, 4, 4.5, 5]);
    expect(ratingSentences(films)[0]).toBe("You have never rated a film below 2 stars.");
  });

  it("says when the person has never used the top or the bottom of the scale", () => {
    const films = filmsRated([2, 3, 3, 3, 4, 4.5]);
    expect(ratingSentences(films)).toEqual([
      "You have never rated a film below 2 stars, and you give 3 stars most often: 3 of your 6 ratings.",
      "Your highest rating is 4.5 stars, not 5, given to 1 film, about 1 in 6: Film 5.",
    ]);
  });

  it("says how low the ratings go when they stop short of the top", () => {
    expect(ratingSentences(filmsRated([0.5, 3, 3, 3, 4]))[0]).toBe(
      "Your ratings go as low as half a star, and you give 3 stars most often: 3 of your 5 ratings.",
    );
  });

  it("leaves the share out when most films have the highest rating", () => {
    const films = filmsRated([5, 5, 5, 5, 4]);
    expect(ratingSentences(films)[1]).toBe("Your highest rating is 5 stars, given to 4 films, most recently Film 3.");
  });

  it("ignores unrated films, and writes large counts with separators", () => {
    const films = [...filmsRated(Array.from({ length: 2400 }, (_, index) => (index < 1200 ? 3 : index < 2399 ? 0.5 : 5))), film("Unrated", null)];
    expect(ratingSentences(films)).toEqual([
      "Your ratings run the whole scale, and you give 3 stars most often: 1,200 of your 2,400 ratings.",
      "Your highest rating is 5 stars, given to 1 film, about 1 in 2,400: Film 2399.",
    ]);
  });

  it("adds no full stop after a title that ends the sentence itself", () => {
    const films = [...filmsRated([1, 2, 3, 4]), film("What Now?", 5, "2024-01-01")];
    expect(ratingSentences(films)[1]).toBe("Your highest rating is 5 stars, given to 1 film, about 1 in 5: What Now?");
  });
});
