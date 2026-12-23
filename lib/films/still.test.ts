import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_STILL_SIZE } from "@/lib/config";
import { getFilmStill } from "./still";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

/** A made-up picture, in the shape TMDB lists it. */
const picture = (file_path: string, width = 3840, height = 2160) => ({
  file_path,
  width,
  height,
  iso_639_1: null,
  vote_average: 5,
  vote_count: 10,
});

/** What the made-up TMDB answers with: a list of pictures, or "down". */
let answer: unknown[] | "down";
const asked: string[] = [];

const fetchMock = vi.fn(async (address: string) => {
  asked.push(new URL(address).pathname.replace("/3", "") + new URL(address).search);
  return answer === "down" ? new Response("{}", { status: 401 }) : Response.json({ backdrops: answer });
});

// A film saved long ago: all it holds is its default picture at the old small size.
const saved = { tmdbId: 7, backdrop: "https://image.tmdb.org/t/p/w1280/default.jpg" };

beforeEach(() => {
  answer = [];
  asked.length = 0;
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getFilmStill", () => {
  it("gives the chosen still at full size, with its size in pixels", async () => {
    answer = [picture("/frame.jpg")];
    expect(await getFilmStill(saved)).toEqual({ src: "https://image.tmdb.org/t/p/original/frame.jpg", width: 3840, height: 2160 });
    expect(asked).toEqual(["/movie/7/images?include_image_language=null"]);
  });

  it("gives a film saved with a small picture that same picture at full size, when it is the one chosen", async () => {
    answer = [picture("/default.jpg", 1600, 900), picture("/other.jpg", 1600, 900)];
    expect(await getFilmStill(saved)).toEqual({ src: "https://image.tmdb.org/t/p/original/default.jpg", width: 1600, height: 900 });
  });

  it("gives nothing when TMDB has no picture that will do", async () => {
    answer = [{ ...picture("/default.jpg"), iso_639_1: "en" }, picture("/tiny.jpg", 780, 439)];
    expect(await getFilmStill(saved)).toBeNull();
  });

  it("gives nothing, not the small saved picture, when TMDB is down", async () => {
    answer = "down";
    expect(await getFilmStill(saved)).toBeNull();
  });

  it("gives nothing on a machine with no token, without asking TMDB", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await getFilmStill(saved)).toBeNull();
    expect(asked).toEqual([]);
  });

  it("gives a made-up demo film the picture it has, without asking TMDB", async () => {
    expect(await getFilmStill({ backdrop: "/demo/orbit-wide.jpg" })).toEqual({ src: "/demo/orbit-wide.jpg", ...DEMO_STILL_SIZE });
    expect(await getFilmStill({})).toBeNull();
    expect(asked).toEqual([]);
  });
});
