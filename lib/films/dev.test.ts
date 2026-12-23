import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { getDevFilms, withoutMadeUpScore } from "./dev";

// The demo films as a visitor may see them: nobody has rated them here.
const shown = demoFilms.map(withoutMadeUpScore);

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));
// The real one needs sharp and the network.
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getDevFilms", () => {
  it("serves the demo films, and never calls TMDB, when there is no token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    expect(await getDevFilms()).toEqual(shown);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves the demo films when TMDB fails", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await getDevFilms()).toEqual(shown);
  });

  it("serves the demo films when TMDB cannot be reached", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await getDevFilms()).toEqual(shown);
  });

  it("serves real films, with the demo ids, when TMDB answers", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          id: 1,
          title: "Real Film",
          release_date: "1999-05-05",
          runtime: 120,
          overview: "Overview.",
          genres: [{ name: "Drama" }],
          poster_path: "/poster.jpg",
          backdrop_path: "/backdrop.jpg",
          credits: { crew: [{ id: 7, job: "Director", name: "A Real Director" }] },
        }),
      ),
    );

    const films = await getDevFilms();

    expect(films.map((film) => film.id)).toEqual(demoFilms.map((film) => film.id));
    expect(films[0]).toMatchObject({ title: "Real Film", poster: "https://image.tmdb.org/t/p/w500/poster.jpg" });
  });

  it("never serves the demo's made-up score or number of ratings, for a made-up film or a real one", async () => {
    expect(demoFilms.some((film) => film.ratingCount > 0 && film.everyoneScore > 0)).toBe(true);

    vi.stubEnv("TMDB_READ_TOKEN", "");
    for (const film of await getDevFilms()) expect(film).toMatchObject({ everyoneScore: 0, ratingCount: 0 });

    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubGlobal("fetch", 
      vi.fn(async () =>
        Response.json({
          id: 1,
          title: "Real Film",
          release_date: "1999-05-05",
          runtime: 120,
          overview: "Overview.",
          genres: [{ name: "Drama" }],
          poster_path: null,
          backdrop_path: null,
          credits: { crew: [] },
          vote_average: 8.6,
          vote_count: 900,
        }),
      ),
    );
    const real = await getDevFilms();
    for (const film of real) expect(film).toMatchObject({ everyoneScore: 0, ratingCount: 0 });
    // What the real film does carry is TMDB's own average, which the pages name as TMDB's.
    expect(real[0].tmdbRating).toEqual({ average: 8.6, votes: 900 });
  });
});
