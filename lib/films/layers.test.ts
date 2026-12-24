import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FEATURE_MAX_DIRECTORS,
  FEATURE_MIN_MINUTES,
  FILMS_DIRECTOR_CHECKED,
  FILMS_DIRECTOR_MIN_FEATURES,
  FILMS_DIRECTOR_SHOWN,
  FILMS_IN_CINEMAS_REGION,
  FILMS_ROW_SIZE,
  FIRST_VISIT_CINEMA_PAGES,
  FIRST_VISIT_MIN_VOTES,
  HOME_CAROUSEL_SIZE,
} from "@/lib/config";
import { toTmdbFilm } from "@/lib/tmdb/client";
import type { TmdbDatedFilm } from "@/lib/tmdb/lists";
import { madeUpTmdbFilm } from "@/lib/tmdb/test-tmdb";
import { bestInCinemas, directorFeatures, getEverythingShowing, getFilmLayers, getFirstVisitLayers, showingOn } from "./layers";
import { programmeFor } from "./programme";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {}, io: async () => {} }));

const getDevFilms = vi.hoisted(() => vi.fn());
vi.mock("./dev", () => ({ getDevFilms }));

const NOW = new Date("2026-12-23T10:00:00Z");
const programme = programmeFor(NOW);
const director = programme.director.id;

/** A made-up film, in the shape TMDB lists it. */
function listed(id: number, more: Record<string, unknown> = {}) {
  return { id, title: `Film ${id}`, release_date: "2026-12-01", poster_path: `/${id}.jpg`, vote_count: 100, vote_average: 7, adult: false, ...more };
}

/** `count` made-up films numbered from `from`. */
const films = (from: number, count: number, more: Record<string, unknown> = {}) =>
  Array.from({ length: count }, (_, n) => listed(from + n, more));

/** A made-up film in full, directed by the director of the day. */
const feature = (id: number, more: Record<string, unknown> = {}) =>
  madeUpTmdbFilm(id, { credits: { crew: [{ id: director, job: "Director", name: programme.director.name }] }, ...more });

/** What the made-up TMDB answers each address with. A test changes these. */
let answers: Record<string, (params: URLSearchParams, path: string) => unknown>;
const asked: string[] = [];

