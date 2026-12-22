import { describe, expect, it } from "vitest";
import { FILMS_PAGE_SIZE } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { filmQuerySchema, filmsAddress, genresOf, queryFilms } from "./query";
import type { Film } from "./types";

const defaults = filmQuerySchema.parse({});
const titles = (films: Film[]) => films.map((film) => film.title);

describe("filmQuerySchema", () => {
  it("falls back to defaults when nothing is given", () => {
    expect(defaults).toEqual({ q: "", sort: "everyone", genre: "", page: 1 });
  });

  it("falls back to defaults for bad values instead of failing", () => {
    const query = filmQuerySchema.parse({ sort: "sideways", page: "-3", q: ["a", "b"] });
    expect(query).toEqual({ q: "", sort: "everyone", genre: "", page: 1 });
  });

  it("reads the page number from text", () => {
    expect(filmQuerySchema.parse({ page: "3" }).page).toBe(3);
  });
});

describe("queryFilms", () => {
  it("returns every film, highest rated first, by default", () => {
    const { films, total } = queryFilms(demoFilms, defaults);
    expect(total).toBe(12);
    expect(films[0].title).toBe("Red Kite Summer");
  });

  it("searches titles without caring about capitals", () => {
    expect(titles(queryFilms(demoFilms, { ...defaults, q: "MOTEL" }).films)).toEqual(["Low Tide Motel"]);
  });

  it("searches directors", () => {
    expect(titles(queryFilms(demoFilms, { ...defaults, q: "tanemura" }).films)).toEqual(["Red Kite Summer"]);
  });

  it("filters by genre", () => {
    const { films } = queryFilms(demoFilms, { ...defaults, genre: "Horror" });
    expect(titles(films).sort()).toEqual(["Eleven Stairs", "Hollow Creek"]);
  });

  it("sorts newest first", () => {
    expect(queryFilms(demoFilms, { ...defaults, sort: "newest" }).films[0].title).toBe("Low Tide Motel");
  });

  it("sorts by title", () => {
    expect(queryFilms(demoFilms, { ...defaults, sort: "title" }).films[0].title).toBe("A Quiet Orbit");
  });

  it("returns nothing when no film matches", () => {
    expect(queryFilms(demoFilms, { ...defaults, q: "zzz" })).toEqual({ films: [], total: 0 });
  });

  it("shows one page at first and more with each page", () => {
    const many: Film[] = Array.from({ length: FILMS_PAGE_SIZE * 2 + 5 }, (_, i) => ({
      ...demoFilms[0],
      id: `film-${i}`,
    }));
    expect(queryFilms(many, defaults).films).toHaveLength(FILMS_PAGE_SIZE);
    expect(queryFilms(many, { ...defaults, page: 2 }).films).toHaveLength(FILMS_PAGE_SIZE * 2);
    expect(queryFilms(many, { ...defaults, page: 3 }).films).toHaveLength(many.length);
    expect(queryFilms(many, defaults).total).toBe(many.length);
  });
});

describe("genresOf", () => {
  it("lists each genre once, in alphabetical order", () => {
    expect(genresOf(demoFilms)).toEqual(["Comedy", "Coming of age", "Drama", "Horror", "Romance", "Sci-fi", "Thriller"]);
  });
});

describe("filmsAddress", () => {
  it("is the plain page when everything is the default", () => {
    expect(filmsAddress(defaults)).toBe("/films");
  });

  it("keeps only what differs from the defaults", () => {
    expect(filmsAddress({ ...defaults, q: "low tide", sort: "newest" })).toBe("/films?q=low+tide&sort=newest");
    expect(filmsAddress({ ...defaults, genre: "Drama", page: 2 })).toBe("/films?genre=Drama&page=2");
  });

  it("reads back to the same query", () => {
    const query = { q: "a & b", sort: "title", genre: "Sci-fi", page: 3 } as const;
    const params = new URL(filmsAddress(query), "http://x").searchParams;
    expect(filmQuerySchema.parse(Object.fromEntries(params))).toEqual(query);
  });
});
