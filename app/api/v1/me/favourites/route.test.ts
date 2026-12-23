import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { FAVOURITES_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { favouriteSchema } from "@/lib/favourites/model";
import { favouritesAnswerSchema, savedFavouritesAnswerSchema } from "@/lib/favourites/wire";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { GET, PUT } from "./route";

// The two routes for a person's own favourites, against a real Postgres with our real migrations in it. Only the
// sign-in is made up. Two people, Tess and Mara: whatever Tess sends, Mara's rows must come out exactly as they were.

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

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const FAVOURITES = "http://localhost/api/v1/me/favourites";
const STALKER = 1398;
const SOLARIS = 593;
const MIRROR = 1396;
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;
const CHECK = { error: "Check what you sent." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };

let tmdb: ReturnType<typeof testTmdb>;

// The route takes nothing from the request at all, not even its address. Next.js still hands it one, so the tests do too.
const read = (address = FAVOURITES) => (GET as (request: Request) => Promise<Response>)(new Request(address));
/** A write. The header says whose favourites this browser is showing. `null` leaves it out. */
const keepBody = (body: unknown, showing: string | null = test.signedInAs) =>
  PUT(
    new Request(FAVOURITES, {
      method: "PUT",
      headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const keep = (films: unknown, showing?: string | null) => keepBody({ films }, showing);

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every favourite one person has, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    "select coalesce(jsonb_agg(to_jsonb(favourites) order by position)::text, 'no rows') as rows from favourites where user_id = $1",
    [person],
  );
  return found.rows;
}

/** The TMDB ids of a person's favourites, in order, as the route gives them. */
async function favouritesOf(person: string): Promise<(number | undefined)[]> {
  const answer = favouritesAnswerSchema.parse(await (await as(person, () => read())).json());
  return answer.keptIn === "account" ? answer.favourites.map((film) => film.tmdbId) : [];
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, STALKER, { title: "Stalker", year: 1979, posterPath: "/stalker.jpg", accent: "#a1b2c3" });
  await addFilm(database, SOLARIS, { title: "Solaris" });
  await addFilm(database, MIRROR, { title: "Mirror" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting a profile takes the person's favourites with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in ($1, $2, $3)", [STALKER, SOLARIS, MIRROR]);
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();

  tmdb = testTmdb();
  tmdb.answer = (tmdbId) => {
    if (tmdbId === NO_SUCH_FILM) return tmdbSays(404);
    if (tmdbId === FILM_TMDB_FAILS_FOR) return tmdbSays(503);
    return Response.json(madeUpTmdbFilm(tmdbId));
  };
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", tmdb.fetch);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("every route", () => {
  it("refuses a person who is not signed in, and writes nothing", async () => {
    await keep([STALKER]);
    const before = await everyRowOf(TESS);

    test.signedInAs = null;
    for (const response of await Promise.all([read(), keep([SOLARIS], TESS)])) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    // The film is one we would have to ask the database about first, so nothing is fetched either.
    for (const response of await Promise.all([read(), keep([STALKER])])) {
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
    }
  });

  it("says the browser keeps the favourites where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    expect(await (await read()).json()).toEqual({ keptIn: "browser" });
    const write = await keep([STALKER]);
    expect(write.status).toBe(503);
    expect(await write.json()).toEqual({ error: "Favourites can’t be saved on this copy yet." });
    expect(await sql("select 1 from favourites")).toEqual([]);
  });
});

describe("the guard against a changed account", () => {
  it("refuses a write that says it is showing another person's favourites, and writes nothing", async () => {
    await keep([STALKER]);
    await as(MARA, () => keep([SOLARIS]));
    const [tess, mara] = [await everyRowOf(TESS), await everyRowOf(MARA)];

    // Tess is signed in, and the page still shows Mara's favourites: Mara was signed in when they were read.
    const response = await as(TESS, () => keep([MIRROR], MARA));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual(SOMEONE_ELSE);
    expect(await everyRowOf(TESS)).toBe(tess);
    expect(await everyRowOf(MARA)).toBe(mara);
  });

  it("refuses a write that does not say whose favourites it is showing, and writes nothing", async () => {
    const response = await keep([STALKER], null);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(CHECK);
    expect(await sql("select 1 from favourites")).toEqual([]);
  });

  it("is never who the write is for: with the right header the favourites are still saved as the person signed in", async () => {
    expect((await keep([STALKER], TESS)).status).toBe(200);
    expect(await sql("select user_id from favourites")).toEqual([{ user_id: TESS }]);
  });
});

describe("Tess cannot change Mara's favourites", () => {
  it("writes as the person who is signed in, whoever the body or the address names, or refuses the body", async () => {
    await as(MARA, () => keep([STALKER, SOLARIS]));
    const before = await everyRowOf(MARA);

    for (const named of [{ userId: MARA }, { user_id: MARA }, { person: MARA }, { username: "mara" }]) {
      const response = await as(TESS, () => keepBody({ films: [MIRROR], ...named }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await everyRowOf(TESS)).toBe("no rows");

    // An address that names Mara is not read at all: the write is Tess's.
    const response = await as(TESS, () =>
      PUT(new Request(`${FAVOURITES}?person=${MARA}&user_id=${MARA}`, { method: "PUT", headers: { [SIGNED_IN_AS_HEADER]: TESS }, body: JSON.stringify({ films: [] }) })),
    );
    expect(response.status).toBe(200);
    expect(await everyRowOf(MARA)).toBe(before);
  });

  it("leaves Mara's favourites byte for byte whatever Tess keeps, removes or reorders", async () => {
    await as(MARA, () => keep([STALKER, SOLARIS, MIRROR]));
    const before = await everyRowOf(MARA);

    await as(TESS, () => keep([MIRROR, STALKER]));
    await as(TESS, () => keep([STALKER, MIRROR, SOLARIS]));
    await as(TESS, () => keep([]));
    expect(await everyRowOf(MARA)).toBe(before);
    expect(await favouritesOf(MARA)).toEqual([STALKER, SOLARIS, MIRROR]);
  });

  it("reads only the favourites of the person signed in, whatever the address says, and names no other account", async () => {
    await as(MARA, () => keep([STALKER]));
    await as(TESS, () => keep([SOLARIS]));
    for (const address of [FAVOURITES, `${FAVOURITES}?person=${MARA}`, `${FAVOURITES}?user_id=${MARA}&username=mara`]) {
      const text = await (await as(TESS, () => read(address))).text();
      expect(text).not.toContain(MARA);
      expect(text).not.toContain("Stalker");
      expect(JSON.parse(text)).toMatchObject({ keptIn: "account", person: TESS, favourites: [{ tmdbId: SOLARIS }] });
    }
  });
});

describe("GET /me/favourites", () => {
  it("gives a person with no favourites none, and makes no row for them", async () => {
    expect(await (await read()).json()).toEqual({ keptIn: "account", person: TESS, favourites: [] });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });
});

describe("PUT /me/favourites", () => {
  it("leaves exactly the films sent, in that order, and answers with them as the profile draws them", async () => {
    const response = await keep([STALKER, SOLARIS]);
    expect(response.status).toBe(200);
    const answer = savedFavouritesAnswerSchema.parse(await response.json());
    expect(answer.notSaved).toEqual([]);
    expect(answer.favourites).toEqual([
      { filmId: "tmdb-1398", tmdbId: STALKER, title: "Stalker", inCatalogue: true, year: 1979, poster: "https://image.tmdb.org/t/p/w500/stalker.jpg", accent: "#a1b2c3" },
      { filmId: "tmdb-593", tmdbId: SOLARIS, title: "Solaris", inCatalogue: true },
    ]);
    for (const favourite of answer.favourites) expect(favouriteSchema.parse(favourite)).toEqual(favourite);

    await keep([MIRROR, SOLARIS, STALKER]);
    expect(await favouritesOf(TESS)).toEqual([MIRROR, SOLARIS, STALKER]);
    await keep([STALKER, MIRROR]);
    expect(await favouritesOf(TESS)).toEqual([STALKER, MIRROR]);
    expect(await sql("select position from favourites order by position")).toEqual([{ position: 0 }, { position: 1 }]);
    await keep([]);
    expect(await favouritesOf(TESS)).toEqual([]);
  });

  it("keeps the moment a film became a favourite when it stays", async () => {
    await keep([STALKER]);
    await sql("update favourites set created_at = '2026-03-01T10:00:00Z'");
    await keep([SOLARIS, STALKER]);
    const rows = await sql<{ at: string }>("select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as at from favourites order by position");
    expect(rows[1].at).toBe("2026-03-01");
    expect(rows[0].at).not.toBe("2026-03-01");
  });

  it("answers with the rows the database saved, not with what was sent", async () => {
    await database.$client.exec(`
      create function always_solaris() returns trigger language plpgsql as $$
      begin new.film_id := (select id from films where tmdb_id = 593); return new; end $$;
      create trigger always_solaris before insert on favourites for each row execute function always_solaris();`);
    try {
      const answer = savedFavouritesAnswerSchema.parse(await (await keep([STALKER])).json());
      expect(answer.favourites.map((film) => film.tmdbId)).toEqual([SOLARIS]);
    } finally {
      await database.$client.exec("drop trigger always_solaris on favourites; drop function always_solaris();");
    }
  });

  it("saves a film we do not have from TMDB first, and leaves out and names the ones it cannot load", async () => {
    const answer = savedFavouritesAnswerSchema.parse(await (await keep([NO_SUCH_FILM, NEW_FILM, FILM_TMDB_FAILS_FOR, STALKER])).json());
    expect(answer.favourites.map((film) => film.tmdbId)).toEqual([NEW_FILM, STALKER]);
    expect(answer.notSaved).toEqual([
      { tmdbId: NO_SUCH_FILM, reason: "film-not-found" },
      { tmdbId: FILM_TMDB_FAILS_FOR, reason: "film-unavailable" },
    ]);
    expect(await sql("select position from favourites order by position")).toEqual([{ position: 0 }, { position: 1 }]);
  });

  it("writes nothing of the person's, not even a profile row, when no film could be loaded", async () => {
    const answer = savedFavouritesAnswerSchema.parse(await (await keep([NO_SUCH_FILM])).json());
    expect(answer).toEqual({ favourites: [], notSaved: [{ tmdbId: NO_SUCH_FILM, reason: "film-not-found" }] });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });

  it(`takes ${FAVOURITES_MAX} films, and refuses ${FAVOURITES_MAX + 1} before anything is written`, async () => {
    await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n", [FAVOURITES_MAX + 1]);
    const films = Array.from({ length: FAVOURITES_MAX + 1 }, (_, i) => 100001 + i);

    const full = await keep(films.slice(0, FAVOURITES_MAX));
    expect(full.status).toBe(200);
    expect(savedFavouritesAnswerSchema.parse(await full.json()).favourites).toHaveLength(FAVOURITES_MAX);
    const before = await everyRowOf(TESS);

    const over = await keep(films);
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual(CHECK);
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it(`is refused by the database too: no row can take place ${FAVOURITES_MAX}`, async () => {
    await keep([STALKER]);
    await expect(sql("insert into favourites (user_id, film_id, position) select $1, id, $2 from films where tmdb_id = $3", [TESS, FAVOURITES_MAX, SOLARIS])).rejects.toThrow(
      /favourites_position/,
    );
  });

  it("refuses a film named twice, a film that is not a TMDB id, and anything that is not a list of films", async () => {
    await keep([STALKER]);
    const before = await everyRowOf(TESS);
    for (const films of [[STALKER, STALKER], ["1398"], [-1], [1.5], [{ tmdbId: STALKER }], [null], "films", 7, undefined]) {
      const response = await keep(films);
      expect(response.status, JSON.stringify(films)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    for (const body of ["not json", null, [], { films: [STALKER], position: 0 }]) {
      expect((await keepBody(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await everyRowOf(TESS)).toBe(before);
  });
});

describe("rate limits", () => {
  const TOO_MANY = /^That’s too many in a short time\. Try again in \d+ (second|minute|hour)s?\.$/;

  /** A 429 in the shape of every other refusal, that says when to try again in words and in the header. */
  async function expectTooMany(response: Response, stretchSeconds: number): Promise<void> {
    expect(response.status).toBe(429);
    const wait = Number(response.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(stretchSeconds);
    expect(await response.json()).toEqual({ error: expect.stringMatching(TOO_MANY) });
  }

  it("stops setting favourites at the limit, writes nothing, and leaves another person alone", async () => {
    await keep([STALKER]);
    await as(MARA, () => keep([SOLARIS]));
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
    await fillLimit(database, "favourites-write", TESS);

    await expectTooMany(await as(TESS, () => keep([MIRROR])), RATE_LIMITS["favourites-write"].seconds);
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);

    expect((await as(MARA, () => keep([MIRROR]))).status).toBe(200);
    // Reading has a limit of its own.
    expect((await as(TESS, () => read())).status).toBe(200);
  });

  it("asks before the body is read: a request over the limit is a 429 whatever it carries", async () => {
    await fillLimit(database, "favourites-write", TESS);
    await expectTooMany(await keepBody("not json", MARA), RATE_LIMITS["favourites-write"].seconds);
  });

  it("lets the last write under the limit through, and stops the next", async () => {
    await fillLimit(database, "favourites-write", TESS, 1);
    expect((await keep([STALKER])).status).toBe(200);
    await expectTooMany(await keep([SOLARIS]), RATE_LIMITS["favourites-write"].seconds);
    expect(await favouritesOf(TESS)).toEqual([STALKER]);
  });

  it("counts the films it would fetch from TMDB, and asks for none of them when that is over", async () => {
    await keep([STALKER]);
    const before = await everyRowOf(TESS);
    await fillLimit(database, "films-fetch", TESS, 1);

    await expectTooMany(await keep([9001, 9002, STALKER]), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect(await everyRowOf(TESS)).toBe(before);
    // Films we already have cost nothing.
    expect((await keep([SOLARIS, MIRROR])).status).toBe(200);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await read(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, () => read())).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["favourites-write", "films-fetch", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    expect(await (await read()).json()).toEqual({ keptIn: "browser" });
    expect((await keep([STALKER])).status).toBe(503);
  });
});
