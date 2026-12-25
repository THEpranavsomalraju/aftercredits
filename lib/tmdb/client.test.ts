import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILM_CAST_SHOWN, FILM_CREW_PER_ROLE, TMDB_MAX_ATTEMPTS, TMDB_RETRY_WAIT_MS, TMDB_TIMEOUT_MS } from "@/lib/config";
import { crewWith, fetchTmdbFilm, fetchTmdbRating, isNotOnTmdb, languageName, tmdbGet, tmdbImageUrl, toTmdbFilm, toTmdbRating } from "./client";

// A TMDB film answer, cut down to the parts we read. The film is made up.
const answer = {
  id: 101,
  title: "A Quiet Orbit",
  release_date: "2019-03-08",
  runtime: 164,
  overview: "The last engineer on a repair station keeps answering calls.",
  genres: [
    { id: 878, name: "Science Fiction" },
    { id: 18, name: "Drama" },
  ],
  poster_path: "/poster.jpg",
  backdrop_path: "/backdrop.jpg",
  credits: {
    crew: [
      { id: 90, job: "Producer", name: "Someone Else" },
      { id: 10, job: "Director", name: "Ines Valdarno" },
    ],
  },
};

afterEach(() => vi.unstubAllGlobals());

describe("toTmdbFilm", () => {
  it("picks out the title, year, runtime, first genre, synopsis, director, and image paths", () => {
    expect(toTmdbFilm(answer)).toEqual({
      tmdbId: 101,
      adult: false,
      title: "A Quiet Orbit",
      year: 2019,
      releaseDate: "2019-03-08",
      runtime: 164,
      genre: "Science Fiction",
      genres: ["Science Fiction", "Drama"],
      synopsis: "The last engineer on a repair station keeps answering calls.",
      director: "Ines Valdarno",
      directors: [{ id: 10, name: "Ines Valdarno" }],
      posterPath: "/poster.jpg",
      backdropPath: "/backdrop.jpg",
      wikidataId: "",
      details: {
        cinematography: [],
        editing: [],
        music: [],
        writing: [],
        cast: [],
        countries: [],
        language: "",
        originalTitle: "",
      },
    });
  });

  it("joins two directors", () => {
    const crew = [
      { id: 11, job: "Director", name: "Ann" },
      { id: 12, job: "Director", name: "Bo" },
    ];
    const film = toTmdbFilm({ ...answer, credits: { crew } });
    expect(film.director).toBe("Ann and Bo");
    expect(film.directors).toEqual([
      { id: 11, name: "Ann" },
      { id: 12, name: "Bo" },
    ]);
  });

  it("copes with a film that has no images, runtime, genre, or director", () => {
    const bare = { ...answer, runtime: null, genres: [], poster_path: null, backdrop_path: null, credits: { crew: [] } };
    expect(toTmdbFilm(bare)).toMatchObject({ runtime: 0, genre: "", director: "", posterPath: null, backdropPath: null });
  });

  it("throws when the answer is not a film", () => {
    expect(() => toTmdbFilm({ success: false, status_message: "Invalid id" })).toThrow();
    expect(() => toTmdbFilm({ ...answer, release_date: "" })).toThrow();
  });
});

// Enough made-up people to go past any cap: "Person 1", "Person 2", ...
function people(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `Person ${index + 1}`);
}

