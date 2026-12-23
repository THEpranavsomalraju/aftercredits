import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ACCENT, FILMS_MAX_PAGES, FILMS_PAGE_SIZE, LOG_PICK_COUNT, SEARCH_DIRECTORS_MAX, TMDB_PAGE_SIZE } from "@/lib/config";
import { demoFilms } from "@/lib/demo/films";
import { filmQuerySchema } from "./query";
import { findFilms, getFilmChoices, nameMatches } from "./search";
import type { Film } from "./types";

// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

// The development films: one of them is TMDB's film 500, under an id of its own.
const ours: Film = { ...demoFilms[0], id: "pears", tmdbId: 500, title: "Nine Pears", director: "Ines Varga", accent: "#123456" };
const getDevFilms = vi.hoisted(() => vi.fn());
vi.mock("./dev", () => ({ getDevFilms }));

/** A made-up film, in the shape TMDB lists it. */
function listed(id: number, title = `Film ${id}`, votes = 0) {
  return { id, title, release_date: "2001-02-03", poster_path: `/${id}.jpg`, vote_count: votes, adult: false };
}

/** A full TMDB page of made-up films, numbered from `from`. */
function fullPage(from: number) {
  return Array.from({ length: TMDB_PAGE_SIZE }, (_, n) => listed(from + n));
}

/** What the made-up TMDB answers each address with. A test puts its own answers in. */
let answers: Record<string, (params: URLSearchParams) => unknown>;
const asked: URL[] = [];

const fetchMock = vi.fn(async (address: string) => {
  const url = new URL(address);
  asked.push(url);
  const answer = answers[url.pathname.replace("/3", "")];
  if (!answer) return new Response("{}", { status: 404 });
  const body = answer(url.searchParams);
  return body === "down" ? new Response("{}", { status: 401 }) : Response.json(body);
});

const query = (given: Record<string, string> = {}) => filmQuerySchema.parse(given);
const titles = (films: { title: string }[]) => films.map((film) => film.title);
const pathsAsked = () => asked.map((url) => url.pathname.replace("/3", ""));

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

describe("findFilms with no TMDB token", () => {
  beforeEach(() => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    getDevFilms.mockResolvedValue(demoFilms);
  });

  it("searches the demo films, and never calls TMDB", async () => {
    const found = await findFilms(query({ q: "motel" }), FILMS_PAGE_SIZE);
    expect(found).toMatchObject({ ok: true, total: 1, more: false, fromTmdb: false });
    expect(found.ok && titles(found.films)).toEqual(["Low Tide Motel"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gives one page at a time, and says when there are more", async () => {
    const found = await findFilms(query(), 5);
    expect(found).toMatchObject({ ok: true, total: demoFilms.length, more: true });
    expect(found.ok && found.films).toHaveLength(5);
  });

  it("sends no scores", async () => {
    const found = await findFilms(query(), FILMS_PAGE_SIZE);
    expect(found.ok && Object.keys(found.films[0]).sort()).toEqual(["accent", "director", "id", "poster", "title", "tmdbId", "year"]);
  });

  it("never shows the demo films on the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await findFilms(query(), FILMS_PAGE_SIZE)).toEqual({ ok: false });
    expect(await getFilmChoices()).toBeNull();
    expect(getDevFilms).not.toHaveBeenCalled();
  });

  it("offers the demo films' genres and runtimes, and can narrow a search", async () => {
    const choices = await getFilmChoices();
    expect(choices?.genres).toContainEqual({ value: "Horror", label: "Horror" });
    expect(choices).toMatchObject({ countries: [], languages: [], narrowsSearch: true });
  });
});

