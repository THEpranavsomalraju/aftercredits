import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { starterTmdbIds } from "@/lib/demo/starter";
import type { TmdbFilm } from "./client";
import { loadStarterFilms, overlayFilm } from "./starter";

const demo = demoFilms[0];

const real: TmdbFilm = {
  tmdbId: 101,
  adult: false,
  title: "Real Film",
  year: 1999,
  releaseDate: "1999-05-05",
  runtime: 120,
  genre: "Science Fiction",
  genres: ["Science Fiction"],
  synopsis: "What happens in it.",
  director: "A Real Director",
  directors: [{ id: 7, name: "A Real Director" }],
  posterPath: "/poster.jpg",
  backdropPath: "/backdrop.jpg",
  wikidataId: "Q101",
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

  it("adds the aspect ratio and color that Wikidata has, and leaves out the ones it does not", () => {
    const both = overlayFilm(demo, real, null, { aspectRatio: "2.39:1", colour: "Colour" });
    expect(both.details).toEqual({ ...real.details, aspectRatio: "2.39:1", colour: "Colour" });

    const one = overlayFilm(demo, real, null, { aspectRatio: "", colour: "Black and white" });
    expect(one.details).toEqual({ ...real.details, colour: "Black and white" });

    expect(overlayFilm(demo, real, null, { aspectRatio: "", colour: "" }).details).toEqual(real.details);
  });

  it("adds the awards and the registry year that Wikidata has", () => {
    const awards = { shown: [{ name: "Golden Bear", year: 1957, won: true }], moreWins: 0, moreNominations: 0 };
    const film = overlayFilm(demo, real, null, { aspectRatio: "", colour: "", awards, registryYear: 2007 });
    expect(film.details).toEqual({ ...real.details, awards, registryYear: 2007 });
  });

  it("keeps the Wikidata id and the Wikipedia article's title, which the fuller awards are found by", () => {
    const film = overlayFilm(demo, real, null, { aspectRatio: "", colour: "", wikipediaTitle: "Real Film (1999 film)" });
    expect(film.wikidataId).toBe("Q101");
    expect(film.wikipediaTitle).toBe("Real Film (1999 film)");

    const without = overlayFilm(demo, { ...real, wikidataId: "" }, null, { aspectRatio: "", colour: "" });
    expect(without).not.toHaveProperty("wikidataId");
    expect(without).not.toHaveProperty("wikipediaTitle");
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
  /** A made-up TMDB film named after its id. Its Wikidata id is "Q" and the same number. */
  const tmdbAnswer = (url: URL) => {
    const tmdbId = Number(url.pathname.split("/").pop());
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
      external_ids: { wikidata_id: `Q${tmdbId}` },
    });
  };

  /** Answers every TMDB film request, and answers Wikidata with whatever "wikidata" gives. */
  const answerWith = (wikidata: (url: URL) => Response) =>
    vi.fn(async (address: string) => {
      const url = new URL(address);
      return url.hostname === "www.wikidata.org" ? wikidata(url) : tmdbAnswer(url);
    });

  const firstDemo = demoFilms[0];
  const firstWikidataId = `Q${starterTmdbIds[firstDemo.id]}`;

  /** Wikidata saying the first film is black and white, and nothing about the others. */
  const blackAndWhiteFirstFilm = () =>
    Response.json({
      entities: {
        [firstWikidataId]: {
          claims: { P462: [{ rank: "normal", mainsnak: { datavalue: { value: { id: "Q838368" } } } }] },
        },
      },
    });

  it("returns every demo film as its real film, in the same order", async () => {
    vi.stubGlobal("fetch", answerWith(blackAndWhiteFirstFilm));

    const { films } = await loadStarterFilms("test-token", async () => "#123456");

    expect(films.map((film) => film.id)).toEqual(demoFilms.map((film) => film.id));
    expect(films[0].title).toBe(`Film ${starterTmdbIds[firstDemo.id]}`);
    expect(films[0].poster).toBe(`https://image.tmdb.org/t/p/w500/${starterTmdbIds[firstDemo.id]}.jpg`);
    expect(films.every((film) => film.accent === "#123456")).toBe(true);
  });

  it("asks Wikidata about every film in one request, and adds what it says", async () => {
    const fetchMock = answerWith(blackAndWhiteFirstFilm);
    vi.stubGlobal("fetch", fetchMock);

    const { films, complete } = await loadStarterFilms("test-token", async () => null);

    const wikidataCalls = fetchMock.mock.calls.filter(([address]) => address.includes("wikidata.org"));
    expect(wikidataCalls).toHaveLength(1);
    expect(new URL(wikidataCalls[0][0]).searchParams.get("ids")?.split("|")).toHaveLength(demoFilms.length);

    expect(complete).toBe(true);
    expect(films[0].details?.colour).toBe("Black and white");
    expect(films[0].details?.aspectRatio).toBeUndefined();
    expect(films[1].details?.colour).toBeUndefined();
  });

  it("still returns the real films, marked as not complete, when Wikidata fails", async () => {
    vi.stubGlobal("fetch", answerWith(() => new Response("Too many requests", { status: 429 })));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const { films, complete } = await loadStarterFilms("test-token", async () => null);

    expect(complete).toBe(false);
    expect(films[0].title).toBe(`Film ${starterTmdbIds[firstDemo.id]}`);
    expect(films[0].details?.colour).toBeUndefined();
  });

  it("throws when any film fails, so nobody sees a mix of real and made-up films", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    await expect(loadStarterFilms("test-token", async () => null)).rejects.toThrow("TMDB answered 500");
  });
});