describe("toTmdbFilm details", () => {
  const detailsOf = (extra: object) => toTmdbFilm({ ...answer, ...extra }).details;
  const namesOf = (crew: { name: string }[]) => crew.map((person) => person.name);

  it("picks the crew for each role by their job", () => {
    const crew = [
      { id: 10, job: "Director", name: "Ines Valdarno" },
      { id: 1, job: "Director of Photography", name: "Ann Lens" },
      { id: 91, job: "Second Unit Director of Photography", name: "Not Her" },
      { id: 2, job: "Editor", name: "Bo Cutter" },
      { id: 92, job: "Assistant Editor", name: "Not Him" },
      { id: 3, job: "Original Music Composer", name: "Cy Note" },
      { id: 5, job: "Screenplay", name: "Ed Page" },
    ];
    expect(detailsOf({ credits: { crew } })).toMatchObject({
      cinematography: [{ id: 1, name: "Ann Lens" }],
      editing: [{ id: 2, name: "Bo Cutter" }],
      music: [{ id: 3, name: "Cy Note" }],
      writing: [{ id: 5, name: "Ed Page" }],
    });
  });

  it("lists screenplay writers before story writers, and a person who did both only once", () => {
    const crew = [
      { id: 6, job: "Story", name: "Flo Idea" },
      { id: 5, job: "Story", name: "Ed Page" },
      { id: 7, job: "Writer", name: "Gus Draft" },
      { id: 5, job: "Screenplay", name: "Ed Page" },
    ];
    expect(namesOf(detailsOf({ credits: { crew } }).writing)).toEqual(["Ed Page", "Gus Draft", "Flo Idea"]);
  });

  it("uses a plain Music credit only when no composer is credited", () => {
    const music = { id: 8, job: "Music", name: "Old Score" };
    const composer = { id: 3, job: "Original Music Composer", name: "Cy Note" };
    expect(namesOf(detailsOf({ credits: { crew: [music] } }).music)).toEqual(["Old Score"]);
    expect(namesOf(detailsOf({ credits: { crew: [music, composer] } }).music)).toEqual(["Cy Note"]);
  });

  it("keeps no more names per role than the cap", () => {
    const crew = people(FILM_CREW_PER_ROLE + 2).map((name, id) => ({ id, job: "Editor", name }));
    expect(namesOf(detailsOf({ credits: { crew } }).editing)).toEqual(people(FILM_CREW_PER_ROLE));
  });

  it("takes the top-billed cast by billing order, up to the cap", () => {
    const names = people(FILM_CAST_SHOWN + 2);
    // Last billed first, to show the order number decides and not the position in the list.
    const cast = names.map((name, order) => ({ id: 100 + order, name, order })).reverse();
    expect(namesOf(detailsOf({ credits: { crew: [], cast } }).cast)).toEqual(people(FILM_CAST_SHOWN));
  });

  it("makes each of the cast a person: their id, their name, who they play and the path of their photo", () => {
    const cast = [
      { id: 20, name: "Flo Lead", order: 0, character: "The Engineer", profile_path: "/flo.jpg" },
      { id: 21, name: "Gus Second", order: 1, character: "The Voice", profile_path: null },
      // TMDB sometimes sends no character and no photo at all.
      { id: 22, name: "Hal Third", order: 2 },
    ];
    expect(detailsOf({ credits: { crew: [], cast } }).cast).toEqual([
      { id: 20, name: "Flo Lead", character: "The Engineer", photoPath: "/flo.jpg" },
      { id: 21, name: "Gus Second", character: "The Voice" },
      { id: 22, name: "Hal Third", character: "" },
    ]);
  });

  it("reads a photo path it cannot use as no photo, and does not throw the film away for it", () => {
    const cast = [{ id: 20, name: "Flo Lead", order: 0, character: "The Engineer", profile_path: 12 }];
    expect(detailsOf({ credits: { crew: [], cast } }).cast).toEqual([{ id: 20, name: "Flo Lead", character: "The Engineer" }]);
  });

  it("gives the countries by name and the language as an English name", () => {
    const from = {
      production_countries: [
        { iso_3166_1: "FR", name: "France" },
        { iso_3166_1: "BE", name: "Belgium" },
      ],
      original_language: "fr",
    };
    expect(detailsOf(from)).toMatchObject({ countries: ["France", "Belgium"], language: "French" });
  });

  it("keeps the original title only when it differs from the title we show", () => {
    expect(detailsOf({ original_title: "Une orbite tranquille" }).originalTitle).toBe("Une orbite tranquille");
    expect(detailsOf({ original_title: "A Quiet Orbit" }).originalTitle).toBe("");
  });

  it("leaves everything empty when TMDB sends none of it", () => {
    expect(detailsOf({})).toEqual({
      cinematography: [],
      editing: [],
      music: [],
      writing: [],
      cast: [],
      countries: [],
      language: "",
      originalTitle: "",
    });
  });
});

describe("toTmdbFilm Wikidata id", () => {
  it("reads the film's Wikidata id", () => {
    expect(toTmdbFilm({ ...answer, external_ids: { wikidata_id: "Q34414" } }).wikidataId).toBe("Q34414");
  });

  it("gives nothing when TMDB has no Wikidata id, or sends something that is not one", () => {
    expect(toTmdbFilm(answer).wikidataId).toBe("");
    expect(toTmdbFilm({ ...answer, external_ids: {} }).wikidataId).toBe("");
    expect(toTmdbFilm({ ...answer, external_ids: { wikidata_id: null } }).wikidataId).toBe("");
    expect(toTmdbFilm({ ...answer, external_ids: { wikidata_id: "" } }).wikidataId).toBe("");
    expect(toTmdbFilm({ ...answer, external_ids: { wikidata_id: "Q1&ids=Q2" } }).wikidataId).toBe("");
  });
});

