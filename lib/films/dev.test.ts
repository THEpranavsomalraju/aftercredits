import { afterEach, describe, expect, it, vi } from "vitest";
import { demoFilms } from "@/lib/demo/films";
import { getDevFilms } from "./dev";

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

    expect(await getDevFilms()).toBe(demoFilms);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves the demo films when TMDB fails", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await getDevFilms()).toBe(demoFilms);
  });

  it("serves the demo films when TMDB cannot be reached", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(await getDevFilms()).toBe(demoFilms);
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
});
