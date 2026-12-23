import { describe, expect, it } from "vitest";
import {
  TASTE_CARD_POSTERS,
  TASTE_CINEMA_MIN_SHARE,
  TASTE_GENEROUS_MIN_AVERAGE_RATING,
  TASTE_GENRE_MIN_FILMS,
  TASTE_GENRE_POSTERS,
  TASTE_LONG_MIN_AVERAGE_MINUTES,
  TASTE_OLDER_BEFORE_YEAR,
  TASTE_OLDER_MIN_SHARE,
  TASTE_SPLIT_MIN_RATING_SPREAD,
  TASTE_STORY_MIN_FILMS,
  TASTE_STYLE_MIN_FILMS,
  TASTE_TOUGH_MAX_AVERAGE_RATING,
} from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { demoLogs } from "@/lib/demo/logs";
import type { Film, Log } from "@/lib/films/types";
import { buildTasteStory, DEFAULT_STYLE, pickStyle, STYLE_RULES, type FilmForStory, type LogForStory, type StyleNumbers } from "./story";

// A made-up film. Each test names only the facts it is about.
function film(id: string, facts: Partial<Film> = {}): Film {
  return {
    id,
    title: `Film ${id}`,
    director: "Someone",
    year: 2020,
    runtime: 100,
    genre: "Drama",
    synopsis: "",
    accent: "#f78fb3",
    everyoneScore: 3.5,
    ratingCount: 10,
    ...facts,
  };
}

let nextLog = 0;
function log(filmId: string, facts: Partial<Log> = {}): Log {
  nextLog += 1;
  return { id: `log${nextLog}`, filmId, rating: 3.5, watchedOn: "2025-06-01", text: "", ...facts };
}

/** That many plain films, each logged once: a person about whom nothing stands out. */
function plainFilms(count: number, facts: Partial<Film> = {}): Film[] {
  return Array.from({ length: count }, (_, index) => film(`f${index}`, facts));
}

function logEach(films: Film[], facts: Partial<Log> = {}): Log[] {
  return films.map((one) => log(one.id, facts));
}

// Numbers where no rule applies. Each rule test moves one of them to its threshold.
const plain: StyleNumbers = {
  filmCount: 10,
  cinemaCount: 0,
  cinemaShare: 0,
  olderCount: 0,
  olderShare: 0,
  averageRuntime: 100,
  averageRating: 3.5,
  lowestRating: 3,
  highestRating: 4,
  ratingSpread: 0.5,
};

describe("films watched", () => {
  it("counts finished films and adds up their hours", () => {
    const films = [film("a", { runtime: 90 }), film("b", { runtime: 120 }), film("c", { runtime: 150 })];
    const story = buildTasteStory(logEach(films), films);
    expect(story?.filmCount).toBe(3);
    expect(story?.hours).toBe(6);
  });

  it("rounds hours to the nearest whole hour", () => {
    const films = [film("a", { runtime: 100 }), film("b", { runtime: 100 }), film("c", { runtime: 100 })];
    expect(buildTasteStory(logEach(films), films)?.hours).toBe(5);
  });

  it("counts a film watched twice once, but counts its hours twice", () => {
    const films = [film("a", { runtime: 120 }), film("b", { runtime: 120 }), film("c", { runtime: 120 })];
    const story = buildTasteStory([...logEach(films), log("a", { watchedOn: "2025-07-01" })], films);
    expect(story?.filmCount).toBe(3);
    expect(story?.hours).toBe(8);
  });

  it("counts a log kept private, because the story is the person's own", () => {
    const films = plainFilms(3);
    expect(buildTasteStory(logEach(films, { onlyMe: true }), films)?.filmCount).toBe(3);
  });

  it("leaves out a log whose film is gone", () => {
    const films = plainFilms(3);
    expect(buildTasteStory([...logEach(films), log("no-such-film")], films)?.filmCount).toBe(3);
  });
});