describe("toTmdbFilm premiere", () => {
  /** TMDB's release dates for one country. */
  function country(...releases: { type: number; release_date: string; note?: string | null }[]) {
    return { iso_3166_1: "IT", release_dates: releases };
  }

  it("reads the festival premiere out of the release dates of every country", () => {
    const releaseDates = {
      results: [
        country({ type: 3, release_date: "2019-03-08T00:00:00.000Z", note: "" }),
        country({ type: 1, release_date: "2018-09-02T00:00:00.000Z", note: "Venice Film Festival" }),
      ],
    };
    expect(toTmdbFilm({ ...answer, release_dates: releaseDates }).details.premiere).toEqual({
      place: "Venice Film Festival",
      date: "2018-09-02",
    });
    expect(toTmdbFilm({ ...answer, release_dates: releaseDates }).details.earliestPremiere).toEqual({
      place: "Venice Film Festival",
      date: "2018-09-02",
    });
  });

  it("has no premiere when TMDB sends no release dates, or none at a festival", () => {
    expect(toTmdbFilm(answer).details).not.toHaveProperty("premiere");
    const plain = { results: [country({ type: 3, release_date: "2019-03-08T00:00:00.000Z", note: null })] };
    expect(toTmdbFilm({ ...answer, release_dates: plain }).details).not.toHaveProperty("premiere");
  });

  it("still reads the film when the release dates are not the shape we expect", () => {
    for (const odd of [null, "soon", { results: "none" }, { results: [{ release_dates: [{ type: "1" }] }] }]) {
      const film = toTmdbFilm({ ...answer, release_dates: odd });
      expect(film.title).toBe("A Quiet Orbit");
      expect(film.details).not.toHaveProperty("premiere");
    }
  });

  it("skips a release whose date is not a day", () => {
    const releaseDates = { results: [country({ type: 1, release_date: "soon", note: "Sundance Film Festival" })] };
    expect(toTmdbFilm({ ...answer, release_dates: releaseDates }).details).not.toHaveProperty("premiere");
  });
});

describe("crewWith", () => {
  it("matches the whole job name, not part of it", () => {
    const crew = [
      { id: 93, job: "Sound Effects Editor", name: "Not Them" },
      { id: 2, job: "Editor", name: "Bo Cutter" },
    ];
    expect(crewWith(crew, ["Editor"])).toEqual([{ id: 2, name: "Bo Cutter" }]);
  });

  it("tells two people with the same name apart by their id", () => {
    const crew = [
      { id: 1, job: "Editor", name: "Sam Lee" },
      { id: 2, job: "Editor", name: "Sam Lee" },
    ];
    expect(crewWith(crew, ["Editor"])).toHaveLength(2);
  });
});

describe("languageName", () => {
  it("turns a language code into its English name", () => {
    expect(languageName("ja")).toBe("Japanese");
    expect(languageName("en")).toBe("English");
  });

  it("gives nothing for a code that is not a language", () => {
    // "xx" is what TMDB sends for a film with no language.
    expect(languageName("xx")).toBe("");
    expect(languageName("")).toBe("");
    expect(languageName("constructor")).toBe("");
  });

  it("names the codes that are TMDB’s own, as TMDB names them (#355)", () => {
    // In the Mood for Love comes with "cn".
    expect(languageName("cn")).toBe("Cantonese");
    expect(languageName("sh")).toBe("Serbo-Croatian");
    expect(languageName("mo")).toBe("Moldovan");
    expect(languageName("tw")).toBe("Twi");
    // The codes they could be taken for keep their own names.
    expect([languageName("zh"), languageName("sr"), languageName("ro"), languageName("ak")]).toEqual(["Chinese", "Serbian", "Romanian", "Akan"]);
  });

  it("gives a film whose language is Cantonese its language", () => {
    expect(toTmdbFilm({ ...answer, original_language: "cn" }).details.language).toBe("Cantonese");
  });
});

describe("tmdbImageUrl", () => {
  it("builds the image address from a size and a path", () => {
    expect(tmdbImageUrl("/poster.jpg", "w500")).toBe("https://image.tmdb.org/t/p/w500/poster.jpg");
  });
});

