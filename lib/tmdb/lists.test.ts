import { describe, expect, it } from "vitest";
import {
  RUNTIME_LONG_OVER_MINUTES,
  RUNTIME_SHORT_UNDER_MINUTES,
  TMDB_LISTED_MIN_VOTES,
  TMDB_PAGE_SIZE,
  TMDB_RATED_MIN_VOTES,
} from "@/lib/config";
import {
  browsePath,
  mostSeenPath,
  personSearchPath,
  titleSearchPath,
  toCountryChoices,
  toDirectedFilms,
  toFilmPage,
  toFoundPeople,
  toGenres,
  toLanguageChoices,
} from "./lists";

// Made-up films, in the shape TMDB lists them.
const halogen = { id: 2, title: "Halogen", release_date: "2022-03-04", poster_path: "/h.jpg", vote_count: 410, adult: false };
const paramsOf = (path: string) => new URL(path, "https://example.com").searchParams;

describe("toFilmPage", () => {
  it("picks out the id, title, year, poster and votes", () => {
    expect(toFilmPage({ results: [halogen] }).films).toEqual([{ tmdbId: 2, title: "Halogen", year: 2022, posterPath: "/h.jpg", votes: 410 }]);
  });

  it("leaves out adult films", () => {
    expect(toFilmPage({ results: [{ ...halogen, adult: true }, { ...halogen, id: 3 }] }).films.map((film) => film.tmdbId)).toEqual([3]);
  });

  it("leaves out a film that could not be opened: no release date, or no title", () => {
    const results = [{ ...halogen, release_date: "" }, { ...halogen, id: 4, title: "" }, { id: 5 }, "nonsense", { ...halogen, id: 6 }];
    expect(toFilmPage({ results }).films.map((film) => film.tmdbId)).toEqual([6]);
  });

  it("gives a film with no poster a null poster", () => {
    expect(toFilmPage({ results: [{ ...halogen, poster_path: null }] }).films[0].posterPath).toBeNull();
  });

  it("says a page is full by what TMDB sent, not by what was kept", () => {
    const full = Array.from({ length: TMDB_PAGE_SIZE }, (_, n) => ({ ...halogen, id: n + 1, adult: n > 0 }));
    expect(toFilmPage({ results: full })).toMatchObject({ full: true, films: [{ tmdbId: 1 }] });
    expect(toFilmPage({ results: full.slice(1) }).full).toBe(false);
  });

  it("throws on an answer that is not a list", () => {
    expect(() => toFilmPage({ status_message: "Invalid API key" })).toThrow();
  });
});

describe("the search addresses", () => {
  it("ask for a title, a page, and no adult films", () => {
    const params = paramsOf(titleSearchPath("yi yi", 3));
    expect(titleSearchPath("yi yi", 3)).toMatch(/^\/search\/movie\?/);
    expect(Object.fromEntries(params)).toEqual({ query: "yi yi", include_adult: "false", page: "3" });
  });

  it("ask for a person with no adult results", () => {
    expect(Object.fromEntries(paramsOf(personSearchPath("varda")))).toEqual({ query: "varda", include_adult: "false" });
  });
});

describe("toFoundPeople", () => {
  it("picks out the people in TMDB's order, and who is known for directing", () => {
    const results = [
      { id: 7, name: "Ines Varga", known_for_department: "Directing" },
      { id: 8, name: "Ines Varga", known_for_department: "Acting" },
      { id: 9, name: "Adult Person", adult: true },
      { id: 10 },
    ];
    expect(toFoundPeople({ results })).toEqual([
      { tmdbId: 7, name: "Ines Varga", director: true },
      { tmdbId: 8, name: "Ines Varga", director: false },
    ]);
  });
});

describe("toDirectedFilms", () => {
  it("keeps the films a person directed, best known first, each once", () => {
    const crew = [
      { ...halogen, id: 1, vote_count: 5, job: "Director" },
      { ...halogen, id: 2, vote_count: 900, job: "Director" },
      { ...halogen, id: 2, vote_count: 900, job: "Director" },
      { ...halogen, id: 3, vote_count: 9000, job: "Writer" },
      { ...halogen, id: 4, vote_count: 9000, job: "Director", adult: true },
      { ...halogen, id: 5, vote_count: 9000, job: "Director", release_date: "" },
    ];
    expect(toDirectedFilms({ cast: [], crew }).map((film) => film.tmdbId)).toEqual([2, 1]);
  });
});

