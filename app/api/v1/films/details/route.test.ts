import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FILM_DETAILS_BATCH_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { filmDetailsAnswerSchema } from "@/lib/double-bills/details";
import type { Film } from "@/lib/films/types";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { GET } from "./route";

// The route a person's double bills ask for directors and running times, against a real Postgres with our real
// migrations in it. Only the sign-in and TMDB are made up: no test here reaches the real one.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));
// Where there is no database a film comes from the film source a film's page uses. Here it is a made-up one.
const getFilm = vi.hoisted(() => vi.fn<(id: string) => Promise<Pick<Film, "director" | "runtime"> | null>>());
vi.mock("@/lib/films/source", () => ({ getFilm }));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
/** Films we have: one director, two directors, and none with no running time. */
const SUNSET = 599;
const PERSONA = 797;
const NO_CREDITS = 1398;
/** Films nobody added yet: one TMDB has, one it does not, and one it fails for. */
const MULHOLLAND = 1018;
const NO_SUCH_FILM = 999;
const FILM_TMDB_FAILS_FOR = 503;
const TOO_MANY = /^That’s too many in a short time\. Try again in \d+ (second|minute|hour)s?\.$/;

let tmdb: ReturnType<typeof testTmdb>;
let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

const get = (search: string) => GET(new NextRequest(`http://localhost/api/v1/films/details${search}`));
/** The answer for these films, checked against the shape the browser reads. */
async function detailsOf(...ids: number[]) {
  const response = await get(`?ids=${ids.join(",")}`);
  expect(response.status).toBe(200);
  return filmDetailsAnswerSchema.parse(await response.json());
}

async function expectTooMany(response: Response, stretchSeconds: number): Promise<void> {
  expect(response.status).toBe(429);
  const wait = Number(response.headers.get("Retry-After"));
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThanOrEqual(stretchSeconds);
  expect(await response.json()).toEqual({ error: expect.stringMatching(TOO_MANY) });
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, SUNSET, { title: "Sunset Boulevard", year: 1950, directors: ["Billy Wilder"] });
  await addFilm(database, PERSONA, { title: "Persona", year: 1966, directors: ["Ana Reyes", "Jun Sato"] });
  await addFilm(database, NO_CREDITS, { title: "No credits" });
  await sql("update films set runtime = 110 where tmdb_id = $1", [SUNSET]);
  await sql("update films set runtime = 84 where tmdb_id = $1", [PERSONA]);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from films where tmdb_id not in ($1, $2, $3)", [SUNSET, PERSONA, NO_CREDITS]);
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();

  tmdb = testTmdb();
  tmdb.answer = (tmdbId) => {
    if (tmdbId === NO_SUCH_FILM) return tmdbSays(404);
    if (tmdbId === FILM_TMDB_FAILS_FOR) return tmdbSays(503);
    return Response.json(madeUpTmdbFilm(tmdbId, { runtime: 147, credits: { crew: [{ id: 7, job: "Director", name: "David Lynch" }], cast: [] } }));
  };
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", tmdb.fetch);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  getFilm.mockReset();
});