describe("findFilms searching TMDB", () => {
  it("finds a film by its title, known by its TMDB id", async () => {
    answers["/search/movie"] = () => ({ results: [listed(238, "The Godfather")] });
    const found = await findFilms(query({ q: "godfather" }), LOG_PICK_COUNT);

    expect(found).toEqual({
      ok: true,
      more: false,
      total: null,
      fromTmdb: true,
      films: [
        {
          id: "tmdb-238",
          tmdbId: 238,
          title: "The Godfather",
          year: 2001,
          director: "",
          accent: DEFAULT_ACCENT,
          poster: "https://image.tmdb.org/t/p/w500/238.jpg",
        },
      ],
    });
    expect(asked[0].searchParams.get("query")).toBe("godfather");
    expect(asked[0].searchParams.get("include_adult")).toBe("false");
  });

  it("gives a film that is also a development film that film's id, so it has one page", async () => {
    answers["/search/movie"] = () => ({ results: [listed(500, "Nine Pears"), listed(501)] });
    const found = await findFilms(query({ q: "pears" }), LOG_PICK_COUNT);
    expect(found.ok && found.films.map((film) => film.id)).toEqual(["pears", "tmdb-501"]);
    expect(found.ok && found.films[0]).toMatchObject({ director: "Ines Varga", accent: "#123456" });
  });

  it("uses no development film on the live site", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    answers["/search/movie"] = () => ({ results: [listed(500, "Nine Pears")] });
    const found = await findFilms(query({ q: "pears" }), LOG_PICK_COUNT);
    expect(found.ok && found.films.map((film) => film.id)).toEqual(["tmdb-500"]);
    expect(getDevFilms).not.toHaveBeenCalled();
  });

  it("puts a director's films first when they are better known than the first title", async () => {
    answers["/search/movie"] = () => ({ results: [listed(1, "Varga: A Portrait", 3)] });
    answers["/search/person"] = () => ({ results: [{ id: 7, name: "Ines Varga", known_for_department: "Directing" }] });
    answers["/person/7/movie_credits"] = () => ({
      crew: [
        { ...listed(2, "Salt Road", 40), job: "Director" },
        { ...listed(3, "The Long Field", 900), job: "Director" },
        { ...listed(4, "Written Only", 5000), job: "Writer" },
      ],
    });

    const found = await findFilms(query({ q: "varga" }), LOG_PICK_COUNT);
    expect(found.ok && titles(found.films)).toEqual(["The Long Field", "Salt Road", "Varga: A Portrait"]);
  });

  it("keeps the titles first when a film of that title is the better known", async () => {
    answers["/search/movie"] = () => ({ results: [listed(1, "Halogen", 2000), listed(2, "Halogen Nights", 10)] });
    answers["/search/person"] = () => ({ results: [{ id: 7, name: "Pia Halogen" }] });
    answers["/person/7/movie_credits"] = () => ({ crew: [{ ...listed(3, "Home Video", 1), job: "Director" }] });

    const found = await findFilms(query({ q: "halogen" }), LOG_PICK_COUNT);
    expect(found.ok && titles(found.films)).toEqual(["Halogen", "Halogen Nights", "Home Video"]);
  });

  it("only asks for the films of people whose name was typed, directors first", async () => {
    answers["/search/movie"] = () => ({ results: [] });
    answers["/search/person"] = () => ({
      results: [
        { id: 1, name: "Somebody Else" },
        { id: 2, name: "Tom Varga", known_for_department: "Acting" },
        { id: 3, name: "Ines Varga", known_for_department: "Directing" },
        { id: 4, name: "Ana Varga", known_for_department: "Directing" },
        { id: 5, name: "Bo Varga", known_for_department: "Directing" },
      ],
    });
    await findFilms(query({ q: "varga" }), LOG_PICK_COUNT);

    const people = pathsAsked().filter((path) => path.startsWith("/person/"));
    expect(people).toEqual(["/person/3/movie_credits", "/person/4/movie_credits"]);
    expect(people).toHaveLength(SEARCH_DIRECTORS_MAX);
  });

  it("does not look for a director after only a letter or two", async () => {
    answers["/search/movie"] = () => ({ results: [listed(1, "Up")] });
    await findFilms(query({ q: "up" }), LOG_PICK_COUNT);
    expect(pathsAsked()).toEqual(["/search/movie"]);
  });

  it("still shows the titles when the directors cannot be asked for", async () => {
    answers["/search/movie"] = () => ({ results: [listed(1, "Halogen")] });
    answers["/search/person"] = () => "down";
    const found = await findFilms(query({ q: "halogen" }), LOG_PICK_COUNT);
    expect(found.ok && titles(found.films)).toEqual(["Halogen"]);
  });

  it("leaves the filters and the sort out of a search", async () => {
    answers["/search/movie"] = () => ({ results: [listed(1, "Up")] });
    await findFilms(query({ q: "up", genre: "Drama", sort: "newest" }), LOG_PICK_COUNT);
    expect(pathsAsked()).toEqual(["/search/movie"]);
  });

  it("asks for as many TMDB pages as the page needs, and says when there are more", async () => {
    answers["/search/movie"] = (params) => ({ results: fullPage((Number(params.get("page")) - 1) * TMDB_PAGE_SIZE + 1) });

    const first = await findFilms(query({ q: "up" }), FILMS_PAGE_SIZE);
    expect(first).toMatchObject({ ok: true, more: true });
    expect(first.ok && first.films).toHaveLength(FILMS_PAGE_SIZE);

    asked.length = 0;
    const second = await findFilms(query({ q: "up", page: "2" }), FILMS_PAGE_SIZE);
    expect(second.ok && second.films).toHaveLength(FILMS_PAGE_SIZE * 2);
    expect(asked.map((url) => url.searchParams.get("page"))).toEqual(["1", "2", "3"]);
  });

  it("has no more to show after TMDB's last page", async () => {
    answers["/search/movie"] = (params) => ({ results: params.get("page") === "1" ? fullPage(1) : [listed(99)] });
    const found = await findFilms(query({ q: "up" }), FILMS_PAGE_SIZE);
    expect(found).toMatchObject({ ok: true, more: false });
    expect(found.ok && found.films).toHaveLength(TMDB_PAGE_SIZE + 1);
  });

  it("stops offering more at the last page the Films page goes to", async () => {
    answers["/search/movie"] = (params) => ({ results: fullPage((Number(params.get("page")) - 1) * TMDB_PAGE_SIZE + 1) });
    const found = await findFilms(query({ q: "up", page: String(FILMS_MAX_PAGES) }), LOG_PICK_COUNT);
    expect(found).toMatchObject({ ok: true, more: false });
  });

  it("shows a film once when TMDB lists it twice", async () => {
    answers["/search/movie"] = () => ({ results: [listed(1), listed(1), listed(2)] });
    const found = await findFilms(query({ q: "film" }), LOG_PICK_COUNT);
    expect(found.ok && found.films.map((film) => film.tmdbId)).toEqual([1, 2]);
  });

  it("says so, and shows no demo film, when TMDB is down", async () => {
    answers["/search/movie"] = () => "down";
    expect(await findFilms(query({ q: "halogen" }), LOG_PICK_COUNT)).toEqual({ ok: false });
  });
});

