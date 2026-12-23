import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FILMS_MAX_PAGES, LOG_PICK_COUNT, RATE_LIMITS, SEARCH_MAX_CHARS } from "@/lib/config";
import { testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { from, fillLimit } from "@/lib/limits/test-limits";
import type { FoundFilms } from "@/lib/films/search";
import { GET } from "./route";

const signedIn = vi.hoisted(() => ({ value: true, id: null as string | null }));
vi.mock("@/lib/auth/session", () => ({ whoIsAsking: async () => ({ signedIn: signedIn.value, id: signedIn.id }) }));

// The rate limit counts in a real Postgres with our real migrations in it. Most tests here have no database at all.
const limits = vi.hoisted(() => ({ database: null as TestDatabase | null, address: "203.0.113.7" }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => limits.database !== null,
  getDatabase: () => limits.database,
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": limits.address }) }));

const findFilms = vi.hoisted(() => vi.fn<(query: { q: string; page: number }, pageSize: number) => Promise<FoundFilms>>());
vi.mock("@/lib/films/search", () => ({ findFilms }));

// A made-up film, as the search gives it.
const halogen = { id: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022, director: "", accent: "#445566" };

const get = (search: string) => GET(new NextRequest(`http://localhost/api/v1/films${search}`));

beforeEach(() => {
  Object.assign(signedIn, { value: true, id: null });
  Object.assign(limits, { database: null, address: "203.0.113.7" });
  findFilms.mockResolvedValue({ ok: true, films: [halogen], more: true, total: null, fromTmdb: true });
});

afterEach(() => vi.clearAllMocks());

describe("GET /api/v1/films", () => {
  it("answers with the films and whether there are more", async () => {
    const response = await get("?q=halogen&page=2");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ films: [halogen], more: true });
    expect(findFilms).toHaveBeenCalledWith(expect.objectContaining({ q: "halogen", page: 2 }), LOG_PICK_COUNT);
  });

  it("asks for the first films when nothing is typed", async () => {
    await get("");
    expect(findFilms).toHaveBeenCalledWith(expect.objectContaining({ q: "", page: 1, sort: "popular", genre: "" }), LOG_PICK_COUNT);
  });

  it("takes only a search and a page: no filter gets through", async () => {
    await get("?q=halogen&genre=Drama&sort=newest");
    expect(findFilms).toHaveBeenCalledWith(expect.objectContaining({ genre: "", sort: "popular" }), LOG_PICK_COUNT);
  });

  it("refuses a person who is not signed in", async () => {
    signedIn.value = false;
    expect((await get("?q=halogen")).status).toBe(401);
    expect(findFilms).not.toHaveBeenCalled();
  });

  it("refuses a search that is too long and a page that is not one", async () => {
    for (const search of [`?q=${"a".repeat(SEARCH_MAX_CHARS + 1)}`, "?page=0", "?page=two", `?page=${FILMS_MAX_PAGES + 1}`]) {
      expect((await get(search)).status).toBe(400);
    }
    expect(findFilms).not.toHaveBeenCalled();
  });

  it("says so when the films could not be loaded", async () => {
    findFilms.mockResolvedValue({ ok: false });
    const response = await get("?q=halogen");
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: expect.stringContaining("Try again") });
  });
});

describe("the rate limit on searches", () => {
  const TESS = "11111111-1111-4111-8111-111111111111";
  const MARA = "22222222-2222-4222-8222-222222222222";
  let database: TestDatabase;

  beforeAll(async () => {
    database = await testDatabase();
  });

  beforeEach(async () => {
    limits.database = database;
    await database.$client.query("delete from rate_limits");
  });

  it("stops a person at the limit with a 429 that says when to try again, and asks TMDB nothing", async () => {
    signedIn.id = TESS;
    await fillLimit(database, "search", TESS, 1);
    expect((await get("?q=halogen")).status).toBe(200);

    const response = await get("?q=halogen");
    expect(response.status).toBe(429);
    const wait = Number(response.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(RATE_LIMITS.search.seconds);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^That’s too many in a short time\. Try again in \d+ (second|minute)s?\.$/) });
    expect(findFilms).toHaveBeenCalledTimes(1);

    signedIn.id = MARA;
    expect((await get("?q=halogen")).status).toBe(200);
  });

  it("counts by network address on a laptop with no sign-in, where nobody has an id", async () => {
    await fillLimit(database, "search", from("203.0.113.7"));
    expect((await get("?q=halogen")).status).toBe(429);
    limits.address = "198.51.100.9";
    expect((await get("?q=halogen")).status).toBe(200);
  });

  it("does not count a request that is refused for not being signed in", async () => {
    signedIn.value = false;
    expect((await get("?q=halogen")).status).toBe(401);
    expect((await database.$client.query("select 1 from rate_limits")).rows).toEqual([]);
  });
});
