import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FILMS_FOR_LOGS_AT_ONCE, FILMS_FOR_LOGS_BUDGET_MS, FILM_REFRESH_RETRY_AFTER_MINUTES, LOG_BATCH_MAX } from "@/lib/config";
import { filmGenres, films, peopleCredits } from "@/lib/db/schema";
import { addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { openFilm } from "./database";
import { saveFilmsQuickly } from "./quick";

// Against a real Postgres with our real migrations in it. TMDB is made up: nothing here reaches the real one.

const test = vi.hoisted(() => ({
  database: null as unknown,
  /** A shorter time than FILMS_FOR_LOGS_BUDGET_MS, for the tests that run out of it. */
  budgetMs: null as number | null,
  later: [] as (() => Promise<void>)[],
}));
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), getDatabase: () => test.database }));
vi.mock("@/lib/config", async (original) => {
  const config = await original<typeof import("@/lib/config")>();
  return {
    ...config,
    get FILMS_FOR_LOGS_BUDGET_MS() {
      return test.budgetMs ?? config.FILMS_FOR_LOGS_BUDGET_MS;
    },
  };
});
// What opening a film needs around it, for the test that opens one saved here.
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => true }));
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => "#abcdef" }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
  after: (work: () => Promise<void>) => void test.later.push(work),
}));

let database: TestDatabase;
let tmdb: ReturnType<typeof testTmdb>;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const filmCount = async () => (await sql<{ films: number }>("select count(*)::int as films from films"))[0].films;
/** The ids of this many films nobody has saved. */
const newFilms = (count: number, from = 1000) => Array.from({ length: count }, (_, i) => from + i);

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
});