describe("fetchTmdbFilm", () => {
  it("asks TMDB for the film with its credits, sending the token as a header", async () => {
    const fetchMock = vi.fn(async () => Response.json(answer));
    vi.stubGlobal("fetch", fetchMock);

    const film = await fetchTmdbFilm(101, "test-token");

    expect(film.title).toBe("A Quiet Orbit");
    const [url, options] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.themoviedb.org/3/movie/101?append_to_response=credits,external_ids,release_dates");
    expect(options.headers).toMatchObject({ Authorization: "Bearer test-token" });
  });

  it("throws a clear error when TMDB says no", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(fetchTmdbFilm(101, "bad-token")).rejects.toThrow("TMDB answered 401 for film 101");
  });
});

describe("tmdbGet for a caller with little time", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("asks nothing when the time is already up", async () => {
    const fetchMock = vi.fn(async () => Response.json({ id: 101 }));
    vi.stubGlobal("fetch", fetchMock);
    const refused = await tmdbGet("/movie/101", "token", "film 101", Date.now()).catch((error: unknown) => error);
    expect(refused).toMatchObject({ message: "No time was left to ask TMDB for film 101", status: null });
    expect(isNotOnTmdb(refused)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not start a pause that would end after the time is up", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const refused = tmdbGet("/movie/101", "token", "film 101", Date.now() + TMDB_RETRY_WAIT_MS).catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await refused).toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives one try no longer than the time that is left", async () => {
    const timeouts = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: 101 })));
    await tmdbGet("/movie/101", "token", "film 101", Date.now() + 1200);
    expect(timeouts).toHaveBeenCalledWith(1200);
  });
});

describe("tmdbGet when TMDB fails", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const no = (status: number, headers?: HeadersInit) => () => Promise.resolve(new Response("{}", { status, headers }));
  const yes = () => Promise.resolve(Response.json({ id: 101 }));
  const broken = () => Promise.reject(new TypeError("fetch failed"));

  /** Answers each try with the next of these, and the last one from then on. */
  function answerWith(...answers: (() => Promise<Response>)[]) {
    const fetchMock = vi.fn(() => (answers.length > 1 ? answers.shift()! : answers[0])());
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  /** Asks, and lets every pause pass. Gives the answer or the error, and how long it took. */
  async function ask() {
    const start = Date.now();
    const outcome = tmdbGet("/movie/101", "token", "film 101").then(
      (answer) => ({ answer, error: undefined as unknown, ms: Date.now() - start }),
      (error: unknown) => ({ answer: undefined as unknown, error, ms: Date.now() - start }),
    );
    await vi.runAllTimersAsync();
    return outcome;
  }

  it("tries again after a broken connection, a 500 and a 429, and gives the answer", async () => {
    for (const failure of [broken, no(500), no(503), no(429)]) {
      const fetchMock = answerWith(failure, yes);
      expect((await ask()).answer).toEqual({ id: 101 });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }
  });

  it("stops after the last try with one clear error", async () => {
    const down = answerWith(no(503));
    expect((await ask()).error).toMatchObject({ message: "TMDB answered 503 for film 101", status: 503 });
    expect(down).toHaveBeenCalledTimes(TMDB_MAX_ATTEMPTS);

    const unreachable = answerWith(broken);
    expect((await ask()).error).toMatchObject({ message: "TMDB did not answer for film 101", status: null });
    expect(unreachable).toHaveBeenCalledTimes(TMDB_MAX_ATTEMPTS);
  });

  it("never asks again after a no, and tells a missing film from a TMDB that is down", async () => {
    for (const status of [400, 401, 404, 422]) {
      const fetchMock = answerWith(no(status));
      const { error } = await ask();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(isNotOnTmdb(error)).toBe(status === 404);
    }
    answerWith(no(503));
    expect(isNotOnTmdb((await ask()).error)).toBe(false);
    answerWith(broken);
    expect(isNotOnTmdb((await ask()).error)).toBe(false);
  });

  it("waits longer before each try", async () => {
    answerWith(no(503));
    expect((await ask()).ms).toBe(TMDB_RETRY_WAIT_MS + 2 * TMDB_RETRY_WAIT_MS);
  });

  it("waits as long as TMDB asks, given in seconds or as a date", async () => {
    answerWith(no(429, { "Retry-After": "2" }), yes);
    expect(await ask()).toMatchObject({ answer: { id: 101 }, ms: 2000 });

    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    answerWith(no(429, { "Retry-After": "Thu, 01 Jan 2026 00:00:03 GMT" }), yes);
    expect(await ask()).toMatchObject({ answer: { id: 101 }, ms: 3000 });
  });

  it("gives up at once when TMDB asks for a longer wait than we have", async () => {
    const fetchMock = answerWith(no(429, { "Retry-After": "3600" }));
    expect(await ask()).toMatchObject({ error: { status: 429 }, ms: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses its own pause when the header makes no sense", async () => {
    answerWith(no(429, { "Retry-After": "soon" }), yes);
    expect((await ask()).ms).toBe(TMDB_RETRY_WAIT_MS);
  });

  it("never takes longer in all than the one limit, when TMDB hangs", async () => {
    // AbortSignal.timeout does not follow the fake clock, so this stands in for it.
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms);
      return controller.signal;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((_: string, { signal }: RequestInit) => new Promise((_, reject) => signal!.addEventListener("abort", () => reject(signal!.reason)))),
    );
    const { error, ms } = await ask();
    expect(error).toMatchObject({ status: null });
    expect(ms).toBeLessThanOrEqual(TMDB_TIMEOUT_MS);
    vi.restoreAllMocks();
  });
});

