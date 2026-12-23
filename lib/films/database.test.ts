import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ACCENT, FILM_INCOMPLETE_REFRESH_AFTER_DAYS, FILM_REFRESH_AFTER_DAYS, FILM_REFRESH_RETRY_AFTER_MINUTES, TMDB_MAX_ATTEMPTS } from "@/lib/config";
import { filmGenres, films, peopleCredits } from "@/lib/db/schema";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { demoFilms } from "@/lib/demo/films";
import { toTmdbFilm } from "@/lib/tmdb/client";
import { overlayFilm } from "@/lib/tmdb/starter";
import { fetchFilmFacts } from "@/lib/wikidata/film";
import { openFilm } from "./database";
import { getFilm } from "./source";

// Every answer here is made up. Nothing reaches TMDB or Wikidata.

const test = vi.hoisted(() => ({
  database: null as unknown,
  hasDatabase: true,
  signedIn: true,
  accent: "#abcdef" as string | null,
  // Resolves for a real request. Next.js never resolves it while it only prefetches a page.
  connection: Promise.resolve(),
  // Work the page leaves for after it is sent.
  later: [] as (() => Promise<void>)[],
}));

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.hasDatabase,
  getDatabase: () => test.database,
}));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => test.signedIn }));
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => test.accent }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: () => test.connection,
  after: (work: () => Promise<void>) => void test.later.push(work),
}));
// Outside Next.js there is no cache to set a lifetime on.
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

let database: TestDatabase;
beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
});

const orbit = {
  vote_average: 7.9,
  vote_count: 14203,
  id: 101,
  adult: false,
  title: "A Quiet Orbit",
  original_title: "Une orbite tranquille",
  original_language: "fr",
  release_date: "2019-03-08",
  runtime: 164,
  overview: "The last engineer on a repair station keeps answering calls.",
  genres: [{ name: "Science Fiction" }, { name: "Drama" }],
  poster_path: "/poster.jpg",
  backdrop_path: "/backdrop.jpg",
  production_countries: [{ name: "France" }, { name: "Belgium" }],
  external_ids: { wikidata_id: "Q101" },
  credits: {
    crew: [
      { id: 10, job: "Director", name: "Ines Valdarno", profile_path: "/ines.jpg" },
      { id: 11, job: "Director", name: "Bo Cutter", profile_path: null },
      { id: 12, job: "Editor", name: "Ed Page", profile_path: "/ed.jpg" },
    ],
    cast: [
      { id: 21, name: "Second Name", order: 1, character: "The Voice", profile_path: null },
      { id: 20, name: "First Name", order: 0, character: "The Engineer", profile_path: "/first.jpg" },
    ],
  },
  release_dates: {
    results: [
      {
        release_dates: [
          { type: 1, release_date: "2018-09-02T00:00:00.000Z", note: "Venice Film Festival" },
          { type: 3, release_date: "2019-03-08T00:00:00.000Z", note: "" },
        ],
      },
    ],
  },
};

/** Wikidata's answer for the film: 2.39:1, in color, a Golden Lion, in the registry, and with a Wikipedia article. */
const link = (id: string) => ({ rank: "normal", mainsnak: { datavalue: { value: { id } } } });
const since = (year: number) => ({ P580: [{ datavalue: { value: { time: `+${year}-00-00T00:00:00Z` } } }] });
const wikidataAnswer = {
  entities: {
    Q101: {
      claims: {
        P2061: [link("Q24668302")],
        P462: [link("Q22006653")],
        P166: [link("Q209459")],
        P361: [{ ...link("Q823422"), qualifiers: since(2025) }],
      },
      sitelinks: { enwiki: { site: "enwiki", title: "A Quiet Orbit (2019 film)" } },
    },
  },
};

type Answer = () => Response | Promise<Response>;
const json = (body: unknown): Answer => () => Response.json(body);
const no = (status: number): Answer => () => new Response("{}", { status, headers: { "Retry-After": "0" } });