beforeEach(() => {
  asked.length = 0;
  answers = {
    "/movie/now_playing": () => ({ results: films(100, 20), total_pages: 1 }),
    "/discover/movie": (params) =>
      params.has("primary_release_year") ? { results: films(200, 20, { release_date: "1976-05-01" }) } : { results: films(300, 20, { release_date: "1990-05-01" }) },
    [`/person/${director}/movie_credits`]: () => ({
      crew: films(400, 6, { release_date: "1980-01-01" }).map((film, n) => ({ ...film, job: "Director", release_date: `198${n}-01-01` })),
    }),
    "/movie/": (_params, path) => {
      const id = Number(path.split("/")[2]);
      return id >= 400 && id < 500 ? feature(id, { release_date: `198${id - 400}-01-01` }) : madeUpTmdbFilm(id);
    },
  };
  getDevFilms.mockResolvedValue([]);
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (address: string) => {
      const url = new URL(address);
      const path = url.pathname.replace("/3", "");
      asked.push(path);
      const answer = answers[path] ?? (/^\/movie\/\d+$/.test(path) ? answers["/movie/"] : undefined);
      const body = answer?.(url.searchParams, path);
      // 401 is a "no" that is not tried again, so a test of a TMDB that is down does not wait.
      return body === undefined || body === "down" ? new Response("{}", { status: 401 }) : Response.json(body);
    }),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getFilmLayers", () => {
  it("gives every layer of the day when TMDB answers", async () => {
    const layers = await getFilmLayers(NOW);
    expect(layers?.inCinemas).toHaveLength(FILMS_ROW_SIZE);
    expect(layers?.director).toMatchObject({ id: director, name: programme.director.name, every: true, from: 1980, to: 1985 });
    expect(layers?.director?.films.map((film) => film.year)).toEqual([1980, 1981, 1982, 1983, 1984, 1985]);
    expect(layers?.bill?.line).toBe(programme.bill.line);
    expect(layers?.bill?.films.map((film) => film.tmdbId)).toEqual(programme.bill.films.map((film) => film.id));
    expect(layers?.bill?.minutes).toBe(200);
    expect(layers?.anniversary).toMatchObject(programme.anniversary);
    expect(layers?.anniversary?.films).toHaveLength(FILMS_ROW_SIZE);
    expect(layers?.place?.place).toBe(programme.place);
    expect(layers?.place?.films).toHaveLength(FILMS_ROW_SIZE);
  });

  it("asks TMDB for one country's cinemas, the day's year and the day's place", async () => {
    await getFilmLayers(NOW);
    const urls = vi.mocked(fetch).mock.calls.map(([address]) => new URL(String(address)));
    const cinemas = urls.find((url) => url.pathname.endsWith("/movie/now_playing"));
    expect(cinemas?.searchParams.get("region")).toBe(FILMS_IN_CINEMAS_REGION);
    expect(urls.some((url) => url.searchParams.get("primary_release_year") === String(programme.anniversary.year))).toBe(true);
    expect(urls.some((url) => url.searchParams.get("with_origin_country") === programme.place.code)).toBe(true);
  });

  it("leaves out a layer TMDB fails for, and keeps the rest", async () => {
    answers["/discover/movie"] = (params) => (params.has("primary_release_year") ? "down" : { results: films(300, 20) });
    const layers = await getFilmLayers(NOW);
    expect(layers?.anniversary).toBeNull();
    expect(layers?.place?.films).toHaveLength(FILMS_ROW_SIZE);
    expect(layers?.inCinemas).toHaveLength(FILMS_ROW_SIZE);
    expect(layers?.director).not.toBeNull();
    expect(layers?.bill).not.toBeNull();
  });

  it("leaves every layer out, without failing, when TMDB is down", async () => {
    answers = {};
    expect(await getFilmLayers(NOW)).toEqual({ inCinemas: null, director: null, bill: null, anniversary: null, place: null });
  });

  it("leaves out a row that comes back thin, and does not fill it", async () => {
    answers["/discover/movie"] = () => ({ results: films(300, FILMS_ROW_SIZE - 1) });
    const layers = await getFilmLayers(NOW);
    expect(layers?.anniversary).toBeNull();
    expect(layers?.place).toBeNull();
  });

  it("does not count a film with no poster toward a row", async () => {
    answers["/discover/movie"] = () => ({ results: [...films(300, FILMS_ROW_SIZE - 1), ...films(350, 5, { poster_path: null })] });
    expect((await getFilmLayers(NOW))?.place).toBeNull();
  });

  it("puts the best rated of the most seen films first", async () => {
    answers["/discover/movie"] = () => ({ results: films(300, 20).map((film, n) => ({ ...film, vote_average: n / 2 })) });
    expect((await getFilmLayers(NOW))?.place?.films.map((film) => film.tmdbId)).toEqual([319, 318, 317, 316, 315, 314, 313]);
  });

  it("shows only what is really in cinemas: nothing still to come, and nothing old", async () => {
    answers["/movie/now_playing"] = () => ({
      results: [
        listed(1, { release_date: "2026-12-25" }),
        listed(2, { release_date: "2006-12-08" }),
        ...films(10, 8, { release_date: "2026-12-18" }),
        listed(3, { release_date: "2026-12-23" }),
      ],
    });
    const ids = (await getFilmLayers(NOW))?.inCinemas?.map((film) => film.tmdbId);
    expect(ids).toEqual([10, 11, 12, 13, 14, 15, 16]);
  });

  it("leaves the double bill out when one of its films cannot be loaded", async () => {
    const missing = programme.bill.films[1].id;
    answers[`/movie/${missing}`] = () => "down";
    const layers = await getFilmLayers(NOW);
    expect(layers?.bill).toBeNull();
    expect(layers?.director).not.toBeNull();
  });

  it("names each film of the double bill with its director, and adds no runtime it does not know", async () => {
    answers[`/movie/${programme.bill.films[0].id}`] = () => madeUpTmdbFilm(programme.bill.films[0].id, { runtime: null });
    const bill = (await getFilmLayers(NOW))?.bill;
    expect(bill?.films[1]).toMatchObject({ director: "Ana Reyes", runtime: 100, id: `tmdb-${programme.bill.films[1].id}` });
    expect(bill?.minutes).toBe(0);
  });

  it("leaves the director out when they have too few features", async () => {
    answers["/movie/"] = (_params, path) => feature(Number(path.split("/")[2]), { runtime: FEATURE_MIN_MINUTES - 1 });
    expect((await getFilmLayers(NOW))?.director).toBeNull();
  });

  it("is nothing at all with no TMDB token, so nothing made up can stand in", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await getFilmLayers(NOW)).toBeNull();
    expect(asked).toEqual([]);
  });

  it("knows every film by its TMDB id on the live site, never as a development film", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    getDevFilms.mockRejectedValue(new Error("The live site must not read the development films."));
    const layers = await getFilmLayers(NOW);
    const all = [...(layers?.inCinemas ?? []), ...(layers?.director?.films ?? []), ...(layers?.bill?.films ?? []), ...(layers?.anniversary?.films ?? []), ...(layers?.place?.films ?? [])];
    expect(all.length).toBeGreaterThan(FILMS_ROW_SIZE * 3);
    for (const film of all) expect(film.id).toBe(`tmdb-${film.tmdbId}`);
  });
});