describe("films not finished", () => {
  const films = [...plainFilms(3), film("stopped", { runtime: 600, genre: "Horror" })];

  it("leaves them out of the count and the hours, and counts them on their own", () => {
    const story = buildTasteStory([...logEach(films.slice(0, 3)), log("stopped", { didNotFinish: true, rating: undefined })], films);
    expect(story?.filmCount).toBe(3);
    expect(story?.hours).toBe(5);
    expect(story?.didNotFinishCount).toBe(1);
  });

  it("leaves their ratings out, even when one was given", () => {
    const story = buildTasteStory([...logEach(films.slice(0, 3)), log("stopped", { didNotFinish: true, rating: 5 })], films);
    expect(story?.topFilms.map((one) => one.id)).not.toContain("stopped");
  });

  it("do not count as unfinished once the person went back and finished the film", () => {
    const logs = [...logEach(films.slice(0, 3)), log("stopped", { didNotFinish: true }), log("stopped", { watchedOn: "2025-08-01" })];
    const story = buildTasteStory(logs, films);
    expect(story?.filmCount).toBe(4);
    expect(story?.didNotFinishCount).toBe(0);
  });

  it("do not help reach the number of films a story needs", () => {
    const logs = [...logEach(films.slice(0, TASTE_STORY_MIN_FILMS - 1)), log("stopped", { didNotFinish: true })];
    expect(buildTasteStory(logs, films)).toBeNull();
  });
});

describe("viewing style rules", () => {
  it("has a rule for each habit, in priority order", () => {
    expect(STYLE_RULES.map((rule) => rule.name)).toEqual([
      "big-screen",
      "older-decades",
      "long-films",
      "tough-rater",
      "generous-rater",
      "strong-feelings",
    ]);
  });

  it("uses the default line when nothing stands out", () => {
    expect(pickStyle(plain)).toEqual({ rule: "default", line: DEFAULT_STYLE.line, detail: "Your films run 1h 40m on average." });
  });

  it("big screen: at the share, not just under it", () => {
    expect(pickStyle({ ...plain, cinemaCount: 5, cinemaShare: TASTE_CINEMA_MIN_SHARE })).toMatchObject({
      rule: "big-screen",
      detail: "5 of your 10 films were seen in a cinema.",
    });
    expect(pickStyle({ ...plain, cinemaShare: TASTE_CINEMA_MIN_SHARE - 0.01 }).rule).toBe("default");
  });

  it("older decades: at the share, not just under it", () => {
    expect(pickStyle({ ...plain, olderCount: 4, olderShare: TASTE_OLDER_MIN_SHARE })).toMatchObject({
      rule: "older-decades",
      detail: `4 of your 10 films were made before ${TASTE_OLDER_BEFORE_YEAR}.`,
    });
    expect(pickStyle({ ...plain, olderShare: TASTE_OLDER_MIN_SHARE - 0.01 }).rule).toBe("default");
  });

  it("long films: at the average runtime, not just under it", () => {
    expect(pickStyle({ ...plain, averageRuntime: TASTE_LONG_MIN_AVERAGE_MINUTES })).toMatchObject({
      rule: "long-films",
      detail: "Your films run 2h 15m on average.",
    });
    expect(pickStyle({ ...plain, averageRuntime: TASTE_LONG_MIN_AVERAGE_MINUTES - 1 }).rule).toBe("default");
  });

  it("tough rater: at the average rating, not just over it", () => {
    expect(pickStyle({ ...plain, averageRating: TASTE_TOUGH_MAX_AVERAGE_RATING })).toMatchObject({
      rule: "tough-rater",
      detail: "Your average rating is 2.8 out of 5.",
    });
    expect(pickStyle({ ...plain, averageRating: TASTE_TOUGH_MAX_AVERAGE_RATING + 0.01 }).rule).toBe("default");
  });

  it("generous rater: at the average rating, not just under it", () => {
    expect(pickStyle({ ...plain, averageRating: TASTE_GENEROUS_MIN_AVERAGE_RATING })).toMatchObject({
      rule: "generous-rater",
      detail: "Your average rating is 4.0 out of 5.",
    });
    expect(pickStyle({ ...plain, averageRating: TASTE_GENEROUS_MIN_AVERAGE_RATING - 0.01 }).rule).toBe("default");
  });

  it("strong feelings: at the spread, not just under it", () => {
    expect(pickStyle({ ...plain, ratingSpread: TASTE_SPLIT_MIN_RATING_SPREAD, lowestRating: 1, highestRating: 5 })).toMatchObject({
      rule: "strong-feelings",
      detail: "Your ratings run from 1 to 5 stars.",
    });
    expect(pickStyle({ ...plain, ratingSpread: TASTE_SPLIT_MIN_RATING_SPREAD - 0.01 }).rule).toBe("default");
  });

  it("gives the line to the earlier rule when several apply", () => {
    const everything: StyleNumbers = {
      ...plain,
      cinemaShare: 1,
      olderShare: 1,
      averageRuntime: 200,
      averageRating: 4.5,
      ratingSpread: 2,
    };
    expect(pickStyle(everything).rule).toBe("big-screen");
    expect(pickStyle({ ...everything, cinemaShare: 0 }).rule).toBe("older-decades");
    expect(pickStyle({ ...everything, cinemaShare: 0, olderShare: 0 }).rule).toBe("long-films");
    expect(pickStyle({ ...everything, cinemaShare: 0, olderShare: 0, averageRuntime: 100 }).rule).toBe("generous-rater");
    expect(pickStyle({ ...everything, cinemaShare: 0, olderShare: 0, averageRuntime: 100, averageRating: 2 }).rule).toBe("tough-rater");
    expect(pickStyle({ ...everything, cinemaShare: 0, olderShare: 0, averageRuntime: 100, averageRating: 3.5 }).rule).toBe(
      "strong-feelings",
    );
  });

  it("skips the rating rules when nothing was rated", () => {
    const unrated: StyleNumbers = { ...plain, averageRating: null, lowestRating: null, highestRating: null, ratingSpread: null };
    expect(pickStyle(unrated).rule).toBe("default");
  });
});

