import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILMS_DIRECTOR_CHECKED, HOME_CAROUSEL_SIZE, HOME_MOST_WATCHED_MIN_PEOPLE, HOME_FRIENDS_SHOWN, PERSONAL_LAYER_MIN_FILMS, PERSONAL_ONE_LEFT_TRIED, PERSONAL_PEOPLE_TRIED, PERSONAL_ROW_SIZE } from "@/lib/config";
import { DOUBLE_BILLS } from "@/lib/films/programme-pools";
import type { ListedFilm } from "@/lib/films/types";
import { madeUpTmdbFilm } from "@/lib/tmdb/test-tmdb";
import { LAYER_ORDER, type LoggedFilm } from "./personal";
import { latelyFor } from "@/lib/people/lately";
import { reviewsByFollowed } from "@/lib/reviews/saved";
import { getFollowedOnHome, getHomeCarousel, getPersonalLayers, type PersonalLayer } from "./personal-source";

// A person's own home page (#345) put together: their log from a made-up database, and films from a made-up TMDB.
// Nothing here reaches the real one. Every person and film is made up, except the double bill, which is one of
// the bills kept by hand, because the layer is drawn from that list.

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {}, io: async () => {} }));
vi.mock("@/lib/films/dev", () => ({ getDevFilms: async () => [] }));

const saved = vi.hoisted(() => ({
  readMyLog: vi.fn(),
  listSavedFilms: vi.fn(),
  savedFilmsCreditedTo: vi.fn(),
  savedFilmsOfYears: vi.fn(),
  savedBillFilms: vi.fn(),
  mostWatchedFilms: vi.fn(),
  keptByHand: vi.fn(),
}));
vi.mock("./personal-saved", () => ({
  readMyLog: saved.readMyLog,
  savedFilmsCreditedTo: saved.savedFilmsCreditedTo,
  savedFilmsOfYears: saved.savedFilmsOfYears,
  savedBillFilms: saved.savedBillFilms,
  mostWatchedFilms: saved.mostWatchedFilms,
}));
vi.mock("@/lib/saved/database", () => ({ listSavedFilms: saved.listSavedFilms }));
vi.mock("./seen-source", () => ({ keptByHand: saved.keptByHand }));
vi.mock("@/lib/people/lately", () => ({ latelyFor: vi.fn() }));
vi.mock("@/lib/reviews/saved", () => ({ reviewsByFollowed: vi.fn(), reviewsWrittenLately: vi.fn() }));

const TESS = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-23T10:00:00Z");
const NEXT_DAY = new Date("2026-12-24T10:00:00Z");

const DIRECTOR = { id: 71, name: "Ana Reyes" };
const SHOT_BY = { id: 72, name: "Jun Sato" };
const NEARLY_DONE = { id: 73, name: "Ines Vidal" };
const BILL = DOUBLE_BILLS[1];

const listedFilm = (tmdbId: number, year = 2000): ListedFilm => ({ id: `tmdb-${tmdbId}`, tmdbId, title: `Film ${tmdbId}`, year, director: "", accent: "#000000" });

let made = 0;
function logged(tmdbId: number, more: Partial<LoggedFilm> = {}): LoggedFilm {
  made++;
  return { key: `tmdb:${tmdbId}`, tmdbId, title: `Logged ${tmdbId}`, year: 1990 + (made % 3) * 10, rating: 3, finished: true, directors: [], shotBy: [], ...more };
}

/** A log that every layer can be drawn from. */
const LOG: LoggedFilm[] = [
  logged(1, { title: "Glass Harbour", rating: 5, year: 2011, directors: [DIRECTOR], shotBy: [SHOT_BY] }),
  logged(2, { title: "Orchard Road", rating: 4.5, year: 2012, directors: [DIRECTOR] }),
  logged(BILL.films[0].id, { title: BILL.films[0].title, rating: 4.5, year: BILL.films[0].year }),
  // Two of Vidal's three features, at ratings nobody would call liking.
  logged(301, { title: "First of Three", rating: 2.5, year: 2013, directors: [NEARLY_DONE] }),
  logged(302, { title: "Second of Three", rating: 3, year: 2013, directors: [NEARLY_DONE] }),
  logged(5, { year: 1985 }),
];

/** A film in the shape a TMDB list gives it. */
const inList = (id: number, more: Record<string, unknown> = {}) => ({ id, title: `Film ${id}`, release_date: "2005-05-01", poster_path: `/${id}.jpg`, vote_count: 500, vote_average: 7, adult: false, ...more });

let answers: Record<string, (params: URLSearchParams, path: string) => unknown>;
let asked: string[];