describe("getEverythingShowing", () => {
  it("reads every page of the list, each film once, and keeps only what is showing", async () => {
    answers["/movie/now_playing"] = (params) => {
      const page = Number(params.get("page"));
      const more = page === 3 ? [listed(999, { release_date: "2027-01-08" }), listed(100)] : [];
      return { results: [...films(page * 100, 20), ...more], total_pages: 3 };
    };
    const showing = await getEverythingShowing(NOW);
    expect(showing.ok && showing.films).toHaveLength(60);
    expect(asked.filter((path) => path === "/movie/now_playing")).toHaveLength(3);
  });

  it("says so when TMDB cannot be asked", async () => {
    answers = {};
    expect(await getEverythingShowing(NOW)).toEqual({ ok: false });
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await getEverythingShowing(NOW)).toEqual({ ok: false });
  });
});

describe("showingOn", () => {
  it("keeps the list's order", () => {
    const film = (tmdbId: number, released: string): TmdbDatedFilm => ({ tmdbId, title: "", year: 2026, posterPath: null, votes: 0, released, average: 0 });
    const list = [film(1, "2026-12-18"), film(2, "2027-01-01"), film(3, "2026-07-31"), film(4, "2004-11-10")];
    expect(showingOn("2026-12-23", list).map((one) => one.tmdbId)).toEqual([1, 3]);
  });
});

