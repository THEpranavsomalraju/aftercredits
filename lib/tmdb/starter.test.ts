import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { starterTmdbIds } from "@/lib/demo/starter";
import type { TmdbFilm } from "./client";
import { loadStarterFilms, overlayFilm } from "./starter";

const demo = demoFilms[0];

const real: TmdbFilm = {
  tmdbId: 101,
  title: "Real Film",
  year: 1999,
  runtime: 120,
  genre: "Science Fiction",
  synopsis: "What happens in it.",
  director: "A Real Director",
  directors: [{ id: 7, name: "A Real Director" }],
  posterPath: "/poster.jpg",
  backdropPath: "/backdrop.jpg",
  details: {
    cinematography: [{ id: 8, name: "A Real Camera Person" }],
    editing: [],
    music: [],
    writing: [],
    cast: [],
    countries: ["France"],
    language: "French",
    originalTitle: "",
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("starterTmdbIds", () => {
  it("pairs every demo film with a different real film", () => {
    expect(Object.keys(starterTmdbIds).sort()).toEqual(demoFilms.map((film) => film.id).sort());
    expect(new Set(Object.values(starterTmdbIds)).size).toBe(demoFilms.length);
  });
});

describe("overlayFilm", () => {
  it("takes the details and images from TMDB", () => {
    expect(overlayFilm(demo, real, "#abcdef")).toMatchObject({
      title: "Real Film",
      year: 1999,
      runtime: 120,
      genre: "Science Fiction",
      synopsis: "What happens in it.",
      director: "A Real Director",
      poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
      backdrop: "https://image.tmdb.org/t/p/w1280/backdrop.jpg",
      accent: "#abcdef",
    });
  });

  it("takes the crew, cast, and country details from TMDB", () => {
    expect(overlayFilm(demo, real, "#abcdef").details).toEqual(real.details);
  });

  it("keeps the TMDB id and the directors as people, so the crew screen can link both ways", () => {
    expect(overlayFilm(demo, real, "#abcdef")).toMatchObject({
      tmdbId: 101,
      directors: [{ id: 7, name: "A Real Director" }],
    });
  });

  it("keeps the demo film's id, score, and rating count, so reviews and logs still match", () => {
    const film = overlayFilm(demo, real, "#abcdef");
    expect(film.id).toBe(demo.id);
    expect(film.everyoneScore).toBe(demo.everyoneScore);
    expect(film.ratingCount).toBe(demo.ratingCount);
  });

  it("keeps the demo accent when the poster gave no color", () => {
    expect(overlayFilm(demo, real, null).accent).toBe(demo.accent);
  });

  it("keeps the demo's values where TMDB has none, and leaves out missing images", () => {
    const bare = { ...real, runtime: 0, genre: "", director: "", synopsis: "", posterPath: null, backdropPath: null };
    const film = overlayFilm(demo, bare, null);
    expect(film).toMatchObject({ runtime: demo.runtime, genre: demo.genre, director: demo.director, synopsis: demo.synopsis });
    expect(film.poster).toBeUndefined();
    expect(film.backdrop).toBeUndefined();
  });
});

describe("loadStarterFilms", () => {
  // Answers every TMDB film request with a made-up film named after the id asked for.
  const answerEveryFilm = () =>
    vi.fn(async (url: string) => {
      const tmdbId = Number(new URL(url).pathname.split("/").pop());
      return Response.json({
        id: tmdbId,
        title: `Film ${tmdbId}`,
        release_date: "2001-01-01",
        runtime: 100,
        overview: "Overview.",
        genres: [{ name: "Drama" }],
        poster_path: `/${tmdbId}.jpg`,
        backdrop_path: null,
        credits: { crew: [{ id: 7, job: "Director", name: "Director" }] },
      });
    });

  it("returns every demo film as its real film, in the same order", async () => {
    vi.stubGlobal("fetch", answerEveryFilm());

    const films = await loadStarterFilms("test-token", async () => "#123456");

    expect(films.map((film) => film.id)).toEqual(demoFilms.map((film) => film.id));
    expect(films[0].title).toBe(`Film ${starterTmdbIds[demoFilms[0].id]}`);
    expect(films[0].poster).toBe(`https://image.tmdb.org/t/p/w500/${starterTmdbIds[demoFilms[0].id]}.jpg`);
    expect(films.every((film) => film.accent === "#123456")).toBe(true);
  });

  it("throws when any film fails, so nobody sees a mix of real and made-up films", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await expect(loadStarterFilms("test-token", async () => null)).rejects.toThrow("TMDB answered 500");
  });
});
