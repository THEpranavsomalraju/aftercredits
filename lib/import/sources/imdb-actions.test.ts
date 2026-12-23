import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_MATCH_CHUNK_SIZE } from "@/lib/config";
import { matchImdbFilms } from "./imdb-actions";
import { findPath, toFoundFilm } from "./imdb-tmdb";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const signedIn = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/auth/session", () => ({ whoIsAsking: async () => ({ signedIn: signedIn.value, id: null }) }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

// Made-up films and made-up ids, in the shapes TMDB answers with.
const fetchMock = vi.fn(async (address: string) => {
  const url = new URL(address);
  if (url.pathname.includes("/find/")) {
    const id = url.pathname.split("/").at(-1);
    if (id === "tt9000001") {
      return Response.json({ movie_results: [{ id: 11, title: "Orbit", original_title: "Orbita", release_date: "2019-05-02", poster_path: "/orbit.jpg" }], tv_results: [] });
    }
    if (id === "tt9000500") return new Response("{}", { status: 503 });
    // An id TMDB knows only as a series, or not at all.
    return Response.json({ movie_results: [], tv_results: [{ id: 5, name: "A Series" }] });
  }
  const title = url.searchParams.get("query") ?? "";
  if (title === "Nowhere") return Response.json({ results: [] });
  return Response.json({ results: [{ id: 22, title, release_date: "2001-03-03", poster_path: null }] });
});

beforeEach(() => {
  signedIn.value = true;
  fetchMock.mockClear();
  overLimit.mockClear();
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("findPath and toFoundFilm", () => {
  it("asks TMDB's find by the IMDb id", () => {
    expect(findPath("tt9000001")).toBe("/find/tt9000001?external_source=imdb_id");
  });

  it("reads the film out of the answer, and null when there is none", () => {
    expect(toFoundFilm({ movie_results: [{ id: 11, title: "Orbit", release_date: "2019-05-02" }] })).toEqual({
      tmdbId: 11,
      title: "Orbit",
      originalTitle: "",
      year: 2019,
    });
    expect(toFoundFilm({ movie_results: [], tv_results: [{ id: 1 }] })).toBeNull();
    expect(() => toFoundFilm({ results: [] })).toThrow();
  });
});

describe("matchImdbFilms", () => {
  it("matches by the IMDb id, whatever the title says", async () => {
    const result = await matchImdbFilms([{ imdbId: "tt9000001", title: "A Translated Title", year: 1950 }]);
    expect(result).toEqual({
      ok: true,
      matches: [{ tmdbId: 11, title: "Orbit", year: 2019, poster: "https://image.tmdb.org/t/p/w500/orbit.jpg" }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("falls back to title and year when the id finds no film, and answers null when that finds none either", async () => {
    const result = await matchImdbFilms([
      { imdbId: "tt9000002", title: "Low Tide", year: 2001 },
      { imdbId: "tt9000003", title: "Nowhere", year: 2001 },
    ]);
    expect(result).toEqual({ ok: true, matches: [{ tmdbId: 22, title: "Low Tide", year: 2001 }, null] });
  });

  it("refuses a person who is not signed in, before asking TMDB", async () => {
    signedIn.value = false;
    expect(await matchImdbFilms([{ imdbId: "tt9000001", title: "Orbit", year: 2019 }])).toMatchObject({ ok: false, reason: "signed-out" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses input that is not a small group of films with IMDb ids", async () => {
    const film = { imdbId: "tt9000001", title: "Orbit", year: 2019 };
    const bad: unknown[] = [
      null,
      [],
      [{ ...film, imdbId: "../movie/1" }],
      [{ ...film, imdbId: "nm0000001" }],
      [{ ...film, title: "" }],
      [{ ...film, year: 19 }],
      Array.from({ length: IMPORT_MATCH_CHUNK_SIZE + 1 }, () => film),
    ];
    for (const input of bad) expect(await matchImdbFilms(input)).toMatchObject({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says matching is not available without a token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await matchImdbFilms([{ imdbId: "tt9000001", title: "Orbit", year: 2019 }])).toMatchObject({ ok: false, reason: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for the whole group again when one lookup failed", async () => {
    const result = await matchImdbFilms([
      { imdbId: "tt9000001", title: "Orbit", year: 2019 },
      { imdbId: "tt9000500", title: "Broken", year: 2019 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: "failed" });
  });
});

describe("the rate limit on matching", () => {
  const films = [
    { imdbId: "tt9000001", title: "Orbit", year: 2019 },
    { imdbId: "tt9000002", title: "Low Tide", year: 2001 },
  ];

  it("counts the films of a group toward the same limit as a match by title", async () => {
    await matchImdbFilms(films);
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("import-match", null, { cost: 2 });
  });

  it("says when to go on, without asking TMDB", async () => {
    overLimit.mockResolvedValueOnce(3600);
    expect(await matchImdbFilms(films)).toEqual({ ok: false, reason: "failed", message: "That’s too many in a short time. Try again in 1 hour." });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