describe("the public average", () => {
  it("is read with a film, when TMDB sends it", () => {
    expect(toTmdbFilm({ ...answer, vote_average: 7.9, vote_count: 14203 }).rating).toEqual({ average: 7.9, votes: 14203 });
  });

  it("is left out of a film when TMDB sends none, or one that cannot be read", () => {
    expect(toTmdbFilm(answer).rating).toBeUndefined();
    expect(toTmdbFilm({ ...answer, vote_average: 7.9 }).rating).toBeUndefined();
    expect(toTmdbFilm({ ...answer, vote_average: 11, vote_count: 9 }).rating).toBeUndefined();
    expect(toTmdbFilm({ ...answer, vote_average: "high", vote_count: 9 }).title).toBe("A Quiet Orbit");
  });

  it("can be read on its own, and throws when the answer has none", () => {
    expect(toTmdbRating({ id: 101, vote_average: 6.4, vote_count: 51 })).toEqual({ average: 6.4, votes: 51 });
    expect(() => toTmdbRating({ id: 101 })).toThrow();
    expect(() => toTmdbRating({ vote_average: -1, vote_count: 5 })).toThrow();
  });

  it("is asked for without the credits and the rest", async () => {
    const fetchMock = vi.fn(async () => Response.json({ vote_average: 8.1, vote_count: 900 }));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchTmdbRating(101, "test-token")).toEqual({ average: 8.1, votes: 900 });
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe("https://api.themoviedb.org/3/movie/101");
  });
});

describe("languageCode", () => {
  it("gives the code a language's name came from, and nothing for a name that is no language's", async () => {
    const { languageCode, languageName } = await import("./client");
    for (const code of ["fr", "ko", "ja", "zh", "pt", "en", "fa"]) expect(languageCode(languageName(code))).toBe(code);
    expect(languageCode("")).toBe("");
    expect(languageCode("Klingonish")).toBe("");
  });

  it("gives TMDB’s own codes for the names it gave them (#355)", async () => {
    const { languageCode } = await import("./client");
    expect(languageCode("Cantonese")).toBe("cn");
    expect(languageCode("Serbo-Croatian")).toBe("sh");
    expect(languageCode("Moldovan")).toBe("mo");
    expect(languageCode("Twi")).toBe("tw");
    // A film saved before "sh" was named here keeps the standard list's name for it until it is fetched again.
    expect(languageCode("Serbian (Latin)")).toBe("sh");
  });

  it("gives the code TMDB files films under when two codes share a name", async () => {
    const { languageCode } = await import("./client");
    // "mo", "ji", "iw", "in" and "jw" are codes the standard replaced. TMDB has no films under "ji".
    expect(["Romanian", "Yiddish", "Hebrew", "Indonesian", "Javanese", "Akan"].map(languageCode)).toEqual(["ro", "yi", "he", "id", "jv", "ak"]);
    // Tagalog has no other code of two letters, so the one TMDB uses stands.
    expect(languageCode("Filipino")).toBe("tl");
  });

  it("gives every code of two letters back as a code with the very same name", async () => {
    const { languageCode, languageName } = await import("./client");
    const letters = "abcdefghijklmnopqrstuvwxyz";
    const codes = [...letters].flatMap((first) => [...letters].map((second) => first + second)).filter((code) => languageName(code) !== "");
    expect(codes.length).toBeGreaterThan(150);
    for (const code of codes) expect(languageName(languageCode(languageName(code))), code).toBe(languageName(code));
    // No two codes that are in use share a name, so each of them comes back as itself.
    for (const code of codes.filter((one) => Intl.getCanonicalLocales(one)[0] === one)) expect(languageCode(languageName(code)), code).toBe(code);
  });
});