describe("findFilms with nothing typed or chosen", () => {
  it("is films in cinemas and films widely watched this week, in turn, then widely seen films", async () => {
    answers["/movie/now_playing"] = () => ({ results: [listed(1, "In Cinemas A"), listed(2, "Both"), listed(3, "In Cinemas B")] });
    answers["/trending/movie/week"] = () => ({ results: [listed(4, "Watched A"), listed(2, "Both")] });
    answers["/discover/movie"] = () => ({ results: [listed(5, "Seen By Many"), listed(1, "In Cinemas A")] });

    const found = await findFilms(query(), FILMS_PAGE_SIZE);
    expect(found.ok && titles(found.films)).toEqual(["In Cinemas A", "Watched A", "Both", "In Cinemas B", "Seen By Many"]);

    const widelySeen = asked.find((url) => url.pathname.endsWith("/discover/movie"));
    expect(widelySeen?.searchParams.get("sort_by")).toBe("vote_count.desc");
    expect(widelySeen?.searchParams.get("include_adult")).toBe("false");
  });

  it("leaves adult films out, though the weekly list cannot be asked to", async () => {
    answers["/movie/now_playing"] = () => ({ results: [] });
    answers["/trending/movie/week"] = () => ({ results: [{ ...listed(1), adult: true }, listed(2)] });
    answers["/discover/movie"] = () => ({ results: [] });
    const found = await findFilms(query(), FILMS_PAGE_SIZE);
    expect(found.ok && found.films.map((film) => film.tmdbId)).toEqual([2]);
  });

  it("says so when TMDB is down", async () => {
    answers["/movie/now_playing"] = () => "down";
    answers["/trending/movie/week"] = () => ({ results: [listed(1)] });
    expect(await findFilms(query(), FILMS_PAGE_SIZE)).toEqual({ ok: false });
  });
});