describe("viewing style from real logs", () => {
  it("reads the cinema share from how each film was watched", () => {
    const films = plainFilms(6);
    const logs = [
      log("f0", { howWatched: "cinema" }),
      log("f1", { howWatched: "35mm" }),
      log("f2", { howWatched: "70mm" }),
      log("f3", { howWatched: "home" }),
      log("f4", { howWatched: "disc" }),
      log("f5"),
    ];
    expect(buildTasteStory(logs, films)?.style).toMatchObject({
      rule: "big-screen",
      detail: "3 of your 6 films were seen in a cinema.",
    });
  });

  it("reads the older share from release years, where the cutoff year itself is not older", () => {
    const films = [
      film("a", { year: TASTE_OLDER_BEFORE_YEAR - 1 }),
      film("b", { year: TASTE_OLDER_BEFORE_YEAR - 20 }),
      film("c", { year: TASTE_OLDER_BEFORE_YEAR }),
      film("d"),
      film("e"),
    ];
    expect(buildTasteStory(logEach(films), films)?.style).toMatchObject({
      rule: "older-decades",
      detail: `2 of your 5 films were made before ${TASTE_OLDER_BEFORE_YEAR}.`,
    });
  });

  it("reads the average runtime", () => {
    const films = plainFilms(5, { runtime: 141 });
    expect(buildTasteStory(logEach(films), films)?.style).toMatchObject({
      rule: "long-films",
      detail: "Your films run 2h 21m on average.",
    });
  });

  it("reads the average rating", () => {
    const films = plainFilms(5);
    expect(buildTasteStory(logEach(films, { rating: 4.5 }), films)?.style?.rule).toBe("generous-rater");
    expect(buildTasteStory(logEach(films, { rating: 2 }), films)?.style?.rule).toBe("tough-rater");
  });

  it("reads how far apart the ratings are", () => {
    const films = plainFilms(6);
    const logs = films.map((one, index) => log(one.id, { rating: index % 2 === 0 ? 1.5 : 5 }));
    expect(buildTasteStory(logs, films)?.style).toMatchObject({
      rule: "strong-feelings",
      detail: "Your ratings run from 1.5 to 5 stars.",
    });
  });

  it("uses a rewatch's rating in place of the first one", () => {
    const films = plainFilms(5);
    const first = logEach(films, { rating: 2, watchedOn: "2025-01-01" });
    const again = logEach(films, { rating: 4.5, watchedOn: "2025-02-01" });
    expect(buildTasteStory([...first, ...again], films)?.style?.rule).toBe("generous-rater");
  });
});

describe("top genre", () => {
  it("is the genre with the most films, with its count", () => {
    const films = [film("a", { genre: "Horror" }), film("b", { genre: "Horror" }), film("c", { genre: "Drama" })];
    expect(buildTasteStory(logEach(films), films)?.topGenre).toMatchObject({ genre: "Horror", count: 2 });
  });

  it("breaks a tie by the higher average rating", () => {
    const films = [
      film("d1", { genre: "Drama" }),
      film("d2", { genre: "Drama" }),
      film("h1", { genre: "Horror" }),
      film("h2", { genre: "Horror" }),
    ];
    const logs = [log("d1", { rating: 3 }), log("d2", { rating: 4 }), log("h1", { rating: 4 }), log("h2", { rating: 4 })];
    expect(buildTasteStory(logs, films)?.topGenre?.genre).toBe("Horror");
  });

  it("breaks a tie in both by name, so it never flips", () => {
    const films = [
      film("h1", { genre: "Horror" }),
      film("h2", { genre: "Horror" }),
      film("d1", { genre: "Drama" }),
      film("d2", { genre: "Drama" }),
    ];
    expect(buildTasteStory(logEach(films), films)?.topGenre?.genre).toBe("Drama");
  });

  it("shows a few of its posters, the highest rated first", () => {
    const films = plainFilms(TASTE_GENRE_POSTERS + 2);
    const logs = films.map((one, index) => log(one.id, { rating: 1 + index * 0.5 }));
    const posters = buildTasteStory(logs, films)?.topGenre?.films.map((one) => one.id);
    expect(posters).toHaveLength(TASTE_GENRE_POSTERS);
    expect(posters?.[0]).toBe(`f${TASTE_GENRE_POSTERS + 1}`);
  });
});

