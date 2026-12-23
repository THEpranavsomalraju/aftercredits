import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ACCENT, MORE_LIKE_THIS_COUNT, TMDB_PAGE_SIZE } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { getMoreLikeThis } from "./more-like-this";
import type { Film } from "./types";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

// The development films: one of them is TMDB's film 500, under an id of its own.
const ours: Film = { ...demoFilms[0], id: "pears", tmdbId: 500, title: "Nine Pears", director: "Ines Varga", accent: "#123456" };
const getDevFilms = vi.hoisted(() => vi.fn());
vi.mock("./dev", () => ({ getDevFilms }));

/** A made-up film, in the shape TMDB lists it. */
function listed(id: number, poster: string | null = `/${id}.jpg`) {
  return { id, title: `Film ${id}`, release_date: "2001-02-03", poster_path: poster, vote_count: 0, adult: false };
}

const RECOMMENDED = "/movie/7/recommendations";
const SIMILAR = "/movie/7/similar";

/** What the made-up TMDB answers each address with: a list of films, or "down". */
let answers: Record<string, unknown[] | "down">;
const asked: string[] = [];

const fetchMock = vi.fn(async (address: string) => {
  const path = new URL(address).pathname.replace("/3", "");
  asked.push(path);
  const answer = answers[path];
  if (answer === undefined) return new Response("{}", { status: 404 });
  return answer === "down" ? new Response("{}", { status: 401 }) : Response.json({ results: answer });
});

const film = { tmdbId: 7 };
const ids = (films: { id: string }[]) => films.map((one) => one.id);

beforeEach(() => {
  answers = {};
  asked.length = 0;
  fetchMock.mockClear();
  getDevFilms.mockResolvedValue([ours]);
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getMoreLikeThis", () => {
  it("gives the films TMDB recommends, in its order, and does not ask for similar ones", async () => {
    answers[RECOMMENDED] = [listed(31), listed(32), listed(33)];
    const films = await getMoreLikeThis(film);
    expect(ids(films)).toEqual(["tmdb-31", "tmdb-32", "tmdb-33"]);
    expect(asked).toEqual([RECOMMENDED]);
  });

  it("gives each film what a poster needs, under an id its film page opens", async () => {
    answers[RECOMMENDED] = [listed(31)];
    expect(await getMoreLikeThis(film)).toEqual([
      { id: "tmdb-31", tmdbId: 31, title: "Film 31", year: 2001, director: "", accent: DEFAULT_ACCENT, poster: "https://image.tmdb.org/t/p/w500/31.jpg" },
    ]);
  });

  it("stops at the count in the config", async () => {
    answers[RECOMMENDED] = Array.from({ length: TMDB_PAGE_SIZE }, (_, n) => listed(100 + n));
    const films = await getMoreLikeThis(film);
    expect(films).toHaveLength(MORE_LIKE_THIS_COUNT);
    expect(films[0].id).toBe("tmdb-100");
  });

  it("drops films with no poster, and the film itself", async () => {
    answers[RECOMMENDED] = [listed(31, null), listed(7), listed(32), { ...listed(33), poster_path: undefined }];
    expect(ids(await getMoreLikeThis(film))).toEqual(["tmdb-32"]);
  });

  it("drops adult films", async () => {
    answers[RECOMMENDED] = [{ ...listed(31), adult: true }, listed(32)];
    expect(ids(await getMoreLikeThis(film))).toEqual(["tmdb-32"]);
  });

  it("falls back to similar films when none are recommended", async () => {
    answers[RECOMMENDED] = [];
    answers[SIMILAR] = [listed(41), listed(7), listed(42, null), listed(43)];
    expect(ids(await getMoreLikeThis(film))).toEqual(["tmdb-41", "tmdb-43"]);
    expect(asked).toEqual([RECOMMENDED, SIMILAR]);
  });

  it("falls back when no recommended film can be shown", async () => {
    answers[RECOMMENDED] = [listed(31, null), listed(7)];
    answers[SIMILAR] = [listed(41)];
    expect(ids(await getMoreLikeThis(film))).toEqual(["tmdb-41"]);
  });

  it("is empty when TMDB has neither", async () => {
    answers[RECOMMENDED] = [];
    answers[SIMILAR] = [];
    expect(await getMoreLikeThis(film)).toEqual([]);
  });

  it("is empty when TMDB is down, and does not throw", async () => {
    answers[RECOMMENDED] = "down";
    expect(await getMoreLikeThis(film)).toEqual([]);
    expect(console.warn).toHaveBeenCalledOnce();
  });

  it("is empty when the similar films cannot be asked for", async () => {
    answers[RECOMMENDED] = [];
    answers[SIMILAR] = "down";
    expect(await getMoreLikeThis(film)).toEqual([]);
  });

  it("is empty when the answer is not a list", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ status_message: "no" }));
    expect(await getMoreLikeThis(film)).toEqual([]);
  });

  it("gives a development film under its own id, so it has one page", async () => {
    answers[RECOMMENDED] = [listed(500), listed(31)];
    const films = await getMoreLikeThis(film);
    expect(ids(films)).toEqual(["pears", "tmdb-31"]);
    expect(films[0]).toMatchObject({ title: "Nine Pears", accent: "#123456" });
    // A listed film carries no score.
    expect(films[0]).not.toHaveProperty("everyoneScore");
  });

  it("is empty for a demo film with no TMDB id, and never calls TMDB", async () => {
    expect(await getMoreLikeThis({ tmdbId: undefined })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is empty with no token, and never calls TMDB", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await getMoreLikeThis(film)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
