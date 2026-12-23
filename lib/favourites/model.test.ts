import { describe, expect, it } from "vitest";
import { FAVOURITES_MAX } from "@/lib/config";
import type { FilmToSave } from "@/lib/saved/model";
import { addFavourite, hasEveryFavourite, isFavourite, moveFavourite, parseFavourites, removeFavourite } from "./model";

// Made-up films.
function film(filmId: string, more: Partial<FilmToSave> = {}): FilmToSave {
  return { filmId, title: `Film ${filmId}`, inCatalogue: true, ...more };
}

const three = [film("a"), film("b"), film("c")];
const everyPlace = Array.from({ length: FAVOURITES_MAX }, (_, at) => film(`film-${at}`));
const ids = (films: FilmToSave[]) => films.map((one) => one.filmId);

describe("addFavourite", () => {
  it("puts a new film at the end", () => {
    expect(ids(addFavourite(three, film("d")))).toEqual(["a", "b", "c", "d"]);
  });

  it("changes nothing when the film is already there", () => {
    expect(addFavourite(three, film("b"))).toBe(three);
  });

  it("knows a film by its TMDB id too", () => {
    const films = [film("orbit", { tmdbId: 101 })];
    expect(addFavourite(films, film("tmdb-101", { tmdbId: 101 }))).toBe(films);
  });

  it("takes films up to the limit and no more", () => {
    expect(hasEveryFavourite(everyPlace.slice(1))).toBe(false);
    expect(hasEveryFavourite(everyPlace)).toBe(true);
    expect(addFavourite(everyPlace, film("one-more"))).toBe(everyPlace);
  });
});

describe("removeFavourite", () => {
  it("takes one film out and keeps the order of the rest", () => {
    expect(ids(removeFavourite(three, film("b")))).toEqual(["a", "c"]);
    expect(isFavourite(removeFavourite(three, film("b")), film("b"))).toBe(false);
  });

  it("changes nothing when the film is not there", () => {
    expect(removeFavourite(three, film("z"))).toBe(three);
  });
});

describe("moveFavourite", () => {
  it("moves a film and shifts the ones between", () => {
    expect(ids(moveFavourite(three, film("a"), 2))).toEqual(["b", "c", "a"]);
    expect(ids(moveFavourite(three, film("c"), 0))).toEqual(["c", "a", "b"]);
  });

  it("takes a position past either end as that end", () => {
    expect(ids(moveFavourite(three, film("b"), -5))).toEqual(["b", "a", "c"]);
    expect(ids(moveFavourite(three, film("b"), 99))).toEqual(["a", "c", "b"]);
  });

  it("changes nothing when the film is not there or is already in place", () => {
    expect(moveFavourite(three, film("z"), 0)).toBe(three);
    expect(moveFavourite(three, film("b"), 1)).toBe(three);
    expect(ids(three)).toEqual(["a", "b", "c"]);
  });
});

describe("parseFavourites", () => {
  it("reads back what was kept, in the same order", () => {
    expect(parseFavourites(JSON.stringify(three))).toEqual(three);
  });

  it("gives no films for nothing, damaged text, or something that is not a list", () => {
    for (const text of [null, "", "{not json", '"words"', '{"filmId":"a"}']) expect(parseFavourites(text)).toEqual([]);
  });

  it("drops only the entries that are not films", () => {
    const kept = [film("a"), { filmId: "b" }, 7, null, film("c", { poster: "https://example.com/x.jpg" }), film("d")];
    expect(ids(parseFavourites(JSON.stringify(kept)))).toEqual(["a", "d"]);
  });

  it("drops a repeat, and anything past the limit", () => {
    expect(ids(parseFavourites(JSON.stringify([film("a"), film("a"), film("b")])))).toEqual(["a", "b"]);
    expect(parseFavourites(JSON.stringify([...everyPlace, film("one-more")]))).toEqual(everyPlace);
  });
});
