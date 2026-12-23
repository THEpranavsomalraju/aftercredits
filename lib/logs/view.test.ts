import { describe, expect, it } from "vitest";
import type { Film } from "@/lib/films/types";
import type { LogFilm, MyLog } from "./mine";
import { creditLine, loggedFilmIds, shownFilm, toCatalogue, toCatalogueFilm, type CatalogueFilm } from "./view";

// Every film and person here is made up.
const orbit: Film = {
  id: "a-quiet-orbit",
  tmdbId: 1,
  title: "A Quiet Orbit",
  director: "Lena Okafor",
  directors: [
    { id: 11, name: "Lena Okafor" },
    { id: 12, name: "Tomas Reed" },
  ],
  year: 2019,
  runtime: 104,
  genre: "Drama",
  synopsis: "A lighthouse keeper counts ships.",
  poster: "https://image.tmdb.org/t/p/w500/orbit.jpg",
  backdrop: "https://image.tmdb.org/t/p/w1280/orbit-wide.jpg",
  accent: "#f78fb3",
  everyoneScore: 3.9,
  ratingCount: 120,
};
/** A film of the demo: no TMDB id, no poster, one director as text. */
const boats: Film = { id: "paper-boats", title: "Paper Boats", director: "Ada Verne", year: 2018, runtime: 91, genre: "Comedy", synopsis: "", accent: "#63cdda", everyoneScore: 3.1, ratingCount: 8 };

const films: CatalogueFilm[] = [toCatalogueFilm(orbit), toCatalogueFilm(boats)];

describe("toCatalogueFilm", () => {
  it("keeps the part of a film these screens use, and the directors' names one by one", () => {
    expect(toCatalogueFilm(orbit)).toEqual({
      id: "a-quiet-orbit",
      tmdbId: 1,
      title: "A Quiet Orbit",
      director: "Lena Okafor",
      directorNames: ["Lena Okafor", "Tomas Reed"],
      year: 2019,
      runtime: 104,
      genre: "Drama",
      poster: "https://image.tmdb.org/t/p/w500/orbit.jpg",
      accent: "#f78fb3",
    });
  });

  it("leaves out what a film does not have", () => {
    expect(toCatalogueFilm(boats)).toEqual({ id: "paper-boats", title: "Paper Boats", director: "Ada Verne", year: 2018, runtime: 91, genre: "Comedy", accent: "#63cdda" });
    expect(toCatalogueFilm({ ...boats, directors: [] })).not.toHaveProperty("directorNames");
  });
});

describe("toCatalogue", () => {
  const catalogue = toCatalogue(films, false);

  it("finds a film by our id, or by TMDB's when the log knows it that way", () => {
    expect(catalogue.find({ filmId: "a-quiet-orbit" })).toBe(films[0]);
    expect(catalogue.find({ filmId: "tmdb-1", tmdbId: 1 })).toBe(films[0]);
    expect(catalogue.find({ filmId: "paper-boats" })).toBe(films[1]);
  });

  it("finds nothing for a film we have no page for", () => {
    expect(catalogue.find({ filmId: "tmdb-9", tmdbId: 9 })).toBeUndefined();
    expect(catalogue.find({ filmId: "tmdb-1" })).toBeUndefined();
    expect(toCatalogue([], true).find({ filmId: "a-quiet-orbit", tmdbId: 1 })).toBeUndefined();
  });

  it("carries whether a film outside it still has a page", () => {
    expect(toCatalogue([], true).everyFilmHasPage).toBe(true);
    expect(catalogue.everyFilmHasPage).toBe(false);
  });
});

describe("shownFilm", () => {
  const brought: LogFilm = { filmId: "tmdb-1", tmdbId: 1, title: "Quiet Orbit, A", year: 2020 };

  it("draws the catalogue's own details when the film is in it, whatever the log carries", () => {
    expect(shownFilm(brought, toCatalogue(films, false))).toEqual({
      title: "A Quiet Orbit",
      year: 2019,
      director: "Lena Okafor",
      poster: "https://image.tmdb.org/t/p/w500/orbit.jpg",
      accent: "#f78fb3",
      href: "/films/a-quiet-orbit",
    });
  });

  it("leaves out a director or poster the catalogue does not have", () => {
    const bare = toCatalogue([{ ...films[1], director: "" }], false);
    expect(shownFilm({ filmId: "paper-boats", title: "Paper Boats" }, bare)).toEqual({ title: "Paper Boats", year: 2018, accent: "#63cdda", href: "/films/paper-boats" });
  });

  it("draws the log's own details for a film that is not in the catalogue", () => {
    const full: LogFilm = { ...brought, director: "L. Okafor", poster: "https://image.tmdb.org/t/p/w500/other.jpg", accent: "#112233" };
    expect(shownFilm(full, toCatalogue([], false))).toEqual({
      title: "Quiet Orbit, A",
      year: 2020,
      director: "L. Okafor",
      poster: "https://image.tmdb.org/t/p/w500/other.jpg",
      accent: "#112233",
    });
    expect(shownFilm({ filmId: "tmdb-9", tmdbId: 9, title: "Known By Title Alone" }, toCatalogue([], false))).toEqual({ title: "Known By Title Alone" });
  });

  it("links a film outside the catalogue only when every film has a page, and only by its TMDB id", () => {
    expect(shownFilm(brought, toCatalogue([], true)).href).toBe("/films/tmdb-1");
    expect(shownFilm(brought, toCatalogue([], false)).href).toBeUndefined();
    expect(shownFilm({ filmId: "gone", title: "Gone" }, toCatalogue([], true)).href).toBeUndefined();
  });
});

describe("creditLine", () => {
  it("joins the director and the year, or shows whichever is known", () => {
    expect(creditLine({ director: "Lena Okafor", year: 2019 })).toBe("Lena Okafor, 2019");
    expect(creditLine({ year: 2019 })).toBe("2019");
    expect(creditLine({ director: "Lena Okafor" })).toBe("Lena Okafor");
    expect(creditLine({ director: "", year: 2019 })).toBe("2019");
    expect(creditLine({})).toBe("");
  });
});

describe("loggedFilmIds", () => {
  const log = (id: string, film: LogFilm): MyLog => ({ id, film, text: "", loggedAt: "2026-12-22T10:00:00.000Z" });

  it("has every id a logged film can go by", () => {
    const logs = [log("a", { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit" }), log("b", { filmId: "paper-boats", title: "Paper Boats" }), log("c", { filmId: "halogen", tmdbId: 2, title: "Halogen" })];
    expect([...loggedFilmIds(logs, toCatalogue(films, false))].sort()).toEqual(["a-quiet-orbit", "halogen", "paper-boats", "tmdb-1", "tmdb-2"]);
  });

  it("has only the log's own ids when the catalogue does not know the film", () => {
    expect([...loggedFilmIds([log("a", { filmId: "tmdb-1", tmdbId: 1, title: "A Quiet Orbit" })], toCatalogue([], true))]).toEqual(["tmdb-1"]);
  });

  it("is empty for no logs", () => {
    expect(loggedFilmIds([], toCatalogue(films, false)).size).toBe(0);
  });
});