describe("directorFeatures", () => {
  const PERSON = 7;
  const dated = (tmdbId: number, votes: number): TmdbDatedFilm => ({ tmdbId, title: "", year: 1980, posterPath: null, votes, released: "1980-01-01", average: 0 });
  const full = (tmdbId: number, more: Record<string, unknown> = {}) => toTmdbFilm(madeUpTmdbFilm(tmdbId, more));
  const others = (count: number) => Array.from({ length: count }, (_, n) => ({ id: 100 + n, job: "Director", name: `Person ${n}` }));

  it("counts only films long enough, with few enough directors, that the person directed", () => {
    const details = [
      full(1),
      full(2, { runtime: FEATURE_MIN_MINUTES }),
      full(3, { runtime: FEATURE_MIN_MINUTES - 1 }),
      // A film of many parts by many people.
      full(4, { credits: { crew: [{ id: PERSON, job: "Director", name: "Ana Reyes" }, ...others(FEATURE_MAX_DIRECTORS)] } }),
      full(5, { credits: { crew: [{ id: PERSON, job: "Director", name: "Ana Reyes" }, ...others(FEATURE_MAX_DIRECTORS - 1)] } }),
      full(6, { credits: { crew: [{ id: PERSON, job: "Writer", name: "Ana Reyes" }, ...others(1)] } }),
      full(7),
      full(8, { adult: true }),
    ];
    const directed = details.map((film, n) => dated(film.tmdbId, 100 - n));
    expect(directorFeatures(PERSON, directed, details)?.films.map((film) => film.tmdbId)).toEqual([1, 2, 5, 7]);
  });

  it("puts them oldest first", () => {
    const details = [full(1, { release_date: "1990-01-01" }), full(2, { release_date: "1970-01-01" }), full(3, { release_date: "1985-06-01" }), full(4, { release_date: "1985-01-01" })];
    const found = directorFeatures(PERSON, details.map((film) => dated(film.tmdbId, 1)), details);
    expect(found?.films.map((film) => film.tmdbId)).toEqual([2, 4, 3, 1]);
    expect(found?.every).toBe(true);
  });

  it("is nothing with fewer than FILMS_DIRECTOR_MIN_FEATURES features", () => {
    const details = Array.from({ length: FILMS_DIRECTOR_MIN_FEATURES - 1 }, (_, n) => full(n + 1));
    expect(directorFeatures(PERSON, details.map((film) => dated(film.tmdbId, 1)), details)).toBeNull();
  });

  it("does not say every feature when some films went unchecked", () => {
    const details = Array.from({ length: FILMS_DIRECTOR_CHECKED }, (_, n) => full(n + 1, { runtime: n < 5 ? 100 : 10 }));
    const directed = Array.from({ length: FILMS_DIRECTOR_CHECKED + 1 }, (_, n) => dated(n + 1, 1));
    expect(directorFeatures(PERSON, directed, details)).toMatchObject({ every: false });
    expect(directorFeatures(PERSON, directed.slice(0, FILMS_DIRECTOR_CHECKED), details)).toMatchObject({ every: true });
  });

  it("does not say every feature when a film could not be read", () => {
    const details = [full(1), full(2), null, full(4), full(5)];
    const directed = [1, 2, 3, 4, 5].map((id) => dated(id, 1));
    expect(directorFeatures(PERSON, directed, details)).toMatchObject({ every: false });
  });

  it("shows the best known FILMS_DIRECTOR_SHOWN when there are more, and does not call them every feature", () => {
    // Best known first, and each one older than the one before it.
    const details = Array.from({ length: FILMS_DIRECTOR_CHECKED }, (_, n) => full(n + 1, { release_date: `${1990 - n}-01-01` }));
    const found = directorFeatures(PERSON, details.map((film, n) => dated(film.tmdbId, 100 - n)), details);
    expect(found?.every).toBe(false);
    expect(found?.films).toHaveLength(FILMS_DIRECTOR_SHOWN);
    expect(found?.films[0].tmdbId).toBe(FILMS_DIRECTOR_SHOWN);
    expect(found?.films[FILMS_DIRECTOR_SHOWN - 1].tmdbId).toBe(1);
  });
});

