import { afterEach, describe, expect, it, vi } from "vitest";
import { GUESS_RATINGS_READ, TMDB_AVERAGE_MIN_VOTES } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { findUsualRatings } from "./actions";
import { usualRatingsOf } from "./usual";

// "use cache" and cacheLife only mean something inside Next.js.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const signedIn = vi.hoisted(() => ({ value: true }));
vi.mock("@/lib/auth/session", () => ({ whoIsAsking: async () => ({ signedIn: signedIn.value, id: null }) }));

// The rate limit itself is tested in lib/limits. Here it lets everything through, unless a test has it say "wait".
const overLimit = vi.hoisted(() => vi.fn(async (name: string, person: string | null, options?: object): Promise<number | null> => (void [name, person, options], null)));
vi.mock("@/lib/limits", () => ({ overLimit }));

const orbit = demoFilms.find((film) => film.id === "orbit")!;
const swans = demoFilms.find((film) => film.id === "swans")!;

/** Stands in for TMDB: each id answers with its average and votes, and any other id is not found. */
function tmdb(films: Record<number, { vote_average: number; vote_count: number }>) {
  const fetchMock = vi.fn(async (url: string) => {
    const id = Number(url.split("/movie/")[1]);
    return id in films ? Response.json(films[id]) : new Response("{}", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  signedIn.value = true;
});

describe("usualRatingsOf", () => {
  it("never answers with the demo's made-up Everyone score for a film in the catalogue, and asks TMDB nothing", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    const fetchMock = tmdb({});
    expect(orbit.ratingCount).toBeGreaterThan(0);
    expect(await usualRatingsOf([{ filmId: "orbit" }])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("leaves out a catalogue film with too few ratings and no TMDB average, and a film nobody knows", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(swans.tmdbRating).toBeUndefined();
    expect(await usualRatingsOf([{ filmId: "swans" }, { filmId: "nowhere" }])).toEqual([]);
  });

  it("answers with nothing for a film known only to TMDB on a machine with no token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    const fetchMock = tmdb({ 27205: { vote_average: 8.4, vote_count: 30000 } });
    expect(await usualRatingsOf([{ filmId: "tmdb-27205", tmdbId: 27205 }])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks TMDB on the live site, where there is no catalogue, and turns the average into stars", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    vi.stubEnv("VERCEL_ENV", "production");
    tmdb({
      27205: { vote_average: 8.4, vote_count: 30000 },
      11: { vote_average: 9.5, vote_count: TMDB_AVERAGE_MIN_VOTES - 1 },
    });
    const found = await usualRatingsOf([
      { filmId: "tmdb-27205", tmdbId: 27205 },
      // Too few votes, a film TMDB does not have, and a demo film's id, which means nothing on the live site.
      { filmId: "tmdb-11", tmdbId: 11 },
      { filmId: "tmdb-12", tmdbId: 12 },
      { filmId: "orbit" },
    ]);
    expect(found).toEqual([{ key: "tmdb:27205", usual: { value: 4.2, from: "tmdb" } }]);
  });
});

describe("findUsualRatings", () => {
  it("answers a signed-in person", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await findUsualRatings([{ filmId: "orbit" }])).toEqual([]);
  });

  it("refuses a signed-out one", async () => {
    signedIn.value = false;
    expect(await findUsualRatings([{ filmId: "orbit" }])).toBeNull();
  });

  it("refuses what is not a list of films, and a list longer than it reads", async () => {
    expect(await findUsualRatings("orbit")).toBeNull();
    expect(await findUsualRatings([{ filmId: "" }])).toBeNull();
    expect(await findUsualRatings([{ filmId: "orbit", tmdbId: -4 }])).toBeNull();
    const tooMany = Array.from({ length: GUESS_RATINGS_READ + 1 }, (_, index) => ({ filmId: `film-${index}` }));
    expect(await findUsualRatings(tooMany)).toBeNull();
  });
});

describe("the rate limit on findUsualRatings", () => {
  it("counts the films asked about, and answers nothing over the limit without asking TMDB", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    const asked = tmdb({ 27205: { vote_average: 8.4, vote_count: TMDB_AVERAGE_MIN_VOTES } });
    overLimit.mockClear();
    overLimit.mockResolvedValueOnce(60);

    expect(await findUsualRatings([{ filmId: "tmdb-27205", tmdbId: 27205 }, { filmId: "tmdb-11", tmdbId: 11 }])).toBeNull();
    expect(overLimit).toHaveBeenCalledExactlyOnceWith("usual-ratings", null, { cost: 2 });
    expect(asked).not.toHaveBeenCalled();
  });
});
