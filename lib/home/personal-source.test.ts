import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILMS_DIRECTOR_CHECKED, HOME_CAROUSEL_SIZE, HOME_MOST_WATCHED_MIN_PEOPLE, HOME_FRIENDS_SHOWN, PERSONAL_FEATURE_MIN_MINUTES, PERSONAL_FILMS_CHECKED, PERSONAL_LAYER_MIN_FILMS, PERSONAL_ONE_LEFT_TRIED, PERSONAL_PEOPLE_TRIED, PERSONAL_ROW_SIZE, PERSONAL_YEARS_MIN_VOTES } from "@/lib/config";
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
  return { key: `tmdb:${tmdbId}`, tmdbId, title: `Logged ${tmdbId}`, year: 1990 + (made % 3) * 10, rating: 3, finished: true, language: "", directors: [], shotBy: [], ...more };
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
let discovered: URLSearchParams[];

beforeEach(() => {
  asked = [];
  discovered = [];
  answers = {
    // Reyes directed the two films in the log and eight more features. TMDB also credits her with a commercial
    // (19), one part of a film by three directors (20) and a cut of that part under an hour long (10).
    [`/person/${DIRECTOR.id}/movie_credits`]: () => ({ crew: [1, 2, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 10].map((id) => ({ ...inList(id, { release_date: `${2000 + id}-01-01` }), job: "Director" })) }),
    // Sato shot the film in the log, four more, and directed one, which is not a film they shot.
    [`/person/${SHOT_BY.id}/movie_credits`]: () => ({
      crew: [...[1, 21, 22, 23, 24, 25].map((id) => ({ ...inList(id), job: "Director of Photography" })), { ...inList(29), job: "Director" }],
    }),
    // Vidal made three features and a short.
    [`/person/${NEARLY_DONE.id}/movie_credits`]: () => ({ crew: [301, 302, 303, 304].map((id) => ({ ...inList(id), job: "Director" })) }),
    // The best rated films of some years, as TMDB orders them. Asked for one language, it gives that language's own.
    "/discover/movie": (params) => {
      discovered.push(params);
      const language = params.get("with_original_language");
      if (language === "ko") return { results: [inList(1, { release_date: "2011-01-01" }), ...[401, 402, 403, 404, 405].map((id) => inList(id, { release_date: "2012-03-01" }))] };
      if (language === "fr") return { results: [411, 412, 413, 414, 415].map((id) => inList(id, { release_date: "2012-03-01" })) };
      if (language === "is") return { results: [421, 422].map((id) => inList(id, { release_date: "2012-03-01" })) };
      return { results: [inList(1, { release_date: "2011-01-01" }), ...Array.from({ length: 12 }, (_, at) => inList(40 + at, { release_date: "2012-03-01", vote_average: 9 - at / 10 }))] };
    },
    "/movie/": (_params, path) => {
      const id = Number(path.split("/")[2]);
      if (id >= 301 && id <= 304) {
        return madeUpTmdbFilm(id, { title: `Vidal ${id}`, runtime: id === 304 ? 12 : 95, release_date: "2015-01-01", credits: { crew: [{ id: NEARLY_DONE.id, job: "Director", name: NEARLY_DONE.name }] } });
      }
      const reyes = { crew: [{ id: DIRECTOR.id, job: "Director", name: DIRECTOR.name }] };
      if (id === 19) return madeUpTmdbFilm(id, { runtime: 9, credits: reyes });
      if (id === 10) return madeUpTmdbFilm(id, { runtime: PERSONAL_FEATURE_MIN_MINUTES - 4, credits: reyes });
      if (id === 20) return madeUpTmdbFilm(id, { runtime: 110, credits: { crew: [...reyes.crew, { id: 801, job: "Director", name: "Second" }, { id: 802, job: "Director", name: "Third" }] } });
      if (id >= 11 && id <= 18) return madeUpTmdbFilm(id, { runtime: 100, credits: reyes });
      // Sato shot 24, which is a film of parts by three directors.
      if (id === 24) return madeUpTmdbFilm(id, { runtime: 100, credits: { crew: [801, 802, 803].map((director) => ({ id: director, job: "Director", name: `Director ${director}` })) } });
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
    // Never the commercial, the film of parts by three directors, or the cut under an hour.
    expect(directed.map((film) => film.tmdbId).filter((id) => [10, 19, 20].includes(id!))).toEqual([]);
    // The same for a cinematographer: 24 is a film of parts by three directors.
    expect(of(layers, "shot-by")?.films.map((film) => film.tmdbId)).toEqual([21, 22, 23, 25]);
    expect(of(layers, "bill")?.films.map((film) => film.tmdbId)).toEqual([BILL.films[1].id]);
    expect(of(layers, "one-left")?.films.map((film) => film.tmdbId)).toEqual([303]);
    // Only the canon films from before the oldest film in the log, which is from 1961.
    expect(of(layers, "older")?.films.map((film) => film.tmdbId)).toEqual([80, 81, 82]);
  });

  it("leaves out of every layer a film the page already shows above them", async () => {
    const layers = await getPersonalLayers(TESS, NOW, ["tmdb:21", "tmdb:303"]);
    expect(of(layers, "shot-by")?.films.map((film) => film.tmdbId)).toEqual([22, 23, 25]);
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

  it("leaves a director’s row out when too few of their films stand alone, and asks about nobody after the first with a row", async () => {
    // Reyes with two features, a commercial and a part of an anthology: two is under a row.
    answers[`/person/${DIRECTOR.id}/movie_credits`] = () => ({ crew: [1, 2, 11, 12, 19, 20].map((id) => ({ ...inList(id), job: "Director" })) });
    expect(PERSONAL_LAYER_MIN_FILMS).toBeGreaterThan(2);
    expect(of(await getPersonalLayers(TESS, NOW), "director")).toBeUndefined();

    // Two cinematographers with evidence, and each has a row: only the films of the day's first are asked about.
    const second = { id: 77, name: "Bea Lund" };
    answers[`/person/${SHOT_BY.id}/movie_credits`] = () => ({ crew: [21, 22, 23, 25].map((id) => ({ ...inList(id), job: "Director of Photography" })) });
    answers[`/person/${second.id}/movie_credits`] = () => ({ crew: [31, 32, 33, 34].map((id) => ({ ...inList(id), job: "Director of Photography" })) });
    saved.readMyLog.mockResolvedValue([logged(1, { rating: 5, shotBy: [SHOT_BY] }), logged(2, { rating: 5, shotBy: [second] })]);
    asked = [];
    const row = of(await getPersonalLayers(TESS, NOW), "shot-by")!;
    const lookedUp = (ids: number[]) => asked.filter((path) => ids.some((id) => path === `/movie/${id}`)).length;
    expect([lookedUp([21, 22, 23, 25]), lookedUp([31, 32, 33, 34])]).toEqual(row.person?.id === SHOT_BY.id ? [4, 0] : [0, 4]);
    expect(PERSONAL_FILMS_CHECKED).toBeGreaterThanOrEqual(PERSONAL_ROW_SIZE);
  });

  it("draws the years from the best rated films in the languages of the person’s own films of those years, each language in turn", async () => {
    saved.readMyLog.mockResolvedValue([
      logged(1, { year: 2011, rating: 4, language: "Korean" }),
      logged(2, { year: 2012, rating: 4, language: "Korean" }),
      logged(3, { year: 2013, rating: 5, language: "French" }),
      logged(4, { year: 2013, rating: 2, language: "" }),
      logged(5, { year: 1985, language: "Japanese" }),
    ]);
    const years = of(await getPersonalLayers(TESS, NOW), "years")!;
    expect(years.heading).toBe("2011 to 2013");
    // Korean first, with two films to French's one. Japanese is not a language of these years. Film 1 is in the log.
    expect(discovered.map((params) => params.get("with_original_language"))).toEqual(["ko", "fr"]);
    for (const params of discovered) {
      expect(params.get("sort_by")).toBe("vote_average.desc");
      expect(params.get("vote_count.gte")).toBe(String(PERSONAL_YEARS_MIN_VOTES));
      expect(params.get("with_runtime.gte")).toBe(String(PERSONAL_FEATURE_MIN_MINUTES));
      expect(params.get("include_adult")).toBe("false");
    }
    expect(years.total).toBe(10);
    expect([...years.films.map((film) => film.tmdbId)].sort()).toEqual([401, 402, 403, 404, 411, 412, 413].sort());
  });

  it("fills the years from every language when the person’s languages give less than a row, and when none is known", async () => {
    saved.readMyLog.mockResolvedValue([logged(2, { year: 2012, language: "Icelandic" }), logged(3, { year: 2013, language: "Icelandic" }), logged(5, { year: 2013 })]);
    const years = of(await getPersonalLayers(TESS, NOW), "years")!;
    expect(discovered.map((params) => params.get("with_original_language"))).toEqual(["is", null]);
    // The two Icelandic films lead the list the row turns over through, and the best of any language come after.
    expect(years.total).toBe(2 + 13);

    discovered = [];
    saved.readMyLog.mockResolvedValue([logged(2, { year: 2012 }), logged(3, { year: 2013 })]);
    await getPersonalLayers(TESS, NOW);
    expect(discovered.map((params) => params.get("with_original_language"))).toEqual([null]);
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