/** Stands in for both services, and counts what TMDB is asked. */
let tmdb: ReturnType<typeof vi.fn<Answer>>;
let wikidata: Answer;

beforeEach(async () => {
  tmdb = vi.fn<Answer>(json(orbit));
  wikidata = json(wikidataAnswer);
  Object.assign(test, { hasDatabase: true, signedIn: true, accent: "#abcdef", connection: Promise.resolve(), later: [] });
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  // The live site has no development films, so every film here comes from the database.
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubGlobal("fetch", async (address: string) => (address.startsWith("https://www.wikidata.org/") ? wikidata() : tmdb()));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  await database.$client.exec("delete from logs; delete from films;");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Makes the saved film this many days old. */
async function age(days: number) {
  await database.$client.query("update films set updated_at = now() - make_interval(days => $1)", [days]);
}

/** Makes the last try at a refresh this many minutes old. */
async function ageTry(minutes: number) {
  await database.$client.query(
    "update films set facts = jsonb_set(facts, '{refreshTriedAt}', to_jsonb(now() - make_interval(mins => $1))) where facts ? 'refreshTriedAt'",
    [minutes],
  );
}

/** Does what was left for after the page was sent. */
async function finishLater() {
  for (const work of test.later.splice(0)) await work();
}

const filmRows = () => database.select().from(films);

describe("opening a film for the first time", () => {
  it("saves it with its credits, genres, accent and facts, and shows it", async () => {
    const opened = await openFilm(101);

    expect(opened?.film).toEqual({
      id: "tmdb-101",
      tmdbId: 101,
      wikidataId: "Q101",
      wikipediaTitle: "A Quiet Orbit (2019 film)",
      tmdbRating: { average: 7.9, votes: 14203 },
      title: "A Quiet Orbit",
      year: 2019,
      director: "Ines Valdarno and Bo Cutter",
      directors: [
        { id: 10, name: "Ines Valdarno", photoPath: "/ines.jpg" },
        { id: 11, name: "Bo Cutter" },
      ],
      runtime: 164,
      genre: "Science Fiction",
      synopsis: "The last engineer on a repair station keeps answering calls.",
      poster: "https://image.tmdb.org/t/p/w500/poster.jpg",
      backdrop: "https://image.tmdb.org/t/p/w1280/backdrop.jpg",
      accent: "#abcdef",
      everyoneScore: 0,
      ratingCount: 0,
      details: {
        cinematography: [],
        editing: [{ id: 12, name: "Ed Page" }],
        music: [],
        writing: [],
        cast: [
          { id: 20, name: "First Name", character: "The Engineer", photoPath: "/first.jpg" },
          { id: 21, name: "Second Name", character: "The Voice" },
        ],
        countries: ["France", "Belgium"],
        language: "French",
        originalTitle: "Une orbite tranquille",
        aspectRatio: "2.39:1",
        colour: "Colour",
        premiere: { place: "Venice Film Festival", date: "2018-09-02" },
        earliestPremiere: { place: "Venice Film Festival", date: "2018-09-02" },
        awards: { shown: [{ name: "Golden Lion", won: true }], moreWins: 0, moreNominations: 0 },
        registryYear: 2025,
      },
    });

    const [row] = await filmRows();
    expect(row).toMatchObject({ id: opened?.rowId, tmdbId: 101, releaseDate: "2019-03-08", accentHex: "#abcdef" });
    expect(await database.select().from(peopleCredits)).toHaveLength(5);
    expect(await database.select().from(filmGenres)).toHaveLength(2);
  });

  it("reads back the same film the development films are made from, so no detail is lost on the way", async () => {
    // When this fails after a field was added to Film or FilmDetails, add that field to lib/films/rows.ts.
    const facts = await fetchFilmFacts(["Q101"]);
    const blank = { ...demoFilms[0], id: "tmdb-101", everyoneScore: 0, ratingCount: 0 };
    const development = overlayFilm(blank, toTmdbFilm(orbit), "#abcdef", facts?.get("Q101"));

    expect((await openFilm(101))?.film).toEqual(development);
    // The second time it is read from the tables.
    expect((await openFilm(101))?.film).toEqual(development);
    expect(tmdb).toHaveBeenCalledTimes(1);
  });

  it("copes with a film TMDB knows little about", async () => {
    tmdb.mockImplementation(
      json({ id: 101, title: "Bare", release_date: "1950-01-01", runtime: null, overview: "", genres: [], poster_path: null, backdrop_path: null, credits: { crew: [] } }),
    );
    test.accent = null;
    expect((await openFilm(101))?.film).toMatchObject({ title: "Bare", runtime: 0, genre: "", synopsis: "", director: "", accent: DEFAULT_ACCENT });
    expect((await filmRows())[0]).toMatchObject({ runtime: null, synopsis: null, language: null, originalTitle: null, accentHex: null, facts: {} });
  });

  it("saves one row when two people open it at the same moment", async () => {
    const [first, second] = await Promise.all([openFilm(101), openFilm(101)]);
    expect(first).toEqual(second);
    expect(await filmRows()).toHaveLength(1);
    expect(await database.select().from(peopleCredits)).toHaveLength(5);
  });

  it("saves nothing for a film TMDB does not have, asks once, and says there is no such film", async () => {
    tmdb.mockImplementation(no(404));
    expect(await openFilm(101)).toBeNull();
    expect(tmdb).toHaveBeenCalledTimes(1);
    expect(await filmRows()).toEqual([]);
  });

  it("saves nothing for adult content, or for a film without a release date", async () => {
    tmdb.mockImplementation(json({ ...orbit, adult: true }));
    expect(await openFilm(101)).toBeNull();
    tmdb.mockImplementation(json({ ...orbit, release_date: "" }));
    expect(await openFilm(101)).toBeNull();
    expect(await filmRows()).toEqual([]);
  });

  it("throws when TMDB is down, so the page does not say the film does not exist", async () => {
    tmdb.mockImplementation(no(503));
    await expect(openFilm(101)).rejects.toThrow("TMDB answered 503 for film 101");
    expect(await filmRows()).toEqual([]);
  });

  it("saves all of a film or none of it", async () => {
    // Postgres cannot keep this character in text, so the credits fail after the film's row was written.
    tmdb.mockImplementation(json({ ...orbit, credits: { crew: [{ id: 10, job: "Director", name: "Ines\0" }] } }));
    await expect(openFilm(101)).rejects.toThrow("The film database did not answer.");
    expect(await filmRows()).toEqual([]);
  });

  it("does nothing while a link to it is only prefetched", async () => {
    test.connection = new Promise(() => {});
    const select = vi.spyOn(database, "select");
    void openFilm(101);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(select).not.toHaveBeenCalled();
    expect(tmdb).not.toHaveBeenCalled();
    select.mockRestore();
    expect(await filmRows()).toEqual([]);
  });

  it("does nothing for a signed-out person", async () => {
    test.signedIn = false;
    await expect(openFilm(101)).rejects.toThrow("signed-in");
    expect(tmdb).not.toHaveBeenCalled();
    expect(await filmRows()).toEqual([]);
  });
});

describe("opening a saved film", () => {
  it("asks TMDB nothing", async () => {
    const first = await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS - 1);
    expect(await openFilm(101)).toEqual(first);
    await finishLater();
    expect(tmdb).toHaveBeenCalledTimes(1);
  });

  it("works without a TMDB token, even when the copy is old", async () => {
    await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect((await openFilm(101))?.film.title).toBe("A Quiet Orbit");
    expect(await openFilm(102)).toBeNull();
    expect(test.later).toEqual([]);
  });

  it("shows an old copy at once, and refreshes it afterwards", async () => {
    const first = await openFilm(101);
    // A log points at the film's row.
    const person = "00000000-0000-4000-8000-000000000001";
    await addAccount(database, person);
    await database.$client.query("insert into profiles (id) values ($1)", [person]);
    await database.$client.query("insert into logs (user_id, film_id, rating) values ($1, $2, 4)", [person, first?.rowId]);

    await age(FILM_REFRESH_AFTER_DAYS + 1);
    tmdb.mockImplementation(
      json({ ...orbit, title: "A Louder Orbit", genres: [{ name: "Drama" }], credits: { crew: [{ id: 11, job: "Director", name: "Bo Cutter" }], cast: [] }, release_dates: { results: [] } }),
    );
    expect((await openFilm(101))?.film.title).toBe("A Quiet Orbit");
    expect(tmdb).toHaveBeenCalledTimes(1);

    await finishLater();
    expect(tmdb).toHaveBeenCalledTimes(2);
    const refreshed = await openFilm(101);
    expect(refreshed?.rowId).toBe(first?.rowId);
    expect(refreshed?.film).toMatchObject({ title: "A Louder Orbit", director: "Bo Cutter", genre: "Drama" });
    expect(refreshed?.film.details).toMatchObject({ cast: [], editing: [] });
    // TMDB's own fact goes when TMDB takes it away.
    expect(refreshed?.film.details).not.toHaveProperty("premiere");
    expect(refreshed?.film.details).not.toHaveProperty("earliestPremiere");
    // The stale credits and genres are gone from the tables too.
    expect(await database.select().from(peopleCredits)).toHaveLength(1);
    expect(await database.select().from(filmGenres)).toHaveLength(1);
    // The copy is new again.
    expect(test.later).toEqual([]);
  });

  it("still opens a film saved when cast were only names, and makes them people straight afterwards, however new its copy is", async () => {
    await openFilm(101);
    // What a film saved before cast were people holds: the names in the credits table, and nothing about them in the facts.
    await database.$client.exec("update films set facts = facts - 'cast' - 'directorPhotos'");

    const old = await openFilm(101);
    expect(old?.film.details?.cast).toEqual([
      { name: "First Name", character: "" },
      { name: "Second Name", character: "" },
    ]);
    expect(old?.film.directors).toEqual([
      { id: 10, name: "Ines Valdarno" },
      { id: 11, name: "Bo Cutter" },
    ]);
    // The page is not kept waiting for TMDB.
    expect(tmdb).toHaveBeenCalledTimes(1);

    await finishLater();
    expect(tmdb).toHaveBeenCalledTimes(2);

    const refreshed = await openFilm(101);
    expect(refreshed?.rowId).toBe(old?.rowId);
    expect(refreshed?.film.details?.cast).toEqual([
      { id: 20, name: "First Name", character: "The Engineer", photoPath: "/first.jpg" },
      { id: 21, name: "Second Name", character: "The Voice" },
    ]);
    expect(refreshed?.film.directors?.[0]).toEqual({ id: 10, name: "Ines Valdarno", photoPath: "/ines.jpg" });
    // It has its people now, so it is left alone until it is old.
    expect(test.later).toEqual([]);
    expect(tmdb).toHaveBeenCalledTimes(2);
  });

  it("waits before it asks again for a film with only cast names, when TMDB does not answer", async () => {
    await openFilm(101);
    await database.$client.exec("update films set facts = facts - 'cast' - 'directorPhotos'");
    tmdb.mockImplementation(no(503));

    await openFilm(101);
    await finishLater();
    const asked = tmdb.mock.calls.length;
    expect(asked).toBeGreaterThan(1);

    // Opened again at once: the names are shown, and TMDB is left alone.
    expect((await openFilm(101))?.film.details?.cast).toEqual([
      { name: "First Name", character: "" },
      { name: "Second Name", character: "" },
    ]);
    await finishLater();
    expect(tmdb).toHaveBeenCalledTimes(asked);

    await ageTry(FILM_REFRESH_RETRY_AFTER_MINUTES + 1);
    tmdb.mockImplementation(json(orbit));
    await openFilm(101);
    await finishLater();
    expect(tmdb).toHaveBeenCalledTimes(asked + 1);
    expect((await openFilm(101))?.film.details?.cast[0]).toMatchObject({ id: 20, character: "The Engineer" });
  });

  it("does not fetch a new copy again for a film that has no cast at all", async () => {
    tmdb.mockImplementation(json({ ...orbit, credits: { crew: orbit.credits.crew, cast: [] } }));
    await openFilm(101);
    expect((await openFilm(101))?.film.details?.cast).toEqual([]);
    expect(test.later).toEqual([]);
    expect(tmdb).toHaveBeenCalledTimes(1);
  });

  it("asks TMDB once when many people open an old copy at the same moment", async () => {
    const first = await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    const opened = await Promise.all(Array.from({ length: 8 }, () => openFilm(101)));
    expect(opened).toEqual(Array.from({ length: 8 }, () => first));
    await Promise.all(test.later.splice(0).map((work) => work()));
    expect(tmdb).toHaveBeenCalledTimes(2);
  });

  it("does not refresh again for a request that read the old copy before another one refreshed it", async () => {
    await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    await Promise.all([openFilm(101), openFilm(101), openFilm(101)]);
    // One after the other, as when each ran on its own server: the later ones read the film again and stop.
    await finishLater();
    expect(tmdb).toHaveBeenCalledTimes(2);
  });

  it("keeps and shows the old copy when TMDB is down, has dropped the film, or now marks it as adult, and waits before it tries again", async () => {
    const first = await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    let asked = 1;
    // One try asks a TMDB that is down the few times a try allows, and asks once for a film that is gone.
    for (const [answer, requests] of [[no(503), TMDB_MAX_ATTEMPTS], [no(404), 1], [json({ ...orbit, adult: true }), 1]] as const) {
      tmdb.mockImplementation(answer);
      // Three people read the old copy before the try, each on their own server.
      expect(await Promise.all([openFilm(101), openFilm(101), openFilm(101)])).toEqual([first, first, first]);
      expect(test.later).toHaveLength(3);
      await finishLater();
      const afterTry = asked + requests;
      expect(tmdb).toHaveBeenCalledTimes(afterTry);

      // Still old, and still shown. Nobody who opens it in the wait sets off another try.
      await ageTry(FILM_REFRESH_RETRY_AFTER_MINUTES - 1);
      expect(await openFilm(101)).toEqual(first);
      expect(test.later).toEqual([]);
      expect(tmdb).toHaveBeenCalledTimes(afterTry);

      // After the wait the next person does.
      await ageTry(FILM_REFRESH_RETRY_AFTER_MINUTES + 1);
      asked = afterTry;
    }

    tmdb.mockImplementation(json({ ...orbit, title: "A Louder Orbit" }));
    expect(await openFilm(101)).toEqual(first);
    expect(test.later).toHaveLength(1);
    await finishLater();
    expect((await openFilm(101))?.film.title).toBe("A Louder Orbit");
    // A save takes the note of the last try out of the row.
    expect((await filmRows())[0].facts).not.toHaveProperty("refreshTriedAt");
  });

  it("never shows the note of the last try as a detail of the film", async () => {
    const first = await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    tmdb.mockImplementation(no(503));
    await openFilm(101);
    await finishLater();
    expect((await filmRows())[0].facts).toHaveProperty("refreshTriedAt");
    expect((await openFilm(101))?.film).toEqual(first?.film);
  });

  it("is shown to a signed-out person as it is, without asking TMDB", async () => {
    await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    test.signedIn = false;
    expect((await openFilm(101))?.film.title).toBe("A Quiet Orbit");
    expect(test.later).toEqual([]);
  });
});

describe("when Wikidata or the poster does not answer", () => {
  it("saves the film without them, and asks again after a day", async () => {
    wikidata = no(429);
    test.accent = null;
    const first = await openFilm(101);
    expect(first?.film.accent).toBe(DEFAULT_ACCENT);
    expect(first?.film.details).not.toHaveProperty("aspectRatio");
    expect(first?.film.details).not.toHaveProperty("incomplete");

    await openFilm(101);
    expect(test.later).toEqual([]);

    await age(FILM_INCOMPLETE_REFRESH_AFTER_DAYS + 1);
    wikidata = json(wikidataAnswer);
    test.accent = "#123456";
    await openFilm(101);
    await finishLater();
    expect((await openFilm(101))?.film).toMatchObject({ accent: "#123456", details: { aspectRatio: "2.39:1" } });

    // Complete now, so it waits the full time again.
    await age(FILM_INCOMPLETE_REFRESH_AFTER_DAYS + 1);
    await openFilm(101);
    expect(test.later).toEqual([]);
  });

  it("keeps the facts and the color that an earlier save found", async () => {
    const first = await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    wikidata = no(500);
    test.accent = null;
    await openFilm(101);
    await finishLater();
    // Everything Wikidata gave is still there: the picture facts, the awards, the registry year and the article's title.
    expect((await openFilm(101))?.film).toEqual(first?.film);
  });

  it("does not keep another film's facts when TMDB has corrected the Wikidata id", async () => {
    await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    tmdb.mockImplementation(json({ ...orbit, external_ids: { wikidata_id: "Q102" } }));
    wikidata = no(500);
    await openFilm(101);
    await finishLater();
    const film = (await openFilm(101))?.film;
    expect(film?.wikidataId).toBe("Q102");
    expect(film).not.toHaveProperty("wikipediaTitle");
    expect(film?.details).not.toHaveProperty("awards");
  });

  it("drops a fact that Wikidata itself has taken away", async () => {
    await openFilm(101);
    await age(FILM_REFRESH_AFTER_DAYS + 1);
    wikidata = json({ entities: { Q101: { claims: {} } } });
    await openFilm(101);
    await finishLater();
    expect((await openFilm(101))?.film.details).not.toHaveProperty("aspectRatio");
  });
});

describe("getFilm", () => {
  it("saves the film a TMDB address names", async () => {
    expect((await getFilm("tmdb-101"))?.title).toBe("A Quiet Orbit");
    expect(await database.select().from(films).where(eq(films.tmdbId, 101))).toHaveLength(1);
  });

  it("asks nothing for an address that is not one of those", async () => {
    for (const id of ["", "101", "tmdb-", "tmdb-0", "tmdb-01", "tmdb-1.5", "tmdb--1", "tmdb-1234567890", "tmdb-101 ", "tmdb-101/x", "TMDB-101"]) {
      expect(await getFilm(id)).toBeNull();
    }
    expect(tmdb).not.toHaveBeenCalled();
  });

  it("comes straight from TMDB, and saves nothing, where there is no database", async () => {
    test.hasDatabase = false;
    expect(await getFilm("tmdb-101")).toMatchObject({ id: "tmdb-101", title: "A Quiet Orbit", ratingCount: 0 });
    tmdb.mockImplementation(no(503));
    expect(await getFilm("tmdb-102")).toBeNull();
    expect(await filmRows()).toEqual([]);
  });

  it("throws when the database fails, without saying where it is", async () => {
    const select = vi.spyOn(database, "select").mockImplementation(() => {
      throw new Error("connect ECONNREFUSED 10.0.0.1:6543");
    });
    await expect(getFilm("tmdb-101")).rejects.toThrow("The film database did not answer.");
    select.mockRestore();
    expect(tmdb).not.toHaveBeenCalled();
  });
});
