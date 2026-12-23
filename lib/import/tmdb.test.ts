import { afterEach, describe, expect, it, vi } from "vitest";
import { searchPath, searchTmdb, toCandidates } from "./tmdb";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Made-up films, in the shape TMDB answers a search with.
const answer = {
  page: 1,
  results: [
    { id: 2, title: "Halogen", original_title: "Halogène", release_date: "2022-03-04", poster_path: "/h.jpg", popularity: 4 },
    { id: 3, title: "Nine Pears", release_date: "", poster_path: null },
  ],
};

describe("toCandidates", () => {
  it("picks out the id, titles, year and poster", () => {
    expect(toCandidates(answer)).toEqual([
      { tmdbId: 2, title: "Halogen", originalTitle: "Halogène", year: 2022, poster: "https://image.tmdb.org/t/p/w500/h.jpg" },
      { tmdbId: 3, title: "Nine Pears", originalTitle: "", year: null },
    ]);
  });

  it("picks out the public rating and its votes when TMDB sends both", () => {
    const voted = { results: [{ id: 2, title: "Halogen", release_date: "2022-03-04", vote_average: 7.2, vote_count: 410 }] };
    expect(toCandidates(voted)[0]).toMatchObject({ voteAverage: 7.2, voteCount: 410 });
    const half = { results: [{ id: 2, title: "Halogen", release_date: "2022-03-04", vote_average: 7.2 }] };
    expect(toCandidates(half)[0]).not.toHaveProperty("voteAverage");
  });

  it("throws on an answer that is not a search answer", () => {
    expect(() => toCandidates({ status_message: "Invalid API key" })).toThrow();
  });
});

describe("searchPath", () => {
  it("escapes the title, so nothing in it can change the request", () => {
    expect(searchPath("Salt & Vinegar?year=1", null)).toBe("/search/movie?query=Salt+%26+Vinegar%3Fyear%3D1&include_adult=false");
  });

  it("adds the year when there is one", () => {
    expect(searchPath("Halogen", 2022)).toBe("/search/movie?query=Halogen&include_adult=false&year=2022");
  });
});

describe("searchTmdb", () => {
  it("asks TMDB with the token and gives back the films", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(answer));
    vi.stubGlobal("fetch", fetchMock);

    expect(await searchTmdb("Halogen", 2022)).toHaveLength(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.themoviedb.org/3/search/movie?query=Halogen&include_adult=false&year=2022");
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  it("gives null, and does not throw, when TMDB fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await searchTmdb("Halogen", 2022)).toBeNull();
  });
});