describe("mostSeenPath", () => {
  it("asks for the most seen films there are, a page at a time, with adult films out", () => {
    expect(mostSeenPath(TMDB_RATED_MIN_VOTES, 2)).toMatch(/^\/discover\/movie\?/);
    expect(Object.fromEntries(paramsOf(mostSeenPath(TMDB_RATED_MIN_VOTES, 2)))).toEqual({
      include_adult: "false",
      include_video: "false",
      sort_by: "vote_count.desc",
      "vote_count.gte": String(TMDB_RATED_MIN_VOTES),
      page: "2",
    });
  });

  it("keeps to a span of years, from the first day of one to the last day of the other", () => {
    const params = paramsOf(mostSeenPath(TMDB_RATED_MIN_VOTES, 1, { from: 1990, to: 1999 }));
    expect(params.get("primary_release_date.gte")).toBe("1990-01-01");
    expect(params.get("primary_release_date.lte")).toBe("1999-12-31");
    expect(params.get("include_adult")).toBe("false");
  });
});

describe("browsePath", () => {
  const today = "2026-12-23";

  it("always leaves adult films out", () => {
    for (const order of ["popular", "seen", "rated", "newest", "title"] as const) {
      expect(paramsOf(browsePath({}, order, today, 1)).get("include_adult")).toBe("false");
    }
  });

  it("orders by popularity, by how widely seen, by rating, by date and by title", () => {
    expect(paramsOf(browsePath({}, "popular", today, 1)).get("sort_by")).toBe("popularity.desc");
    expect(paramsOf(browsePath({}, "seen", today, 1)).get("sort_by")).toBe("vote_count.desc");

    const rated = paramsOf(browsePath({}, "rated", today, 1));
    expect(rated.get("sort_by")).toBe("vote_average.desc");
    expect(rated.get("vote_count.gte")).toBe(String(TMDB_RATED_MIN_VOTES));

    const newest = paramsOf(browsePath({}, "newest", today, 1));
    expect(newest.get("sort_by")).toBe("primary_release_date.desc");
    expect(newest.get("primary_release_date.lte")).toBe(today);
    expect(newest.get("vote_count.gte")).toBe(String(TMDB_LISTED_MIN_VOTES));

    expect(paramsOf(browsePath({}, "title", today, 1)).get("sort_by")).toBe("title.asc");
  });

  it("narrows by genre, country and language", () => {
    const params = paramsOf(browsePath({ genreId: 37, country: "TW", language: "fa" }, "popular", today, 2));
    expect(params.get("with_genres")).toBe("37");
    expect(params.get("with_origin_country")).toBe("TW");
    expect(params.get("with_original_language")).toBe("fa");
    expect(params.get("page")).toBe("2");
  });

  it("narrows by the same three runtime ranges as the demo films", () => {
    const range = (runtime: "short" | "feature" | "long") => {
      const params = paramsOf(browsePath({ runtime }, "popular", today, 1));
      return [params.get("with_runtime.gte"), params.get("with_runtime.lte")];
    };
    expect(range("short")).toEqual(["1", String(RUNTIME_SHORT_UNDER_MINUTES - 1)]);
    expect(range("feature")).toEqual([String(RUNTIME_SHORT_UNDER_MINUTES), String(RUNTIME_LONG_OVER_MINUTES)]);
    expect(range("long")).toEqual([String(RUNTIME_LONG_OVER_MINUTES + 1), null]);
  });

  it("adds no filter that was not asked for", () => {
    const params = paramsOf(browsePath({}, "popular", today, 1));
    for (const name of ["with_genres", "with_origin_country", "with_original_language", "with_runtime.gte", "with_runtime.lte"]) {
      expect(params.has(name)).toBe(false);
    }
  });
});