describe("final card", () => {
  it("shows up to four of the highest-rated films, best first", () => {
    const films = plainFilms(6);
    const logs = films.map((one, index) => log(one.id, { rating: 1 + index * 0.5 }));
    const story = buildTasteStory(logs, films, "pranav");
    expect(story?.name).toBe("pranav");
    expect(story?.topFilms.map((one) => one.id)).toEqual(["f5", "f4", "f3", "f2"].slice(0, TASTE_CARD_POSTERS));
  });

  it("puts the newer of two equal ratings first", () => {
    const films = plainFilms(3);
    const logs = [
      log("f0", { rating: 4, watchedOn: "2025-01-01" }),
      log("f1", { rating: 4, watchedOn: "2025-03-01" }),
      log("f2", { rating: 4, watchedOn: "2025-02-01" }),
    ];
    expect(buildTasteStory(logs, films)?.topFilms.map((one) => one.id)).toEqual(["f1", "f2", "f0"]);
  });
});

describe("very few films", () => {
  it("has no story with no logs", () => {
    expect(buildTasteStory([], demoFilms)).toBeNull();
  });

  it("has no story one film short of the minimum, and one at it", () => {
    const films = plainFilms(TASTE_STORY_MIN_FILMS);
    expect(buildTasteStory(logEach(films.slice(1)), films)).toBeNull();
    expect(buildTasteStory(logEach(films), films)).not.toBeNull();
  });

  it("skips the viewing style slide below its minimum", () => {
    const films = plainFilms(TASTE_STYLE_MIN_FILMS);
    const tooFew = buildTasteStory(logEach(films.slice(1)), films);
    expect(tooFew?.style).toBeNull();
    expect(tooFew?.slides).not.toContain("style");
    expect(buildTasteStory(logEach(films), films)?.slides).toContain("style");
  });

  it("skips the top genre slide when no genre has enough films", () => {
    const genres = ["Drama", "Horror", "Comedy", "Romance", "Thriller"];
    const films = genres.map((genre) => film(genre, { genre }));
    const story = buildTasteStory(logEach(films), films);
    expect(TASTE_GENRE_MIN_FILMS).toBeGreaterThan(1);
    expect(story?.topGenre).toBeNull();
    expect(story?.slides).toEqual(["watched", "style", "card"]);
  });

  it("is only the count and the card with three films in three genres", () => {
    const films = [film("a", { genre: "Drama" }), film("b", { genre: "Horror" }), film("c", { genre: "Comedy" })];
    const story = buildTasteStory(logEach(films), films);
    expect(story?.slides).toEqual(["watched", "card"]);
    expect(story?.topFilms).toHaveLength(3);
  });
});

describe("the demo log", () => {
  it("plays all four slides", () => {
    const story = buildTasteStory(demoLogs, demoFilms);
    expect(story?.slides).toEqual(["watched", "style", "genre", "card"]);
    expect(story?.filmCount).toBe(6);
    expect(story?.didNotFinishCount).toBe(1);
    expect(story?.topGenre).toMatchObject({ genre: "Drama", count: 2 });
    expect(story?.topFilms[0].id).toBe("orbit");
  });
});

describe("private logs on the card", () => {
  it("counts a private log but keeps its poster off the card", () => {
    const films = ["a", "b", "c", "d"].map((id) => ({ id, title: id, director: "x", year: 2000, runtime: 100, genre: "Drama", synopsis: "", accent: "#888888", everyoneScore: 3, ratingCount: 10 }));
    const logs = films.map((film, index) => ({ id: `l${index}`, filmId: film.id, rating: 5, text: "", watchedOn: `2025-01-0${index + 1}`, onlyMe: film.id === "a" }));
    const story = buildTasteStory(logs as never, films as never);
    expect(story?.filmCount).toBe(4);
    expect(story?.topFilms.map((film) => film.title)).not.toContain("a");
  });
});

