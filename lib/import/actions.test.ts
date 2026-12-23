import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_FIX_RESULTS, IMPORT_MATCH_CHUNK_SIZE, IMPORT_TITLE_MAX_CHARS } from "@/lib/config";
import { matchImportedFilms, searchFilmsToFix } from "./actions";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const signedIn = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/auth/session", () => ({ whoIsAsking: async () => ({ signedIn: signedIn.value, id: null }) }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

// Made-up films, in the shape TMDB answers a search with. Each title finds one film from 2022.
const fetchMock = vi.fn(async (url: string) => {
  const title = new URL(url).searchParams.get("query") ?? "";
  if (title === "Nowhere") return Response.json({ results: [] });
  if (title === "Broken") return new Response("{}", { status: 503 });
  if (title === "Many") {
    return Response.json({ results: Array.from({ length: 20 }, (_, n) => ({ id: n + 1, title: `Many ${n}`, release_date: "2001-01-01" })) });
  }
  return Response.json({ results: [{ id: title.length, title, release_date: "2022-03-04", poster_path: null }] });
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

describe("matchImportedFilms", () => {
  it("answers once per film, in order, with null for a film TMDB does not have", async () => {
    const result = await matchImportedFilms([
      { title: "Halogen", year: 2023 },
      { title: "Nowhere", year: 1999 },
      { title: "Nine Pears", year: null },
    ]);
    expect(result).toEqual({
      ok: true,
      matches: [{ tmdbId: 7, title: "Halogen", year: 2022 }, null, { tmdbId: 10, title: "Nine Pears", year: 2022 }],
    });
  });

  it("refuses a person who is not signed in, before asking TMDB", async () => {
    signedIn.value = false;
    expect(await matchImportedFilms([{ title: "Halogen", year: 2022 }])).toMatchObject({ ok: false, reason: "signed-out" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses more films than one group holds", async () => {
    const tooMany = Array.from({ length: IMPORT_MATCH_CHUNK_SIZE + 1 }, () => ({ title: "Halogen", year: 2022 }));
    expect(await matchImportedFilms(tooMany)).toMatchObject({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses anything that is not a list of titles and years", async () => {
    const bad = [
      [],
      "Halogen",
      null,
      [{ title: "", year: 2022 }],
      [{ title: "Halogen", year: "2022" }],
      [{ title: "Halogen", year: 20222 }],
      [{ title: "Halogen" }],
      [{ title: "a".repeat(IMPORT_TITLE_MAX_CHARS + 1), year: 2022 }],
    ];
    for (const input of bad) expect(await matchImportedFilms(input)).toMatchObject({ ok: false, reason: "invalid" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says matching is not available, and never calls TMDB, when there is no token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    const result = await matchImportedFilms([{ title: "Halogen", year: 2022 }]);
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    expect(result.ok === false && result.message).toMatch(/can’t be matched right now/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails the whole group when one search fails, so no film is wrongly called unmatched", async () => {
    const result = await matchImportedFilms([
      { title: "Halogen", year: 2022 },
      { title: "Broken", year: 2022 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: "failed" });
  });
});

describe("searchFilmsToFix", () => {
  it("offers the first few films for what was typed", async () => {
    const result = await searchFilmsToFix("  Many ");
    expect(result.ok && result.films).toHaveLength(IMPORT_FIX_RESULTS);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("query")).toBe("Many");
  });

  it("refuses a person who is not signed in", async () => {
    signedIn.value = false;
    expect(await searchFilmsToFix("Halogen")).toMatchObject({ ok: false, reason: "signed-out" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses an empty search and anything that is not text", async () => {
    for (const input of ["", "   ", 12, null, "a".repeat(500)]) {
      expect(await searchFilmsToFix(input)).toMatchObject({ ok: false, reason: "invalid" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says search is not available when there is no token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await searchFilmsToFix("Halogen")).toMatchObject({ ok: false, reason: "unavailable" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when TMDB fails", async () => {
    expect(await searchFilmsToFix("Broken")).toMatchObject({ ok: false, reason: "failed" });
  });
});

describe("the rate limits", () => {
  it("count the films of a group toward the import's limit, and say when to go on without asking TMDB", async () => {
    const films = [{ title: "Halogen", year: 2022 }, { title: "Nine Pears", year: null }];
    await matchImportedFilms(films);
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("import-match", null, { cost: 2 });

    fetchMock.mockClear();
    overLimit.mockResolvedValueOnce(240);
    // "failed" is the reason the import screen offers to try again for, with what it has kept.
    expect(await matchImportedFilms(films)).toEqual({ ok: false, reason: "failed", message: "That’s too many in a short time. Try again in 4 minutes." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("count a search for an unmatched film toward the search limit", async () => {
    await searchFilmsToFix("Halogen");
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("search", null);

    fetchMock.mockClear();
    overLimit.mockResolvedValueOnce(12);
    expect(await searchFilmsToFix("Halogen")).toEqual({ ok: false, reason: "failed", message: "That’s too many in a short time. Try again in 12 seconds." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("count nothing for a request that is refused first", async () => {
    signedIn.value = false;
    await matchImportedFilms([{ title: "Halogen", year: 2022 }]);
    await searchFilmsToFix("Halogen");
    signedIn.value = true;
    await matchImportedFilms([]);
    await searchFilmsToFix("");
    expect(overLimit).not.toHaveBeenCalled();
  });
});