describe("the filter choices", () => {
  it("reads the genres", () => {
    expect(toGenres({ genres: [{ id: 18, name: "Drama" }] })).toEqual([{ id: 18, name: "Drama" }]);
    expect(() => toGenres([])).toThrow();
  });

  it("reads the countries by their English names, in alphabetical order", () => {
    const answer = [
      { iso_3166_1: "TW", english_name: "Taiwan" },
      { iso_3166_1: "FR", english_name: "France" },
      { iso_3166_1: "nonsense", english_name: "Nowhere" },
    ];
    expect(toCountryChoices(answer)).toEqual([
      { value: "FR", label: "France" },
      { value: "TW", label: "Taiwan" },
    ]);
  });

  it("reads the languages by their English names, in alphabetical order", () => {
    const answer = [
      { iso_639_1: "fa", english_name: "Persian" },
      { iso_639_1: "fr", english_name: "French" },
      { iso_639_1: "zz" },
    ];
    expect(toLanguageChoices(answer)).toEqual([
      { value: "fr", label: "French" },
      { value: "fa", label: "Persian" },
    ]);
  });
});

describe("bestRatedPath", () => {
  it("asks for the best rated films of the years, with a floor of votes and of minutes, in one language when given", async () => {
    const { bestRatedPath } = await import("./lists");
    const all = new URL(`https://tmdb.example${bestRatedPath(300, 60, { from: 2000, to: 2003 })}`);
    expect(all.pathname).toBe("/discover/movie");
    expect(Object.fromEntries(all.searchParams)).toEqual({
      include_adult: "false",
      include_video: "false",
      sort_by: "vote_average.desc",
      "vote_count.gte": "300",
      "with_runtime.gte": "60",
      "primary_release_date.gte": "2000-01-01",
      "primary_release_date.lte": "2003-12-31",
    });
    expect(new URL(`https://tmdb.example${bestRatedPath(300, 60, { from: 2000, to: 2003 }, "ko")}`).searchParams.get("with_original_language")).toBe("ko");
  });
});

describe("animated films in a list", () => {
  it("marks a film TMDB files under Animation, and leaves every other as it was", async () => {
    const { toDatedFilmPage, ANIMATION_GENRE, bestRatedPath } = await import("./lists");
    const film = (id: number, more: Record<string, unknown>) => ({ id, title: `Film ${id}`, release_date: "2001-07-20", poster_path: null, vote_count: 10, vote_average: 8, ...more });
    const { films } = toDatedFilmPage({ results: [film(1, { genre_ids: [ANIMATION_GENRE.id, 14] }), film(2, { genre_ids: [18] }), film(3, {}), film(4, { genre_ids: "not a list" })] });
    expect(films.map((one) => one.animated)).toEqual([true, undefined, undefined, undefined]);
    expect(films[1]).not.toHaveProperty("animated");
    // A film of a concert is filed under Music and Documentary at once. One of the two is not enough.
    const concerts = toDatedFilmPage({ results: [film(5, { genre_ids: [10402, 99] }), film(6, { genre_ids: [99] }), film(7, { genre_ids: [10402, 18] }), film(8, {})] }).films;
    expect(concerts.map((one) => one.concert)).toEqual([true, undefined, undefined, undefined]);
    // A later page of the best rated films is asked for by its number, and the first page as it always was.
    expect(new URL(`https://tmdb.example${bestRatedPath(300, 60, { from: 2000, to: 2003 }, undefined, 2)}`).searchParams.get("page")).toBe("2");
    expect(new URL(`https://tmdb.example${bestRatedPath(300, 60, { from: 2000, to: 2003 })}`).searchParams.has("page")).toBe(false);
  });
});

describe("bestOfCountryPath", () => {
  it("asks for one page of the best rated films from a country, with a floor of votes and of minutes", async () => {
    const { bestOfCountryPath } = await import("./lists");
    const second = new URL(`https://tmdb.example${bestOfCountryPath("KR", 300, 60, 2)}`);
    expect(second.pathname).toBe("/discover/movie");
    expect(Object.fromEntries(second.searchParams)).toEqual({
      include_adult: "false",
      include_video: "false",
      sort_by: "vote_average.desc",
      "vote_count.gte": "300",
      "with_runtime.gte": "60",
      with_origin_country: "KR",
      page: "2",
    });
  });
});
