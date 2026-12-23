import { describe, expect, it } from "vitest";
import { TASTE_CARD_POSTERS, TASTE_GENRE_MIN_FILMS, TASTE_STORY_MIN_FILMS, TASTE_STYLE_MIN_FILMS } from "@/lib/config";
import type { LogFilm, MyLog } from "@/lib/logs/mine";
import { toCatalogue, type CatalogueFilm } from "@/lib/logs/view";
import { myTasteStory } from "./mine";
import { DEFAULT_STYLE } from "./story";

// Every film and log here is made up.
const NOW = "2026-12-22T10:00:00.000Z";

/** A film we have a page for: known in full. */
const known = (n: number, facts: Partial<CatalogueFilm> = {}): CatalogueFilm => ({
  id: `film-${n}`,
  tmdbId: n,
  title: `Film ${n}`,
  director: "Someone",
  year: 2020,
  runtime: 120,
  genre: "Drama",
  accent: "#f78fb3",
  poster: `https://image.tmdb.org/t/p/w500/${n}.jpg`,
  ...facts,
});
/** The same film as a file brings it: a TMDB id, a title, and little else. */
const brought = (n: number, more: Partial<LogFilm> = {}): LogFilm => ({ filmId: `tmdb-${n}`, tmdbId: n, title: `Brought ${n}`, ...more });

let next = 0;
const log = (film: LogFilm, more: Partial<MyLog> = {}): MyLog => ({ id: `log-${++next}`, film, rating: 3.5, watchedOn: "2026-03-01", text: "", loggedAt: NOW, ...more });

const range = (count: number, from = 1) => Array.from({ length: count }, (_, index) => from + index);
const NONE = toCatalogue([], false);

describe("myTasteStory", () => {
  it("has no story until enough films are finished", () => {
    expect(myTasteStory([], NONE)).toBeNull();
    const nearly = range(TASTE_STORY_MIN_FILMS - 1).map((n) => log(brought(n)));
    expect(myTasteStory(nearly, NONE)).toBeNull();
    expect(myTasteStory([...nearly, log(brought(99))], NONE)?.filmCount).toBe(TASTE_STORY_MIN_FILMS);
  });

  it("tells the whole story when every film is in the catalogue: hours, a style with the runtime line, a top genre", () => {
    const count = Math.max(TASTE_STYLE_MIN_FILMS, TASTE_GENRE_MIN_FILMS);
    const films = range(count).map((n) => known(n));
    // The logs know their films the way a file does, by TMDB's id.
    const story = myTasteStory(range(count).map((n) => log(brought(n))), toCatalogue(films, false));

    expect(story).toMatchObject({ filmCount: count, hours: count * 2, slides: ["watched", "style", "genre", "card"] });
    expect(story?.style).toEqual({ rule: DEFAULT_STYLE.name, line: DEFAULT_STYLE.line, detail: "Your films run 2h 0m on average." });
    expect(story?.topGenre).toMatchObject({ genre: "Drama", count });
    // The catalogue's title and poster are the ones drawn.
    expect(story?.topFilms[0]).toMatchObject({ title: expect.stringMatching(/^Film /), poster: expect.stringContaining("image.tmdb.org") });
  });

  it("with a film it knows only by title: hours 0, no top genre, and the line that counts films in place of the runtime", () => {
    const count = Math.max(TASTE_STYLE_MIN_FILMS, TASTE_GENRE_MIN_FILMS);
    const films = range(count).map((n) => known(n));
    const logs = [...range(count).map((n) => log(brought(n))), log(brought(500))];
    const story = myTasteStory(logs, toCatalogue(films, false));

    expect(story?.filmCount).toBe(count + 1);
    expect(story?.hours).toBe(0);
    expect(story?.topGenre).toBeNull();
    expect(story?.slides).toEqual(["watched", "style", "card"]);
    expect(story?.style?.detail).toBe(`That is across the ${count + 1} films you have finished.`);
  });

  it("works with no catalogue at all, from what each log carries of its film", () => {
    const logs = range(TASTE_STYLE_MIN_FILMS).map((n) => log(brought(n, { poster: `https://image.tmdb.org/t/p/w500/b${n}.jpg`, accent: "#112233" }), { rating: n === 2 ? 5 : 2 }));
    const story = myTasteStory(logs, NONE);
    expect(story).toMatchObject({ filmCount: TASTE_STYLE_MIN_FILMS, hours: 0, topGenre: null, didNotFinishCount: 0 });
    expect(story?.topFilms).toHaveLength(Math.min(TASTE_CARD_POSTERS, TASTE_STYLE_MIN_FILMS));
    expect(story?.topFilms[0]).toEqual({ id: "tmdb:2", title: "Brought 2", poster: "https://image.tmdb.org/t/p/w500/b2.jpg", accent: "#112233" });
  });

  it("counts a film logged several times once, and uses its newest rating", () => {
    const logs = [
      ...range(TASTE_STORY_MIN_FILMS).map((n) => log(brought(n), { rating: 3 })),
      log(brought(1), { watchedOn: "2020-01-01", rating: 0.5 }),
      log(brought(1), { watchedOn: "2026-06-01", rating: 5, rewatch: true }),
      // No watch date counts as the oldest.
      log(brought(1), { watchedOn: undefined, rating: 1 }),
    ];
    const story = myTasteStory(logs, NONE);
    expect(story?.filmCount).toBe(TASTE_STORY_MIN_FILMS);
    expect(story?.topFilms[0].id).toBe("tmdb:1");
  });

  it("counts a film reached from its own page and from a file as one film", () => {
    const films = range(TASTE_STORY_MIN_FILMS).map((n) => known(n));
    const logs = [
      ...range(TASTE_STORY_MIN_FILMS).map((n) => log(brought(n))),
      log({ filmId: "film-1", tmdbId: 1, title: "Film 1" }, { watchedOn: "2026-04-01" }),
    ];
    expect(myTasteStory(logs, toCatalogue(films, false))?.filmCount).toBe(TASTE_STORY_MIN_FILMS);
  });

  it("counts logs however they are kept: brought by a file, unpublished, or without a date or a rating", () => {
    const logs = [
      ...range(TASTE_STORY_MIN_FILMS - 1).map((n) => log(brought(n), { importId: "first", unpublished: true, text: "A note.", rating: undefined, watchedOn: undefined })),
      log(brought(50)),
    ];
    expect(myTasteStory(logs, NONE)?.filmCount).toBe(TASTE_STORY_MIN_FILMS);
  });

  it("leaves a film that was not finished out of the count, and counts it on its own", () => {
    const logs = [...range(TASTE_STORY_MIN_FILMS).map((n) => log(brought(n))), log(brought(70), { didNotFinish: true, rating: undefined })];
    expect(myTasteStory(logs, NONE)).toMatchObject({ filmCount: TASTE_STORY_MIN_FILMS, didNotFinishCount: 1 });
  });

  it("keeps the poster of a private log off the card", () => {
    const logs = [...range(TASTE_STORY_MIN_FILMS).map((n) => log(brought(n), { rating: 2 })), log(brought(80), { rating: 5, onlyMe: true })];
    const story = myTasteStory(logs, NONE);
    expect(story?.filmCount).toBe(TASTE_STORY_MIN_FILMS + 1);
    expect(story?.topFilms.map((film) => film.id)).not.toContain("tmdb:80");
  });
});