beforeEach(async () => {
  tmdb = testTmdb();
  Object.assign(test, { budgetMs: null, later: [] });
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubGlobal("fetch", tmdb.fetch);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await database.$client.exec("delete from films;");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("saveFilmsQuickly", () => {
  it("saves a film from TMDB alone, with what a log's line shows, and marks it to be completed", async () => {
    const { rows, unavailable } = await saveFilmsQuickly([1398]);

    const [film, ...others] = await database.select().from(films);
    expect(others).toEqual([]);
    expect(rows).toEqual(new Map([[1398, film.id]]));
    expect(unavailable).toEqual(new Set());
    expect(film).toMatchObject({
      tmdbId: 1398,
      title: "Made-up film 1398",
      year: 1979,
      releaseDate: "1979-05-25",
      runtime: 100,
      posterPath: "/poster-1398.jpg",
      // Nobody asked for the poster's color or for Wikidata.
      accentHex: null,
      // The cast are people from the start: TMDB's one answer has them.
      facts: { wikidataId: "Q1398", incomplete: true, extrasNotAsked: true, cast: [{ id: 8, name: "Jun Sato", character: "" }] },
    });
    expect(await database.select().from(peopleCredits)).toEqual([
      { filmId: film.id, role: "director", position: 0, name: "Ana Reyes", tmdbPersonId: 7 },
      { filmId: film.id, role: "cast", position: 0, name: "Jun Sato", tmdbPersonId: null },
    ]);
    expect(await database.select().from(filmGenres)).toEqual([{ filmId: film.id, genre: "Drama", position: 0 }]);
    // One question to TMDB, and none to anyone else: the made-up TMDB throws for any other address.
    expect(tmdb.asked).toEqual([1398]);
  });

  it("asks once for a film named twice", async () => {
    const { rows } = await saveFilmsQuickly([1398, 1398]);
    expect(rows.size).toBe(1);
    expect(tmdb.asked).toEqual([1398]);
  });

  it("leaves a film we already have exactly as it is, and gives its row", async () => {
    const stalker = await addFilm(database, 1398, { title: "Stalker", year: 1979, directors: ["Andrei"], accent: "#a1b2c3" });
    const before = await sql("select to_jsonb(films)::text as row from films");

    expect((await saveFilmsQuickly([1398])).rows).toEqual(new Map([[1398, stalker]]));
    expect(await sql("select to_jsonb(films)::text as row from films")).toEqual(before);
    expect(await sql("select name from people_credits")).toEqual([{ name: "Andrei" }]);
    expect(await database.select().from(filmGenres)).toEqual([]);
  });

  it("saves nothing for a film TMDB does not have, marks as adult, or has no release date for", async () => {
    tmdb.answer = (tmdbId) => {
      if (tmdbId === 1) return tmdbSays(404);
      if (tmdbId === 2) return Response.json(madeUpTmdbFilm(2, { adult: true }));
      return Response.json(madeUpTmdbFilm(3, { release_date: "" }));
    };
    // Not "unavailable": asking again would get the same answer.
    expect(await saveFilmsQuickly([1, 2, 3])).toEqual({ rows: new Map(), unavailable: new Set() });
    expect(await filmCount()).toBe(0);
    expect(tmdb.asked.sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it("names the films it could not load when TMDB is down or refuses us, and saves the rest", async () => {
    tmdb.answer = (tmdbId) => (tmdbId === 500 || tmdbId === 401 ? tmdbSays(tmdbId) : Response.json(madeUpTmdbFilm(tmdbId)));
    const { rows, unavailable } = await saveFilmsQuickly([1398, 500, 593, 401]);
    expect([...rows.keys()].sort((a, b) => a - b)).toEqual([593, 1398]);
    expect(unavailable).toEqual(new Set([500, 401]));
    expect(await sql("select tmdb_id from films order by tmdb_id")).toEqual([{ tmdb_id: 593 }, { tmdb_id: 1398 }]);
    // One line for the request, with no address in it.
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it("asks nothing and saves nothing on a machine with no TMDB token", async () => {
    vi.stubEnv("TMDB_READ_TOKEN", "");
    expect(await saveFilmsQuickly([1398])).toEqual({ rows: new Map(), unavailable: new Set() });
    expect(tmdb.asked).toEqual([]);
  });

  it("never asks TMDB for more than a few films at the same moment", async () => {
    tmdb.delayMs = () => 5;
    const { rows } = await saveFilmsQuickly(newFilms(LOG_BATCH_MAX));
    expect(rows.size).toBe(LOG_BATCH_MAX);
    expect(tmdb.mostAtOnce).toBe(FILMS_FOR_LOGS_AT_ONCE);
    expect(tmdb.asked).toHaveLength(LOG_BATCH_MAX);
  });

  it("saves one row when two requests bring the same new films at the same moment", async () => {
    tmdb.delayMs = () => 5;
    const [first, second] = await Promise.all([saveFilmsQuickly([1, 2, 3]), saveFilmsQuickly([3, 2, 1])]);
    expect(first.rows).toEqual(second.rows);
    expect(first.rows.size).toBe(3);
    expect(await filmCount()).toBe(3);
    // Each film has the credits of one save, not of two.
    expect(await sql("select count(*)::int as credits from people_credits")).toEqual([{ credits: 6 }]);
  });

  it("saves nothing when the database refuses one of the films", async () => {
    await database.$client.exec("alter table films add constraint no_film_2 check (tmdb_id <> 2)");
    try {
      await expect(saveFilmsQuickly([1, 2, 3])).rejects.toThrow();
      expect(await filmCount()).toBe(0);
    } finally {
      await database.$client.exec("alter table films drop constraint no_film_2");
    }
  });
});

describe("the time one request may spend on TMDB", () => {
  it("stops waiting when the time is up, saves what it has, and names the rest as not loaded", { timeout: 15_000 }, async () => {
    test.budgetMs = 300;
    // The first few answer at once. After that TMDB stops answering at all.
    const quick = newFilms(FILMS_FOR_LOGS_AT_ONCE);
    const ids = newFilms(LOG_BATCH_MAX);
    tmdb.delayMs = (tmdbId) => (quick.includes(tmdbId) ? 10 : Infinity);

    const start = Date.now();
    const { rows, unavailable } = await saveFilmsQuickly(ids);
    const took = Date.now() - start;

    expect([...rows.keys()].sort((a, b) => a - b)).toEqual(quick);
    expect(unavailable).toEqual(new Set(ids.filter((id) => !quick.includes(id))));
    // The time it may take, and what a busy machine needs to save eight films. Without the limit it would never end.
    expect(took).toBeLessThan(300 + 3000);
    // A film whose turn came after the end is not asked for at all.
    expect(tmdb.asked.length).toBeLessThan(LOG_BATCH_MAX / 2);
  });

  it("saves a full batch of new films well inside it, with a TMDB as slow as the real one", { timeout: 20_000 }, async () => {
    // The real TMDB answers for one film with its credits in about 150 to 400 milliseconds.
    tmdb.delayMs = (tmdbId) => 150 + ((tmdbId * 37) % 250);
    const start = Date.now();
    const { rows, unavailable } = await saveFilmsQuickly(newFilms(LOG_BATCH_MAX));
    const took = Date.now() - start;
    console.info(`saveFilmsQuickly: ${LOG_BATCH_MAX} new films in ${took} ms`);

    expect(unavailable).toEqual(new Set());
    expect(rows.size).toBe(LOG_BATCH_MAX);
    expect(took).toBeLessThan(FILMS_FOR_LOGS_BUDGET_MS);
  });
});

describe("a film saved in a hurry, when somebody opens it", () => {
  it("is shown at once as it is, and completed straight afterwards", async () => {
    await saveFilmsQuickly([1398]);
    tmdb.asked.length = 0;
    // Wikidata is asked now, which the made-up TMDB does not answer for.
    vi.stubGlobal("fetch", async (address: string, init?: RequestInit) =>
      address.startsWith("https://www.wikidata.org/") ? Response.json({ entities: {} }) : tmdb.fetch(address, init),
    );

    const opened = await openFilm(1398);
    expect(opened?.film).toMatchObject({ title: "Made-up film 1398", director: "Ana Reyes" });
    // The note that it was saved in a hurry is not a detail of the film.
    expect(opened?.film.details).not.toHaveProperty("extrasNotAsked");
    expect(opened?.film.details).not.toHaveProperty("incomplete");
    expect(tmdb.asked).toEqual([]);

    expect(test.later).toHaveLength(1);
    await test.later[0]();
    expect(tmdb.asked).toEqual([1398]);
    const [film] = await database.select().from(films);
    expect(film.accentHex).toBe("#abcdef");
    expect(film.facts).toEqual({ wikidataId: "Q1398", cast: [{ id: 8, name: "Jun Sato", character: "" }] });
    expect(film.id).toBe(opened?.rowId);
  });

  it("is not asked for again on every view while TMDB is down", async () => {
    await saveFilmsQuickly([1398]);
    tmdb.answer = () => tmdbSays(503);
    tmdb.asked.length = 0;

    // "cache" in openFilm only shares an answer inside one request, and a test has no request.
    await openFilm(1398);
    await test.later.splice(0)[0]();
    const askedOnce = tmdb.asked.length;
    expect(askedOnce).toBeGreaterThan(0);

    await openFilm(1398);
    expect(test.later).toHaveLength(0);
    expect(tmdb.asked).toHaveLength(askedOnce);
    expect(FILM_REFRESH_RETRY_AFTER_MINUTES).toBeGreaterThan(0);
  });
});