beforeEach(() => {
  asked = [];
  answers = {
    // Reyes directed the two films in the log and eight more.
    [`/person/${DIRECTOR.id}/movie_credits`]: () => ({ crew: [1, 2, 11, 12, 13, 14, 15, 16, 17, 18].map((id) => ({ ...inList(id, { release_date: `${2000 + id}-01-01` }), job: "Director" })) }),
    // Sato shot the film in the log, four more, and directed one, which is not a film they shot.
    [`/person/${SHOT_BY.id}/movie_credits`]: () => ({
      crew: [...[1, 21, 22, 23, 24].map((id) => ({ ...inList(id), job: "Director of Photography" })), { ...inList(29), job: "Director" }],
    }),
    // Vidal made three features and a short.
    [`/person/${NEARLY_DONE.id}/movie_credits`]: () => ({ crew: [301, 302, 303, 304].map((id) => ({ ...inList(id), job: "Director" })) }),
    "/discover/movie": () => ({ results: [...Array.from({ length: 12 }, (_, at) => inList(40 + at, { release_date: "2012-03-01", vote_average: 9 - at / 10 })), inList(1, { release_date: "2011-01-01" })] }),
    "/movie/": (_params, path) => {
      const id = Number(path.split("/")[2]);
      if (id >= 301 && id <= 304) {
        return madeUpTmdbFilm(id, { title: `Vidal ${id}`, runtime: id === 304 ? 12 : 95, release_date: "2015-01-01", credits: { crew: [{ id: NEARLY_DONE.id, job: "Director", name: NEARLY_DONE.name }] } });
      }
      return madeUpTmdbFilm(id, { runtime: 100 });
    },
  };
  saved.readMyLog.mockResolvedValue(LOG);
  saved.listSavedFilms.mockResolvedValue([61, 62, 63, 1].map((tmdbId) => ({ filmId: `tmdb-${tmdbId}`, tmdbId, title: `Saved ${tmdbId}`, year: 1999, inCatalogue: true, savedAt: "2026-12-01T10:00:00.000Z" })));
  saved.savedFilmsCreditedTo.mockResolvedValue([]);
  saved.savedFilmsOfYears.mockResolvedValue([]);
  saved.savedBillFilms.mockResolvedValue(new Map());
  saved.mostWatchedFilms.mockResolvedValue([]);
  saved.keptByHand.mockResolvedValue([listedFilm(80, 1940), listedFilm(81, 1950), listedFilm(82, 1960), listedFilm(83, 1970), listedFilm(84, 1985), listedFilm(85, 1999)]);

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
      return body === undefined ? new Response("{}", { status: 401 }) : Response.json(body);
    }),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const kinds = (layers: PersonalLayer[]) => layers.map((layer) => layer.kind);
const of = <Kind extends PersonalLayer["kind"]>(layers: PersonalLayer[], kind: Kind) => layers.find((layer): layer is Extract<PersonalLayer, { kind: Kind }> => layer.kind === kind);
const shownIds = (layers: PersonalLayer[]) => layers.flatMap((layer) => layer.films.map((film) => film.tmdbId));

