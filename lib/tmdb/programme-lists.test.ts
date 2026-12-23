import { describe, expect, it } from "vitest";
import { nowPlayingPath, placePath, rankedRow, toDatedFilmPage, toDirectedReleased, yearPath } from "./lists";

// The parts of lib/tmdb/lists.ts that the Films page's programme reads with. Made-up films, in the shape TMDB lists them.
const film = (id: number, more: Record<string, unknown> = {}) => ({
  id,
  title: `Film ${id}`,
  release_date: "1976-02-08",
  poster_path: `/${id}.jpg`,
  vote_count: 100,
  vote_average: 7.5,
  adult: false,
  ...more,
});
const paramsOf = (path: string) => new URL(path, "https://example.com").searchParams;

describe("toDatedFilmPage", () => {
  it("picks out each film's release day and average, and how many pages there are", () => {
    expect(toDatedFilmPage({ results: [film(1)], total_pages: 16 })).toEqual({
      films: [{ tmdbId: 1, title: "Film 1", year: 1976, posterPath: "/1.jpg", votes: 100, released: "1976-02-08", average: 7.5 }],
      pages: 16,
    });
  });

  it("leaves out adult films and films with no release day, and counts one page when TMDB names none", () => {
    const page = toDatedFilmPage({ results: [film(1, { adult: true }), film(2, { release_date: "" }), film(3, { vote_average: undefined })] });
    expect(page.films.map((one) => [one.tmdbId, one.average])).toEqual([[3, 0]]);
    expect(page.pages).toBe(1);
  });

  it("throws when the answer is not a list", () => {
    expect(() => toDatedFilmPage({ status_message: "Invalid API key" })).toThrow();
  });
});

describe("rankedRow", () => {
  const films = (entries: Record<string, unknown>[]) => toDatedFilmPage({ results: entries }).films;

  it("puts the best rated first, and the more seen first among equals", () => {
    const row = rankedRow(films([film(1, { vote_average: 6 }), film(2, { vote_average: 8, vote_count: 50 }), film(3, { vote_average: 8, vote_count: 900 })]), 7);
    expect(row.map((one) => one.tmdbId)).toEqual([3, 2, 1]);
  });

  it("leaves out films with no poster and stops at the size asked for", () => {
    const row = rankedRow(films([film(1, { poster_path: null, vote_average: 9 }), film(2), film(3), film(4)]), 2);
    expect(row.map((one) => one.tmdbId)).toEqual([2, 3]);
  });
});

describe("the addresses", () => {
  it("asks for what is in cinemas in one country", () => {
    const path = nowPlayingPath("US", 2);
    expect(path.startsWith("/movie/now_playing?")).toBe(true);
    expect(Object.fromEntries(paramsOf(path))).toEqual({ region: "US", page: "2" });
  });

  it("asks for the most seen films of a year, among those with enough votes", () => {
    const path = yearPath(1976, 50);
    expect(path.startsWith("/discover/movie?")).toBe(true);
    expect(Object.fromEntries(paramsOf(path))).toEqual({
      include_adult: "false",
      include_video: "false",
      sort_by: "vote_count.desc",
      "vote_count.gte": "50",
      primary_release_year: "1976",
    });
  });

  it("asks for the most seen films of a country between two years, the whole of both", () => {
    const params = paramsOf(placePath("IR", 1987, 1999, 20));
    expect(params.get("with_origin_country")).toBe("IR");
    expect(params.get("primary_release_date.gte")).toBe("1987-01-01");
    expect(params.get("primary_release_date.lte")).toBe("1999-12-31");
    expect(params.get("sort_by")).toBe("vote_count.desc");
    expect(params.get("vote_count.gte")).toBe("20");
    expect(params.get("include_adult")).toBe("false");
  });
});

describe("toDirectedReleased", () => {
  it("gives the films a person directed that are out, best known first, each once", () => {
    const credits = {
      crew: [
        { ...film(1, { vote_count: 10 }), job: "Director" },
        { ...film(2, { vote_count: 500 }), job: "Director" },
        { ...film(2, { vote_count: 500 }), job: "Director" },
        { ...film(3, { vote_count: 900 }), job: "Writer" },
        { ...film(4, { release_date: "2027-03-01" }), job: "Director" },
        { ...film(5, { release_date: "2026-12-23", vote_count: 1 }), job: "Director" },
        { ...film(6, { release_date: "" }), job: "Director" },
      ],
    };
    expect(toDirectedReleased(credits, "2026-12-23").map((one) => one.tmdbId)).toEqual([2, 1, 5]);
  });
});
