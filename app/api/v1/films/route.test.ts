import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILMS_MAX_PAGES, LOG_PICK_COUNT, SEARCH_MAX_CHARS } from "@/lib/config";
import type { FoundFilms } from "@/lib/films/search";
import { GET } from "./route";

const signedIn = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => signedIn.value }));

const findFilms = vi.hoisted(() => vi.fn<(query: { q: string; page: number }, pageSize: number) => Promise<FoundFilms>>());
vi.mock("@/lib/films/search", () => ({ findFilms }));

// A made-up film, as the search gives it.
const halogen = { id: "tmdb-2", tmdbId: 2, title: "Halogen", year: 2022, director: "", accent: "#445566" };

const get = (search: string) => GET(new NextRequest(`http://localhost/api/v1/films${search}`));

beforeEach(() => {
  signedIn.value = true;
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