describe("GET /api/v1/films/details", () => {
  it("gives the director and running time of films we have, and asks TMDB nothing", async () => {
    const answer = await detailsOf(SUNSET, PERSONA);
    expect(answer.unavailable).toEqual([]);
    expect(answer.films).toHaveLength(2);
    expect(answer.films).toContainEqual({ tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 });
    // Two directors are named as a film's page names them.
    expect(answer.films).toContainEqual({ tmdbId: PERSONA, director: "Ana Reyes and Jun Sato", runtime: 84 });
    expect(tmdb.asked).toEqual([]);
  });

  it("gives \"\" and 0 for a film with no director and no running time", async () => {
    expect(await detailsOf(NO_CREDITS)).toEqual({ films: [{ tmdbId: NO_CREDITS, director: "", runtime: 0 }], unavailable: [] });
  });

  it("fetches a film we do not have from TMDB once, saves it, and answers from our copy after that", async () => {
    const first = await detailsOf(MULHOLLAND, SUNSET);
    expect(first.films).toContainEqual({ tmdbId: MULHOLLAND, director: "David Lynch", runtime: 147 });
    expect(first.films).toContainEqual({ tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 });
    expect(await detailsOf(MULHOLLAND)).toEqual({ films: [{ tmdbId: MULHOLLAND, director: "David Lynch", runtime: 147 }], unavailable: [] });
    expect(tmdb.asked).toEqual([MULHOLLAND]);
  });

  it("asks once for a film named twice", async () => {
    const answer = await detailsOf(MULHOLLAND, MULHOLLAND);
    expect(answer.films).toEqual([{ tmdbId: MULHOLLAND, director: "David Lynch", runtime: 147 }]);
    expect(tmdb.asked).toEqual([MULHOLLAND]);
  });

  it("names a film TMDB failed for as unavailable, leaves out one TMDB does not have, and still answers for the rest", async () => {
    const answer = await detailsOf(SUNSET, NO_SUCH_FILM, FILM_TMDB_FAILS_FOR);
    expect(answer).toEqual({ films: [{ tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 }], unavailable: [FILM_TMDB_FAILS_FOR] });
  });

  it("refuses what is not a list of TMDB ids, before anything is looked up", async () => {
    const tooMany = Array.from({ length: FILM_DETAILS_BATCH_MAX + 1 }, (_, at) => at + 1).join(",");
    for (const search of ["", "?ids=", "?ids=tmdb-599", "?ids=599,abc", "?ids=0", "?ids=-1", "?ids=1.5", `?ids=${tooMany}`, "?id=599"]) {
      const response = await get(search);
      expect(response.status, search).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
    expect(tmdb.asked).toEqual([]);
  });

  it("refuses a person who is not signed in, and asks nothing", async () => {
    test.signedInAs = null;
    const response = await get(`?ids=${MULHOLLAND}`);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
    expect(tmdb.asked).toEqual([]);
    expect(await sql("select 1 from films where tmdb_id = $1", [MULHOLLAND])).toEqual([]);
  });

  it("stops at its limit, and leaves another person alone", async () => {
    await fillLimit(database, "film-details", TESS);
    await expectTooMany(await get(`?ids=${SUNSET}`), RATE_LIMITS["film-details"].seconds);
    test.signedInAs = MARA;
    expect((await get(`?ids=${SUNSET}`)).status).toBe(200);
  });

  it("counts the films it would fetch from TMDB, and asks for none of them when that is over", async () => {
    await fillLimit(database, "films-fetch", TESS, 1);
    await expectTooMany(await get(`?ids=9001,9002,${SUNSET}`), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    // Films we already have cost nothing.
    expect((await get(`?ids=${SUNSET},${PERSONA}`)).status).toBe(200);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const response = await get(`?ids=${SUNSET}`);
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: "The films’ details didn’t load. Try again." });
    expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
  });

  it("with no database, answers from the film source a film's page uses, and names a film that did not come as unavailable", async () => {
    test.configured = false;
    getFilm.mockImplementation(async (id) => {
      if (id === `tmdb-${SUNSET}`) return { director: "Billy Wilder", runtime: 110 };
      if (id === `tmdb-${NO_CREDITS}`) return { director: "", runtime: 0 };
      if (id === `tmdb-${FILM_TMDB_FAILS_FOR}`) throw new Error("TMDB is down");
      return null;
    });
    expect(await detailsOf(SUNSET, NO_CREDITS, NO_SUCH_FILM, FILM_TMDB_FAILS_FOR)).toEqual({
      films: [
        { tmdbId: SUNSET, director: "Billy Wilder", runtime: 110 },
        { tmdbId: NO_CREDITS, director: "", runtime: 0 },
      ],
      unavailable: [NO_SUCH_FILM, FILM_TMDB_FAILS_FOR],
    });
    expect(tmdb.asked).toEqual([]);
  });
});