describe("findFilms with a filter or a sort", () => {
  beforeEach(() => {
    answers["/genre/movie/list"] = () => ({ genres: [{ id: 37, name: "Western" }] });
    answers["/configuration/countries"] = () => [{ iso_3166_1: "TW", english_name: "Taiwan" }];
    answers["/configuration/languages"] = () => [{ iso_639_1: "fa", english_name: "Persian" }];
    answers["/discover/movie"] = () => ({ results: [listed(1)] });
  });

  const browsed = () => asked.find((url) => url.pathname.endsWith("/discover/movie"))?.searchParams;

  it("asks TMDB for every film that fits, by TMDB's own ids and codes", async () => {
    await findFilms(query({ genre: "Western", country: "TW", language: "fa", runtime: "long" }), FILMS_PAGE_SIZE);
    expect(browsed()?.get("with_genres")).toBe("37");
    expect(browsed()?.get("with_origin_country")).toBe("TW");
    expect(browsed()?.get("with_original_language")).toBe("fa");
    expect(browsed()?.has("with_runtime.gte")).toBe(true);
    expect(browsed()?.get("sort_by")).toBe("popularity.desc");
  });

  it("ignores a genre, country or language TMDB does not have", async () => {
    await findFilms(query({ genre: "Nonsense", country: "ZZ", language: "zz", runtime: "short" }), FILMS_PAGE_SIZE);
    for (const name of ["with_genres", "with_origin_country", "with_original_language"]) expect(browsed()?.has(name)).toBe(false);
  });

  it("sorts every film on TMDB when only a sort is chosen", async () => {
    await findFilms(query({ sort: "everyone" }), FILMS_PAGE_SIZE);
    expect(browsed()?.get("sort_by")).toBe("vote_average.desc");
    expect(pathsAsked()).not.toContain("/movie/now_playing");
  });

  it("offers TMDB's genres, countries, languages and every runtime, and cannot narrow a search", async () => {
    expect(await getFilmChoices()).toEqual({
      genres: [{ value: "Western", label: "Western" }],
      countries: [{ value: "TW", label: "Taiwan" }],
      languages: [{ value: "fa", label: "Persian" }],
      runtimes: ["short", "feature", "long"],
      narrowsSearch: false,
    });
  });

  it("offers no choices when TMDB is down", async () => {
    answers["/genre/movie/list"] = () => "down";
    expect(await getFilmChoices()).toBeNull();
  });
});

describe("nameMatches", () => {
  it("is true when every word typed starts a different word of the name", () => {
    expect(nameMatches("tark", "Andrei Tarkovsky")).toBe(true);
    expect(nameMatches("andrei tarkovsky", "Andrei Tarkovsky")).toBe(true);
    expect(nameMatches("varda agnes", "Agnès Varda")).toBe(true);
  });

  it("is false when a word typed is not in the name, or is needed twice", () => {
    expect(nameMatches("scott pilgrim", "Ridley Scott")).toBe(false);
    expect(nameMatches("yi yi", "Lu Yi")).toBe(false);
    expect(nameMatches("stalker", "Andrei Tarkovsky")).toBe(false);
  });
});