describe("getFirstVisitLayers", () => {
  it("gives the best rated films in cinemas, each with its director and TMDB's average, and the double bill of the day", async () => {
    answers["/movie/now_playing"] = (params) => ({
      // The later pages hold the better rated films: the carousel is not the first films of the list.
      results: films(100 * Number(params.get("page")), 20, { vote_average: 5 + Number(params.get("page")) }),
      total_pages: 9,
    });
    answers["/movie/"] = (_params, path) => madeUpTmdbFilm(Number(path.split("/")[2]), { vote_average: 8.2, vote_count: 900 });
    const layers = await getFirstVisitLayers(NOW);
    expect(layers?.inCinemas).toHaveLength(HOME_CAROUSEL_SIZE);
    const lastPage = 100 * FIRST_VISIT_CINEMA_PAGES;
    for (const film of layers?.inCinemas ?? []) {
      expect(film.tmdbId).toBeGreaterThanOrEqual(lastPage);
      expect(film.tmdbId).toBeLessThan(lastPage + 20);
      expect(film.director).toBe("Ana Reyes");
      expect(film.tmdbRating).toEqual({ average: 8.2, votes: 900 });
    }
    expect(asked.filter((path) => path === "/movie/now_playing")).toHaveLength(FIRST_VISIT_CINEMA_PAGES);
    expect(layers?.bill?.line).toBe(programme.bill.line);
    expect(layers?.bill?.films.map((film) => film.tmdbId)).toEqual(programme.bill.films.map((film) => film.id));
    // Nothing else of the Films page is asked for.
    expect(asked).not.toContain("/discover/movie");
    expect(asked).not.toContain(`/person/${director}/movie_credits`);
  });

  it("shows a film TMDB cannot say more about without a director or an average", async () => {
    answers["/movie/"] = (_params, path) => (programme.bill.films.some((film) => path === `/movie/${film.id}`) ? madeUpTmdbFilm(Number(path.split("/")[2])) : "down");
    const layers = await getFirstVisitLayers(NOW);
    expect(layers?.inCinemas).toHaveLength(HOME_CAROUSEL_SIZE);
    expect(layers?.inCinemas?.every((film) => film.director === "" && film.tmdbRating === undefined)).toBe(true);
    expect(layers?.bill).not.toBeNull();
  });

  it("goes on with the first page when a later one fails, and has no carousel when there are too few films", async () => {
    answers["/movie/now_playing"] = (params) => (params.get("page") === "1" ? { results: films(100, 20), total_pages: 3 } : "down");
    expect((await getFirstVisitLayers(NOW))?.inCinemas).toHaveLength(HOME_CAROUSEL_SIZE);

    answers["/movie/now_playing"] = () => ({ results: films(100, HOME_CAROUSEL_SIZE - 1), total_pages: 1 });
    const few = await getFirstVisitLayers(NOW);
    expect(few?.inCinemas).toBeNull();
    expect(few?.bill).not.toBeNull();
  });

  it("is null with no TMDB token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await getFirstVisitLayers(NOW)).toBeNull();
  });
});

describe("bestInCinemas", () => {
  const dated = (tmdbId: number, more: Partial<TmdbDatedFilm> = {}): TmdbDatedFilm => ({
    tmdbId,
    title: `Film ${tmdbId}`,
    year: 2026,
    posterPath: `/${tmdbId}.jpg`,
    votes: FIRST_VISIT_MIN_VOTES,
    released: "2026-12-01",
    average: 7,
    ...more,
  });

  it("puts the highest average first, and leaves out what few people voted on, what has no poster and what is not showing", () => {
    const best = bestInCinemas("2026-12-23", [
      dated(1, { average: 6 }),
      dated(2, { average: 8.5 }),
      dated(3, { average: 9.9, votes: FIRST_VISIT_MIN_VOTES - 1 }),
      dated(4, { average: 9.8, posterPath: null }),
      dated(5, { average: 9.7, released: "2027-01-10" }),
      dated(6, { average: 7.2 }),
    ]);
    expect(best.map((film) => film.tmdbId)).toEqual([2, 6, 1]);
  });

  it("counts a film on two pages once, and gives no more than the carousel holds", () => {
    const many = Array.from({ length: 30 }, (_, n) => dated(n + 1));
    expect(bestInCinemas("2026-12-23", [...many, ...many])).toHaveLength(HOME_CAROUSEL_SIZE);
    expect(new Set(bestInCinemas("2026-12-23", [dated(1), dated(1)]).map((film) => film.tmdbId)).size).toBe(1);
  });
});