describe("getPersonalLayers", () => {
  it("gives every layer the log can make, in the page’s order, each with a line that is true of the log", async () => {
    const layers = await getPersonalLayers(TESS, NOW);
    expect(kinds(layers)).toEqual([...LAYER_ORDER]);

    expect(of(layers, "want")).toMatchObject({ heading: "Want to watch", why: "3 films" });
    expect(of(layers, "director")).toMatchObject({ heading: "More from Ana Reyes", why: "You gave Glass Harbour five stars and Orchard Road four and a half.", person: DIRECTOR });
    expect(of(layers, "shot-by")).toMatchObject({ heading: "Shot by Jun Sato", why: "You gave Glass Harbour five stars.", person: SHOT_BY });
    expect(of(layers, "bill")).toMatchObject({ line: BILL.line, seen: 0, rating: 4.5, minutes: 200 });
    expect(of(layers, "years")).toMatchObject({ heading: "2011 to 2013", why: "Four of your six films are from these three years." });
    expect(of(layers, "one-left")).toMatchObject({ heading: "One left, Ines Vidal", why: "You’ve logged two of the three features.", person: NEARLY_DONE, runtime: 95 });
    expect(of(layers, "older")).toMatchObject({ heading: "Older than your log", why: "Nothing you’ve logged is from before 1961." });
  });

  it("never puts forward a film in the log, and shows a film once", async () => {
    const layers = await getPersonalLayers(TESS, NOW);
    const shown = shownIds(layers);
    for (const film of LOG) expect(shown).not.toContain(film.tmdbId);
    expect(new Set(shown).size).toBe(shown.length);

    // What each one holds: the director's other films in order of year, the unseen half of the bill, the one feature left.
    expect(of(layers, "want")?.films.map((film) => film.tmdbId)).toEqual([61, 62, 63]);
    const directed = of(layers, "director")!.films;
    expect(directed).toHaveLength(PERSONAL_ROW_SIZE);
    expect(directed.map((film) => film.year)).toEqual([...directed.map((film) => film.year)].sort((a, b) => a - b));
    expect(of(layers, "shot-by")?.films.map((film) => film.tmdbId)).toEqual([21, 22, 23, 24]);
    expect(of(layers, "bill")?.films.map((film) => film.tmdbId)).toEqual([BILL.films[1].id]);
    expect(of(layers, "one-left")?.films.map((film) => film.tmdbId)).toEqual([303]);
    // Only the canon films from before the oldest film in the log, which is from 1961.
    expect(of(layers, "older")?.films.map((film) => film.tmdbId)).toEqual([80, 81, 82]);
  });

  it("leaves out of every layer a film the page already shows above them", async () => {
    const layers = await getPersonalLayers(TESS, NOW, ["tmdb:21", "tmdb:303"]);
    expect(of(layers, "shot-by")?.films.map((film) => film.tmdbId)).toEqual([22, 23, 24]);
    expect(of(layers, "one-left")).toBeUndefined();
  });

  it("is the same page twice on one day, and turns a long row over the next day without moving a layer", async () => {
    const today = await getPersonalLayers(TESS, NOW);
    expect(await getPersonalLayers(TESS, NOW)).toEqual(today);
    const tomorrow = await getPersonalLayers(TESS, NEXT_DAY);
    expect(kinds(tomorrow)).toEqual(kinds(today));
    // Reyes has eight films to show and a row holds seven: a day later it is a different seven.
    expect(of(tomorrow, "director")?.films).not.toEqual(of(today, "director")?.films);
    expect(of(tomorrow, "director")?.heading).toBe("More from Ana Reyes");
  });

  it("tries no more directors and cinematographers than lib/config.ts allows", async () => {
    const crowd = Array.from({ length: PERSONAL_PEOPLE_TRIED + 4 }, (_, at) => ({ id: 500 + at, name: `Director ${at}` }));
    saved.readMyLog.mockResolvedValue(crowd.map((director, at) => logged(700 + at, { rating: 5, directors: [director], shotBy: [{ id: 600 + at, name: `Shooter ${at}` }] })));
    await getPersonalLayers(TESS, NOW);
    const people = asked.filter((path) => path.startsWith("/person/"));
    // Each director is asked for once as a director and, for the first few, once more for "One left".
    expect(new Set(people.filter((path) => Number(path.split("/")[2]) >= 600)).size).toBe(PERSONAL_PEOPLE_TRIED);
    expect(new Set(people.filter((path) => Number(path.split("/")[2]) < 600)).size).toBeLessThanOrEqual(PERSONAL_PEOPLE_TRIED + PERSONAL_ONE_LEFT_TRIED);
  });

  it("does not look up a director with more films than can be checked, so “One left” is only said when every film was read", async () => {
    answers[`/person/${NEARLY_DONE.id}/movie_credits`] = () => ({ crew: Array.from({ length: FILMS_DIRECTOR_CHECKED + 1 }, (_, at) => ({ ...inList(301 + at), job: "Director" })) });
    const layers = await getPersonalLayers(TESS, NOW);
    expect(of(layers, "one-left")).toBeUndefined();
    expect(asked.filter((path) => path === "/movie/303")).toEqual([]);
  });

  it("with no TMDB token asks TMDB nothing and still draws what the database has", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    saved.savedFilmsCreditedTo.mockImplementation(async (personId: number, role: string) => (personId === DIRECTOR.id && role === "director" ? [listedFilm(1), listedFilm(11), listedFilm(12), listedFilm(13)] : []));
    saved.savedBillFilms.mockResolvedValue(new Map([[BILL.films[1].id, { ...listedFilm(BILL.films[1].id, BILL.films[1].year), director: "Somebody", runtime: 99 }]]));

    const layers = await getPersonalLayers(TESS, NOW);
    expect(asked).toEqual([]);
    expect(kinds(layers)).toEqual(["want", "director", "bill", "older"]);
    expect(of(layers, "director")).toMatchObject({ why: "You gave Glass Harbour five stars and Orchard Road four and a half." });
    expect(of(layers, "director")?.films.map((film) => film.tmdbId)).toEqual([11, 12, 13]);
    // The half our database has not got is drawn from what the bill was written with: a title and a year, and no running time.
    expect(of(layers, "bill")).toMatchObject({ minutes: 0, pair: [{ title: BILL.films[0].title, year: BILL.films[0].year }, { director: "Somebody", runtime: 99 }] });
  });

  it("when TMDB fails leaves out the layers that need it, and the rest stand", async () => {
    answers = {};
    const layers = await getPersonalLayers(TESS, NOW);
    expect(kinds(layers)).toEqual(["want", "bill", "older"]);
    expect(of(layers, "bill")?.line).toBe(BILL.line);
  });

  it("leaves a thin row out and keeps a page of two layers", async () => {
    saved.readMyLog.mockResolvedValue([logged(900, { year: 1961 }), logged(901, { year: 1975 })]);
    saved.listSavedFilms.mockResolvedValue([61, 62].map((tmdbId) => ({ filmId: `tmdb-${tmdbId}`, tmdbId, title: `Saved ${tmdbId}`, year: 1999, inCatalogue: true, savedAt: "2026-12-01T10:00:00.000Z" })));
    expect(PERSONAL_LAYER_MIN_FILMS).toBeGreaterThan(2);
    // Two saved films are too few for a row, and so are two older films. Nothing in this log is evidence for a person or a run of years.
    saved.keptByHand.mockResolvedValue([listedFilm(81, 1930), listedFilm(82, 1940), listedFilm(84, 1985)]);
    expect(kinds(await getPersonalLayers(TESS, NOW))).toEqual([]);
    saved.keptByHand.mockResolvedValue([listedFilm(81, 1930), listedFilm(82, 1940), listedFilm(83, 1950)]);
    saved.listSavedFilms.mockResolvedValue([61, 62, 63].map((tmdbId) => ({ filmId: `tmdb-${tmdbId}`, tmdbId, title: `Saved ${tmdbId}`, year: 1999, inCatalogue: true, savedAt: "2026-12-01T10:00:00.000Z" })));
    expect(kinds(await getPersonalLayers(TESS, NOW))).toEqual(["want", "older"]);
  });

  it("gives no layers, and does not fail, when the log cannot be read", async () => {
    saved.readMyLog.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.7:5432"));
    expect(await getPersonalLayers(TESS, NOW)).toEqual([]);
  });
});

