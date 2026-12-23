import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_TITLE_MAX_CHARS, TASTE_READ_LOOKUP_MAX } from "@/lib/config";
import { lookUpReadFilms } from "./taste-actions";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

// Nobody is signed in, anywhere in this file. The lookup must not ask.
const askedWhoIsSignedIn = vi.hoisted(() => vi.fn(async () => false));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: askedWhoIsSignedIn }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

// Made-up films, in the shape TMDB answers a search with. Each title finds one film from 2022.
const fetchMock = vi.fn(async (url: string) => {
  const title = new URL(url).searchParams.get("query") ?? "";
  if (title === "Nowhere") return Response.json({ results: [] });
  if (title === "Broken") return new Response("{}", { status: 503 });
  if (title === "Unvoted") return Response.json({ results: [{ id: 3, title, release_date: "2022-03-04", poster_path: "/u.jpg" }] });
  return Response.json({
    results: [{ id: 2, title, release_date: "2022-03-04", poster_path: "/h.jpg", vote_average: 8.4, vote_count: 3100 }],
  });
});

beforeEach(() => {
  fetchMock.mockClear();
  askedWhoIsSignedIn.mockClear();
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

describe("lookUpReadFilms", () => {
  it("answers a person who is not signed in, with the poster and the public average out of five", async () => {
    const result = await lookUpReadFilms([
      { title: "Halogen", year: 2022 },
      { title: "Nowhere", year: 1999 },
      { title: "Unvoted", year: null },
    ]);
    expect(result).toEqual({
      ok: true,
      films: [
        { poster: "https://image.tmdb.org/t/p/w500/h.jpg", average: 4.2, votes: 3100 },
        null,
        { poster: "https://image.tmdb.org/t/p/w500/u.jpg" },
      ],
    });
  });

  it("refuses more films than the limit, before asking TMDB for any of them", async () => {
    const tooMany = Array.from({ length: TASTE_READ_LOOKUP_MAX + 1 }, (_, index) => ({ title: `Film ${index}`, year: 2022 }));
    expect(await lookUpReadFilms(tooMany)).toEqual({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("takes exactly the limit, and asks TMDB at most twice for each film", async () => {
    const atLimit = Array.from({ length: TASTE_READ_LOOKUP_MAX }, (_, index) => ({ title: `Film ${index}`, year: 2022 }));
    const result = await lookUpReadFilms(atLimit);
    expect(result.ok && result.films).toHaveLength(TASTE_READ_LOOKUP_MAX);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(TASTE_READ_LOOKUP_MAX * 2);
  });

  it("refuses anything that is not a list of titles and years", async () => {
    const bad = [
      [],
      "Halogen",
      null,
      { films: [{ title: "Halogen", year: 2022 }] },
      [{ title: "", year: 2022 }],
      [{ title: "Halogen", year: "2022" }],
      [{ title: "Halogen", year: 20222 }],
      [{ title: "Halogen" }],
      [{ title: "a".repeat(IMPORT_TITLE_MAX_CHARS + 1), year: 2022 }],
    ];
    for (const input of bad) expect(await lookUpReadFilms(input)).toEqual({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says there is nothing to ask, and never calls TMDB, when there is no token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await lookUpReadFilms([{ title: "Halogen", year: 2022 }])).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives null for a film whose search failed, and still answers for the others", async () => {
    const result = await lookUpReadFilms([
      { title: "Broken", year: 2022 },
      { title: "Halogen", year: 2022 },
    ]);
    expect(result).toMatchObject({ ok: true, films: [null, { average: 4.2 }] });
  });

  it("gives null for every film, without an error, when TMDB cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    expect(await lookUpReadFilms([{ title: "Halogen", year: 2022 }, { title: "Nine Pears", year: null }])).toEqual({
      ok: true,
      films: [null, null],
    });
  });

  it("never asks who is signed in: the size of the request is the only limit", async () => {
    await lookUpReadFilms([{ title: "Halogen", year: 2022 }]);
    expect(askedWhoIsSignedIn).not.toHaveBeenCalled();
  });
});

describe("the rate limit on the taste read", () => {
  const films = [{ title: "Halogen", year: 2022 }];

  it("counts each request against the network address, and refuses when the count cannot be kept", async () => {
    await lookUpReadFilms(films);
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("taste-read", null, { whenDown: "refuse" });
  });

  it("finds nothing over the limit, as when TMDB cannot be asked, and does not ask it", async () => {
    overLimit.mockResolvedValueOnce(300);
    expect(await lookUpReadFilms(films)).toEqual({ ok: false, reason: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("counts nothing for a request that is refused for its size", async () => {
    await lookUpReadFilms(Array.from({ length: TASTE_READ_LOOKUP_MAX + 1 }, (_, index) => ({ title: `Film ${index}`, year: 2022 })));
    expect(overLimit).not.toHaveBeenCalled();
  });
});