describe("films we know little about", () => {
  // A film brought from another place: a title and nothing else. A runtime of 0 and a genre of "" mean not known.
  const unknown = (id: string): FilmForStory => ({ id, title: `Film ${id}`, runtime: 0, genre: "" });

  it("says 0 hours when the runtime of any finished film is not known", () => {
    const films: FilmForStory[] = [...plainFilms(TASTE_STYLE_MIN_FILMS, { runtime: 120 }), unknown("x")];
    const story = buildTasteStory(logEach(films as Film[]), films);
    expect(story?.filmCount).toBe(TASTE_STYLE_MIN_FILMS + 1);
    expect(story?.hours).toBe(0);
  });

  it("still adds up the hours when the film with no runtime was not finished", () => {
    const films: FilmForStory[] = [...plainFilms(TASTE_STORY_MIN_FILMS, { runtime: 120 }), unknown("x")];
    const logs = [...logEach(films.slice(0, -1) as Film[]), log("x", { didNotFinish: true })];
    expect(buildTasteStory(logs, films)?.hours).toBe(TASTE_STORY_MIN_FILMS * 2);
  });

  it("has no top genre, and no genre slide, when the genre of any film is not known", () => {
    const known = plainFilms(TASTE_GENRE_MIN_FILMS + TASTE_STYLE_MIN_FILMS, { genre: "Drama" });
    expect(buildTasteStory(logEach(known), known)?.topGenre?.genre).toBe("Drama");

    const films: FilmForStory[] = [...known, unknown("x")];
    const story = buildTasteStory(logEach(films as Film[]), films);
    expect(story?.topGenre).toBeNull();
    expect(story?.slides).not.toContain("genre");
  });

  it("has no average runtime, so the default line counts the films in its place", () => {
    const films: FilmForStory[] = [...plainFilms(TASTE_STYLE_MIN_FILMS), unknown("x")];
    const story = buildTasteStory(logEach(films as Film[]), films);
    expect(story?.style).toEqual({
      rule: DEFAULT_STYLE.name,
      line: DEFAULT_STYLE.line,
      detail: `That is across the ${TASTE_STYLE_MIN_FILMS + 1} films you have finished.`,
    });
  });

  it("never calls someone a watcher of long films from the runtimes of only some of them", () => {
    const numbers: StyleNumbers = { ...plain, averageRuntime: null };
    expect(pickStyle(numbers).rule).toBe(DEFAULT_STYLE.name);
    expect(pickStyle(numbers).detail).toBe(`That is across the ${plain.filmCount} films you have finished.`);

    const films: FilmForStory[] = [...plainFilms(TASTE_STYLE_MIN_FILMS, { runtime: TASTE_LONG_MIN_AVERAGE_MINUTES * 2 }), unknown("x")];
    expect(buildTasteStory(logEach(films as Film[]), films)?.style?.rule).toBe(DEFAULT_STYLE.name);
  });

  it("does not count a film with no year as an older one", () => {
    const films: FilmForStory[] = Array.from({ length: TASTE_STYLE_MIN_FILMS }, (_, index) => ({ ...unknown(`u${index}`), runtime: 100, genre: "Drama" }));
    const story = buildTasteStory(logEach(films as Film[]), films);
    expect(story?.style?.rule).toBe(DEFAULT_STYLE.name);
  });

  it("tells a whole story of films known by title alone: a count and a card, with nothing made up", () => {
    const films = Array.from({ length: TASTE_STYLE_MIN_FILMS }, (_, index) => unknown(`u${index}`));
    const logs: LogForStory[] = films.map((one, index) => ({ id: `plain${index}`, filmId: one.id, text: "" }));
    const story = buildTasteStory(logs, films);
    expect(story).toMatchObject({ filmCount: TASTE_STYLE_MIN_FILMS, hours: 0, didNotFinishCount: 0, topGenre: null, slides: ["watched", "style", "card"] });
    expect(story?.style?.detail).toBe(`That is across the ${TASTE_STYLE_MIN_FILMS} films you have finished.`);
    expect(story?.topFilms).toHaveLength(Math.min(TASTE_CARD_POSTERS, TASTE_STYLE_MIN_FILMS));
  });

  it("counts a log with no watch date as the oldest, so a dated rewatch's rating is the one used", () => {
    const films = plainFilms(TASTE_STYLE_MIN_FILMS);
    const logs: LogForStory[] = [
      ...logEach(films.slice(1), { rating: 3 }),
      { id: "undated", filmId: films[0].id, rating: 0.5, text: "" },
      log(films[0].id, { rating: 5, watchedOn: "2001-01-01" }),
    ];
    expect(buildTasteStory(logs, films)?.topFilms[0].id).toBe(films[0].id);
  });
});