describe("getHomeCarousel", () => {
  const watched = (people: number) => Array.from({ length: HOME_CAROUSEL_SIZE }, (_, at) => ({ film: { ...listedFilm(100 + at), director: "Ana Reyes" }, people }));

  it("shows the list kept by hand, and counts its films in the heading, until enough people have logged", async () => {
    saved.mostWatchedFilms.mockResolvedValue(watched(HOME_MOST_WATCHED_MIN_PEOPLE - 1));
    const carousel = await getHomeCarousel(NOW);
    expect(carousel).toMatchObject({ heading: "Seven for today", mostWatched: false });
    expect(carousel?.films).toHaveLength(HOME_CAROUSEL_SIZE);
    expect(carousel?.films.every((film) => film.people === undefined && !("tmdbRating" in film))).toBe(true);
  });

  it("shows the most watched films with how many people logged each, once there are enough", async () => {
    saved.mostWatchedFilms.mockResolvedValue(watched(HOME_MOST_WATCHED_MIN_PEOPLE));
    const carousel = await getHomeCarousel(NOW);
    expect(carousel).toMatchObject({ heading: "Most watched this week", mostWatched: true });
    expect(carousel?.films.map((film) => film.people)).toEqual(Array(HOME_CAROUSEL_SIZE).fill(HOME_MOST_WATCHED_MIN_PEOPLE));
    // It needed nothing from TMDB.
    expect(asked).toEqual([]);
  });

  it("is nothing with no TMDB token and too few logs, and stands on the list kept by hand when the count cannot be read", async () => {
    saved.mostWatchedFilms.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.7:5432"));
    expect((await getHomeCarousel(NOW))?.mostWatched).toBe(false);
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await getHomeCarousel(NOW)).toBeNull();
  });
});

describe("getFollowedOnHome", () => {
  const watch = (id: string, tmdbId: number) => ({ id, film: { id: `tmdb-${tmdbId}`, tmdbId } });

  it("shows a film two followed people watched once, under whoever watched it last, and no more than a row", async () => {
    const many = Array.from({ length: HOME_FRIENDS_SHOWN + 2 }, (_, at) => watch(`w${at}`, 500 + at));
    vi.mocked(latelyFor).mockResolvedValue({ watches: [watch("first", 500), ...many], next: null } as never);
    vi.mocked(reviewsByFollowed).mockResolvedValue([]);
    const { watches } = await getFollowedOnHome(TESS);
    expect(watches.map((one) => one.id)).toEqual(["first", ...many.slice(1, HOME_FRIENDS_SHOWN).map((one) => one.id)]);
  });

  it("is empty, and does not fail, when the database does not answer", async () => {
    vi.mocked(latelyFor).mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.7:5432"));
    vi.mocked(reviewsByFollowed).mockResolvedValue([]);
    expect(await getFollowedOnHome(TESS)).toEqual({ watches: [], reviews: [] });
  });
});
