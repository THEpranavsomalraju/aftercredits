import { readdir, readFile } from "node:fs/promises";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { RATE_LIMITS, SAVED_BATCH_MAX, SAVED_FILMS_MAX } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { savedFilmSchema } from "@/lib/saved/model";
import { savedAnswerSchema, savedBatchAnswerSchema, savedFilmAnswerSchema } from "@/lib/saved/wire";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { DELETE, PUT } from "./[tmdbId]/route";
import { POST as batch } from "./batch/route";
import { GET } from "./route";

// The four routes for a person's own "Want to watch", against a real Postgres with our real migrations in it.
// Only the sign-in is made up. Two people, Tess and Mara: whatever Tess sends, Mara's rows must come out exactly
// as they were, and nothing Mara saved may ever reach Tess.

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
const SAVED = "http://localhost/api/v1/me/saved";
const STALKER = 1398;
const SOLARIS = 593;
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;
const CHECK = { error: "Check what you sent." };
const NOT_THERE = { error: "That film isn’t in Want to watch." };
const FULL = { error: "Want to watch is full. Remove a film first." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };

/** Stands in for TMDB. Nothing here reaches the real one. */
let tmdb: ReturnType<typeof testTmdb>;

/**
 * What a write sends. The header says whose list this browser is showing. Our pages send the id GET gave them,
 * so here it is the person who is signed in, unless a test says otherwise. `null` leaves the header out.
 */
function write(method: string, body?: unknown, showing: string | null = test.signedInAs): RequestInit {
  return {
    method,
    headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  };
}

/** The address may be anything a person can type, so it is text here and not a number. */
const at = (film: number | string) => ({ params: Promise.resolve({ tmdbId: String(film) }) });
// The route takes nothing from the request at all, not even its address. Next.js still hands it one, so the tests do too.
const list = (address = SAVED) => (GET as (request: Request) => Promise<Response>)(new Request(address));
const save = (film: number | string, body?: unknown, showing?: string | null) => PUT(new Request(`${SAVED}/${film}`, write("PUT", body, showing)), at(film));
const remove = (film: number | string, showing?: string | null) => DELETE(new Request(`${SAVED}/${film}`, write("DELETE", undefined, showing)), at(film));
const sendBatch = (body: unknown, showing?: string | null) => batch(new Request(`${SAVED}/batch`, write("POST", body, showing)));

/** One of each route, as four requests. */
const everyRoute = () => [list(), save(STALKER), remove(STALKER), sendBatch({ add: [{ tmdbId: SOLARIS }] })];
/** One of each route that writes. */
const everyWrite = (showing?: string | null) => [
  save(SOLARIS, undefined, showing),
  remove(STALKER, showing),
  sendBatch({ add: [{ tmdbId: SOLARIS }], remove: [STALKER] }, showing),
];

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const savedCount = async (person?: string) =>
  (await sql<{ films: number }>("select count(*)::int as films from saved_films where $1::uuid is null or user_id = $1", [person ?? null]))[0].films;

/** Every row of one person's saved films, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string[]> {
  const rows = await sql<{ row: string }>("select to_jsonb(saved_films)::text as row from saved_films where user_id = $1 order by film_id", [person]);
  return rows.map(({ row }) => row);
}

/** The TMDB ids on a person's list, as the route gives them, newest saved first. */
async function onListOf(person: string): Promise<number[]> {
  const answer = savedAnswerSchema.parse(await (await as(person, () => list())).json());
  return answer.keptIn === "account" ? answer.films.map((film) => film.tmdbId ?? 0) : [];
}

/** Fills a person's list with made-up films, TMDB ids 100001 and up, until it holds `films` of them. */
async function fill(person: string, films: number): Promise<void> {
  await sql("insert into profiles (id) values ($1) on conflict do nothing", [person]);
  await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n", [films]);
  await sql("insert into saved_films (user_id, film_id) select $1, id from films where tmdb_id between 100001 and 100000 + $2::int", [person, films]);
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, STALKER, { title: "Stalker", year: 1979, directors: ["Ana Reyes"], posterPath: "/stalker.jpg", accent: "#a1b2c3" });
  await addFilm(database, SOLARIS, { title: "Solaris" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting a profile takes what the person saved with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in ($1, $2)", [STALKER, SOLARIS]);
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
    await save(STALKER);
    const before = await everyRowOf(TESS);

    test.signedInAs = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyRowOf(TESS)).toEqual(before);
    expect(await savedCount()).toBe(1);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
    }
  });

  it("says the browser keeps the list where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    const [read, ...writes] = await Promise.all(everyRoute());
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Want to watch can’t be saved on this copy yet." });
    }
    expect(await savedCount()).toBe(0);
  });
});

describe("the guard against a changed account", () => {
  it("refuses every write that says it is showing another person's list, and writes nothing", async () => {
    await save(STALKER);
    await as(MARA, () => save(STALKER));
    const [tess, mara] = [await everyRowOf(TESS), await everyRowOf(MARA)];

    // Tess is signed in, and the page still shows Mara's list: Mara was signed in when it was read.
    for (const response of await Promise.all(as(TESS, () => everyWrite(MARA)))) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    expect(await everyRowOf(TESS)).toEqual(tess);
    expect(await everyRowOf(MARA)).toEqual(mara);
  });

  it("refuses every write that does not say whose list it is showing, and writes nothing", async () => {
    await save(STALKER);
    const before = await everyRowOf(TESS);
    for (const response of await Promise.all(everyWrite(null))) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await everyRowOf(TESS)).toEqual(before);
  });

  it("is never who the write is for: with the right header a film is still saved as the person signed in", async () => {
    expect((await save(STALKER, undefined, TESS)).status).toBe(201);
    expect(await savedCount(TESS)).toBe(1);
    expect(await savedCount(MARA)).toBe(0);
  });

  it("does not hold back reading, which changes nothing", async () => {
    expect((await list()).status).toBe(200);
  });
});

describe("GET /me/saved", () => {
  it("says who is asking and gives their films newest saved first, each in the shape the screens draw", async () => {
    await save(SOLARIS, { savedAt: "2026-10-01T10:00:00.000Z" });
    await save(STALKER, { savedAt: "2026-12-01T10:00:00.000Z" });

    const response = await list();
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(savedAnswerSchema.parse(answer)).toEqual(answer);
    expect(answer).toEqual({
      keptIn: "account",
      person: TESS,
      films: [
        {
          filmId: "tmdb-1398",
          tmdbId: STALKER,
          savedAt: "2026-12-01T10:00:00.000Z",
          title: "Stalker",
          inCatalogue: true,
          year: 1979,
          poster: "https://image.tmdb.org/t/p/w500/stalker.jpg",
          accent: "#a1b2c3",
        },
        { filmId: "tmdb-593", tmdbId: SOLARIS, savedAt: "2026-10-01T10:00:00.000Z", title: "Solaris", inCatalogue: true },
      ],
    });
    for (const film of answer.films) expect(savedFilmSchema.parse(film)).toEqual(film);
  });

  it("gives a person who saved nothing an empty list, and makes no row for them", async () => {
    expect(await (await list()).json()).toEqual({ keptIn: "account", person: TESS, films: [] });
    expect(await sql("select 1 from profiles")).toHaveLength(0);
  });

  it("holds a whole full list in one answer", async () => {
    await fill(TESS, SAVED_FILMS_MAX);
    const answer = savedAnswerSchema.parse(await (await list()).json());
    expect(answer.keptIn === "account" && answer.films).toHaveLength(SAVED_FILMS_MAX);
  });
});

describe("nobody else can read a person's Want to watch", () => {
  it("never gives one person what another saved, whatever the address says", async () => {
    await as(MARA, () => save(STALKER, { savedAt: "2026-11-02T19:30:00.000Z" }));
    await as(TESS, () => save(SOLARIS));

    // Every way of naming Mara in the address. None of them is read: the list is always the asker's own.
    const addresses = [SAVED, `${SAVED}?user=${MARA}`, `${SAVED}?userId=${MARA}`, `${SAVED}?person=${MARA}`, `${SAVED}?user_id=${MARA}&after=${MARA}`];
    for (const address of addresses) {
      const response = await as(TESS, () => list(address));
      const text = await response.text();
      const answer = savedAnswerSchema.parse(JSON.parse(text));
      expect(answer).toMatchObject({ keptIn: "account", person: TESS });
      expect(answer.keptIn === "account" && answer.films.map((film) => film.tmdbId)).toEqual([SOLARIS]);
      // Nothing of Mara's is anywhere in the answer: not her id, her film, or the moment she saved it.
      expect(text).not.toContain(MARA);
      expect(text).not.toContain("Stalker");
      expect(text).not.toContain("2026-11-02");
    }
  });

  it("gives no sign in any answer that someone else has saved the same film", async () => {
    // What each route answers for Tess while nobody else has saved anything.
    const alone = [await save(STALKER), await save(STALKER), await remove(STALKER), await remove(STALKER), await sendBatch({ add: [{ tmdbId: SOLARIS }], remove: [STALKER] })];
    const aloneAnswers = await Promise.all(alone.map(async (response) => [response.status, withoutMoments(await response.text())]));

    await sql("delete from profiles");
    await as(MARA, () => save(STALKER));
    await as(MARA, () => save(SOLARIS));
    test.signedInAs = TESS;
    const beside = [await save(STALKER), await save(STALKER), await remove(STALKER), await remove(STALKER), await sendBatch({ add: [{ tmdbId: SOLARIS }], remove: [STALKER] })];
    const besideAnswers = await Promise.all(beside.map(async (response) => [response.status, withoutMoments(await response.text())]));

    // Byte for byte the same, but for the clock.
    expect(besideAnswers).toEqual(aloneAnswers);
  });

  it("cannot take a film off another person's list, and answers as for a film nobody saved", async () => {
    await as(MARA, () => save(STALKER));
    const before = await everyRowOf(MARA);

    const response = await as(TESS, () => remove(STALKER));
    const nobodySaved = await as(TESS, () => remove(SOLARIS));
    expect([response.status, await response.json()]).toEqual([404, NOT_THERE]);
    expect([nobodySaved.status, await nobodySaved.json()]).toEqual([404, NOT_THERE]);

    const batched = await as(TESS, () => sendBatch({ remove: [STALKER] }));
    expect(await batched.json()).toEqual({ saved: [], removed: [], notSaved: [{ tmdbId: STALKER, reason: "not-found" }] });
    expect(await everyRowOf(MARA)).toEqual(before);
  });

  it("saves as the person who is signed in, whoever the body names, or refuses the body", async () => {
    await as(MARA, () => save(SOLARIS));
    const before = await everyRowOf(MARA);

    // A body that names a person is refused, on both routes that take one.
    for (const named of [{ userId: MARA }, { user_id: MARA }, { person: MARA }]) {
      expect((await as(TESS, () => save(STALKER, named))).status).toBe(400);
      expect((await as(TESS, () => sendBatch({ add: [{ tmdbId: STALKER, ...named }] }))).status).toBe(400);
      expect((await as(TESS, () => sendBatch({ add: [{ tmdbId: STALKER }], ...named }))).status).toBe(400);
    }
    expect(await savedCount(TESS)).toBe(0);

    expect((await as(TESS, () => save(STALKER))).status).toBe(201);
    expect(await sql("select user_id from saved_films order by saved_at desc limit 1")).toEqual([{ user_id: TESS }]);
    expect(await everyRowOf(MARA)).toEqual(before);
  });

  it("has no route outside /me that reads what a person saved", async () => {
    // Every route file of the API. Only the ones under me/saved may reach the library that reads saved films,
    // and that library has no function that takes anyone's id but the asker's.
    const files = (await readdir("app/api", { recursive: true })).filter((file) => /(^|\/)route\.ts$/.test(file));
    expect(files.length).toBeGreaterThan(5);
    const reaching: string[] = [];
    for (const file of files) {
      const source = await readFile(`app/api/${file}`, "utf8");
      if (/lib\/saved\/database|saved_films|savedFilms/.test(source)) reaching.push(file);
    }
    expect(reaching.sort()).toEqual(["v1/me/saved/[tmdbId]/route.ts", "v1/me/saved/batch/route.ts", "v1/me/saved/route.ts"]);

    // And each of those gives the library the id of whoever is signed in, and nothing else, as the person.
    for (const file of reaching) {
      const source = await readFile(`app/api/${file}`, "utf8");
      const calls = [...source.matchAll(/\b(listSavedFilms|addSavedFilm|removeSavedFilm|saveSavedBatch)\(([^,)]+)/g)];
      expect(calls.length).toBeGreaterThan(0);
      for (const [, , person] of calls) expect(person.trim()).toBe("user.id");
    }
  });
});

/** An answer with every moment taken out, so two answers made at different times can be compared. */
function withoutMoments(text: string): string {
  return text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z/g, "a moment");
}

describe("PUT /me/saved/:tmdbId", () => {
  it("saves a film as the person who is signed in, and answers 201 with it", async () => {
    const response = await save(STALKER);
    expect(response.status).toBe(201);
    const answer = savedFilmAnswerSchema.parse(await response.json());
    expect(answer.film).toMatchObject({ filmId: "tmdb-1398", tmdbId: STALKER, title: "Stalker", inCatalogue: true });
    expect(Math.abs(Date.parse(answer.film.savedAt) - Date.now())).toBeLessThan(60_000);
    expect(await sql("select user_id from saved_films")).toEqual([{ user_id: TESS }]);
  });

  it("answers with the row as the database saved it, not with what was sent", async () => {
    await database.$client.exec(`
      create function saved_a_day_earlier() returns trigger language plpgsql as $$
      begin new.saved_at := new.saved_at - interval '1 day'; return new; end $$;
      create trigger saved_a_day_earlier before insert on saved_films for each row execute function saved_a_day_earlier();`);
    try {
      const response = await save(STALKER, { savedAt: "2026-11-02T19:30:00.000Z" });
      expect(await response.json()).toMatchObject({ film: { savedAt: "2026-11-01T19:30:00.000Z" } });
    } finally {
      await database.$client.exec("drop trigger saved_a_day_earlier on saved_films; drop function saved_a_day_earlier();");
    }
  });

  it("saves the same film once, and answers a second send with 200 and the row that was there", async () => {
    const first = await save(STALKER, { savedAt: "2026-11-02T19:30:00.000Z" });
    const before = await everyRowOf(TESS);
    const second = await save(STALKER, { savedAt: "2026-12-12T08:00:00.000Z" });

    expect([first.status, second.status]).toEqual([201, 200]);
    expect(await second.json()).toEqual(await first.json());
    expect(await everyRowOf(TESS)).toEqual(before);
  });

  it("saves one film when two identical requests arrive at the same moment", async () => {
    const responses = await Promise.all([save(STALKER), save(STALKER)]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(await savedCount(TESS)).toBe(1);
  });

  it("keeps the moment a film was saved somewhere else first, and never one that has not happened yet", async () => {
    expect(await (await save(STALKER, { savedAt: "2019-05-04T10:00:00.000Z" })).json()).toMatchObject({ film: { savedAt: "2019-05-04T10:00:00.000Z" } });
    const { film } = savedFilmAnswerSchema.parse(await (await save(SOLARIS, { savedAt: "2999-01-01T00:00:00.000Z" })).json());
    expect(Date.parse(film.savedAt)).toBeLessThanOrEqual(Date.now());
  });

  it("refuses film 501 with a 409, also when two arrive together, and still answers for a film already there", async () => {
    await fill(TESS, SAVED_FILMS_MAX - 1);
    const responses = await Promise.all([save(STALKER), save(SOLARIS)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const refused = responses.find((response) => response.status === 409)!;
    expect(await refused.json()).toEqual(FULL);
    expect(await savedCount(TESS)).toBe(SAVED_FILMS_MAX);

    // A film already on the full list is not a new film.
    expect((await save(100001)).status).toBe(200);
    // One person's full list is nothing to another person.
    expect((await as(MARA, () => save(STALKER))).status).toBe(201);
  });

  it("saves a film we do not have yet from TMDB, and then puts it on the list", async () => {
    const response = await save(NEW_FILM);
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ film: { filmId: `tmdb-${NEW_FILM}`, tmdbId: NEW_FILM, title: `Made-up film ${NEW_FILM}` } });
    expect(tmdb.asked).toEqual([NEW_FILM]);
  });

  it("says a film TMDB does not have was not found, and writes nothing", async () => {
    const response = await save(NO_SUCH_FILM);
    expect([response.status, await response.json()]).toEqual([404, { error: "That film wasn’t found. Pick it again." }]);
    expect(await savedCount()).toBe(0);
    expect(await sql("select 1 from profiles")).toHaveLength(0);
  });

  it("says a film did not load when TMDB is down, and writes nothing", async () => {
    const response = await save(FILM_TMDB_FAILS_FOR);
    expect([response.status, await response.json()]).toEqual([503, { error: "That film didn’t load. Try again." }]);
    expect(await savedCount()).toBe(0);
    expect(await sql("select 1 from profiles")).toHaveLength(0);
  });

  it("refuses an address that is not a TMDB id before anything is asked", async () => {
    const addresses = ["0", "-5", "1.5", "1e3", "0x10", "01398", " 1398", "1398abc", "abc", "tmdb-1398", "9999999999", "1398;drop table saved_films", "%27", TESS];
    for (const address of addresses) {
      const response = await save(address);
      expect([address, response.status, await response.json()]).toEqual([address, 400, CHECK]);
      expect((await remove(address)).status).toBe(400);
    }
    expect(tmdb.asked).toEqual([]);
    expect(await savedCount()).toBe(0);
  });

  it("refuses a body that is not what a save carries", async () => {
    const bodies = [
      "not json",
      "[]",
      "null",
      '"2026-11-02T19:30:00.000Z"',
      { savedAt: "yesterday" },
      { savedAt: "2026-11-02" },
      { savedAt: 1730000000000 },
      { savedAt: "0000-01-01T00:00:00.000Z" },
      { savedAt: "1700-01-01T00:00:00.000Z" },
      { savedAt: null },
      { tmdbId: SOLARIS },
      { title: "A title of the sender's own" },
    ];
    for (const body of bodies) {
      const response = await save(STALKER, body);
      expect([body, response.status, await response.json()]).toEqual([body, 400, CHECK]);
    }
    expect(await savedCount()).toBe(0);
  });

  it("takes the film from the address and nothing about it from the body", async () => {
    // The title, poster and the rest come from the film's own row, so nobody can put words on another person's screen through a list.
    expect((await save(STALKER, { title: "Not Stalker" })).status).toBe(400);
    expect(await (await save(STALKER)).json()).toMatchObject({ film: { title: "Stalker" } });
  });
});

describe("DELETE /me/saved/:tmdbId", () => {
  it("takes the film off the person's own list, and answers 404 once it is gone", async () => {
    await save(STALKER);
    await save(SOLARIS);

    const response = await remove(STALKER);
    expect([response.status, await response.json()]).toEqual([200, { removed: STALKER }]);
    expect(await onListOf(TESS)).toEqual([SOLARIS]);

    const again = await remove(STALKER);
    expect([again.status, await again.json()]).toEqual([404, NOT_THERE]);
  });

  it("answers 404 for a film we have no row for, without asking TMDB", async () => {
    const response = await remove(NEW_FILM);
    expect([response.status, await response.json()]).toEqual([404, NOT_THERE]);
    expect(tmdb.asked).toEqual([]);
  });

  it("makes no row for a person who had none", async () => {
    await remove(STALKER);
    expect(await sql("select 1 from profiles")).toHaveLength(0);
  });
});

describe("POST /me/saved/batch", () => {
  it("adds and takes off together, and answers with the rows as saved", async () => {
    await save(STALKER, { savedAt: "2026-10-01T10:00:00.000Z" });

    const response = await sendBatch({ add: [{ tmdbId: SOLARIS, savedAt: "2026-11-01T10:00:00.000Z" }, { tmdbId: NEW_FILM }], remove: [STALKER] });
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(savedBatchAnswerSchema.parse(answer)).toEqual(answer);
    expect(answer.removed).toEqual([STALKER]);
    expect(answer.notSaved).toEqual([]);
    expect(answer.saved.map((film: { tmdbId: number }) => film.tmdbId).sort()).toEqual([SOLARIS, NEW_FILM].sort());
    expect(answer.saved.find((film: { tmdbId: number }) => film.tmdbId === SOLARIS)).toMatchObject({ savedAt: "2026-11-01T10:00:00.000Z", title: "Solaris" });
    expect((await onListOf(TESS)).sort()).toEqual([SOLARIS, NEW_FILM].sort());
  });

  it("answers a film that was saved already with the row that was there, untouched", async () => {
    await save(STALKER, { savedAt: "2026-10-01T10:00:00.000Z" });
    const before = await everyRowOf(TESS);

    const answer = await (await sendBatch({ add: [{ tmdbId: STALKER, savedAt: "2026-12-01T10:00:00.000Z" }] })).json();
    expect(answer).toMatchObject({ saved: [{ tmdbId: STALKER, savedAt: "2026-10-01T10:00:00.000Z" }], removed: [], notSaved: [] });
    expect(await everyRowOf(TESS)).toEqual(before);
  });

  it("holds the most films a batch may, and the same batch sent twice saves them once", async () => {
    const add = Array.from({ length: SAVED_BATCH_MAX }, (_, i) => ({ tmdbId: 200001 + i }));
    await sql("insert into films (tmdb_id, title) select 200000 + n, 'Batch ' || n from generate_series(1, $1::int) n", [SAVED_BATCH_MAX]);

    const first = await (await sendBatch({ add })).json();
    const second = await (await sendBatch({ add })).json();
    expect(first.saved).toHaveLength(SAVED_BATCH_MAX);
    expect(first.notSaved).toEqual([]);
    expect(second.saved).toHaveLength(SAVED_BATCH_MAX);
    expect(await savedCount(TESS)).toBe(SAVED_BATCH_MAX);
  });

  it("refuses a batch of more than the most, counting what it adds and what it takes off together, and saves none of it", async () => {
    const ids = Array.from({ length: SAVED_BATCH_MAX + 1 }, (_, i) => 200001 + i);
    const tooMany = [
      { add: ids.map((tmdbId) => ({ tmdbId })) },
      { remove: ids },
      { add: ids.slice(0, SAVED_BATCH_MAX).map((tmdbId) => ({ tmdbId })), remove: [STALKER] },
      { add: [{ tmdbId: STALKER }], remove: ids.slice(0, SAVED_BATCH_MAX) },
    ];
    for (const body of tooMany) {
      const response = await sendBatch(body);
      expect([response.status, await response.json()]).toEqual([400, CHECK]);
    }
    expect(tmdb.asked).toEqual([]);
    expect(await savedCount()).toBe(0);
  });

  it("names the films past the limit as full, saves the ones that fit, and lets what it takes off make room", async () => {
    await fill(TESS, SAVED_FILMS_MAX - 1);
    const answer = await (await sendBatch({ add: [{ tmdbId: STALKER }, { tmdbId: SOLARIS }, { tmdbId: 100001 }] })).json();
    expect(answer.saved.map((film: { tmdbId: number }) => film.tmdbId).sort()).toEqual([STALKER, 100001].sort());
    expect(answer.notSaved).toEqual([{ tmdbId: SOLARIS, reason: "full" }]);
    expect(await savedCount(TESS)).toBe(SAVED_FILMS_MAX);

    // The list is full. A batch that takes one off and adds one fits.
    const swapped = await (await sendBatch({ add: [{ tmdbId: SOLARIS }], remove: [100002] })).json();
    expect(swapped).toMatchObject({ removed: [100002], notSaved: [], saved: [{ tmdbId: SOLARIS }] });
    expect(await savedCount(TESS)).toBe(SAVED_FILMS_MAX);
  });

  it("never passes the limit when two batches arrive together", async () => {
    await fill(TESS, SAVED_FILMS_MAX - 1);
    const answers = await Promise.all(
      [STALKER, SOLARIS].map(async (tmdbId) => (await sendBatch({ add: [{ tmdbId }] })).json() as Promise<{ saved: unknown[]; notSaved: unknown[] }>),
    );
    expect(answers.map((answer) => answer.saved.length).sort()).toEqual([0, 1]);
    expect(await savedCount(TESS)).toBe(SAVED_FILMS_MAX);
  });

  it("saves the films it does not have yet, names the one TMDB failed for and the one TMDB does not have, and saves the rest", async () => {
    const answer = await (
      await sendBatch({ add: [{ tmdbId: NEW_FILM }, { tmdbId: FILM_TMDB_FAILS_FOR }, { tmdbId: NO_SUCH_FILM }, { tmdbId: STALKER }] })
    ).json();
    expect(answer.saved.map((film: { tmdbId: number }) => film.tmdbId).sort()).toEqual([STALKER, NEW_FILM].sort());
    expect(answer.notSaved).toEqual([
      { tmdbId: FILM_TMDB_FAILS_FOR, reason: "film-unavailable" },
      { tmdbId: NO_SUCH_FILM, reason: "film-not-found" },
    ]);
  });

  it("names a film to take off that was not on the list, and takes off the rest", async () => {
    await save(STALKER);
    const answer = await (await sendBatch({ remove: [STALKER, SOLARIS, NEW_FILM] })).json();
    expect(answer).toEqual({
      saved: [],
      removed: [STALKER],
      notSaved: [
        { tmdbId: SOLARIS, reason: "not-found" },
        { tmdbId: NEW_FILM, reason: "not-found" },
      ],
    });
    expect(tmdb.asked).toEqual([]);
  });

  it("leaves no profile row behind when none of its films is saved", async () => {
    await sendBatch({ add: [{ tmdbId: NO_SUCH_FILM }], remove: [STALKER] });
    expect(await sql("select 1 from profiles")).toHaveLength(0);
  });

  it("refuses the whole batch when one part of it is not what a batch carries, and saves none of it", async () => {
    const bodies = [
      "not json",
      "[]",
      { add: [{ tmdbId: STALKER }, { tmdbId: STALKER }] },
      { remove: [STALKER, STALKER] },
      { add: [{ tmdbId: STALKER }], remove: [STALKER] },
      { add: [{ tmdbId: STALKER }, { tmdbId: "593" }] },
      { add: [{ tmdbId: STALKER }, { tmdbId: 0 }] },
      { add: [{ tmdbId: STALKER }, { tmdbId: 1.5 }] },
      { add: [{ tmdbId: STALKER, savedAt: "soon" }] },
      { add: [{ tmdbId: STALKER, title: "Not Stalker" }] },
      { add: [STALKER] },
      { remove: [{ tmdbId: STALKER }] },
      { add: [{ tmdbId: STALKER }], change: [] },
    ];
    for (const body of bodies) {
      const response = await sendBatch(body);
      expect([body, response.status, await response.json()]).toEqual([body, 400, CHECK]);
    }
    expect(await savedCount()).toBe(0);
  });

  it("does nothing, and says so, for a batch of nothing", async () => {
    expect(await (await sendBatch({})).json()).toEqual({ saved: [], removed: [], notSaved: [] });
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

  it("stops saving and removing one film at the limit, writes nothing, and leaves another person alone", async () => {
    await save(STALKER);
    await as(MARA, () => save(STALKER));
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
    await fillLimit(database, "saved-write", TESS);

    for (const send of [() => save(SOLARIS), () => remove(STALKER)]) {
      await expectTooMany(await as(TESS, send), RATE_LIMITS["saved-write"].seconds);
    }
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);

    expect((await as(MARA, () => save(SOLARIS))).status).toBe(201);
    // Reading and batches have limits of their own.
    expect((await as(TESS, () => list())).status).toBe(200);
    expect((await sendBatch({ add: [{ tmdbId: SOLARIS }] })).status).toBe(200);
  });

  it("asks before the body is read: a request over the limit is a 429 whatever it carries", async () => {
    await fillLimit(database, "saved-write", TESS);
    await expectTooMany(await save("not-a-film", "not json", null), RATE_LIMITS["saved-write"].seconds);
    await fillLimit(database, "saved-batch", TESS);
    await expectTooMany(await sendBatch("not json", MARA), RATE_LIMITS["saved-batch"].seconds);
  });

  it("lets the last save under the limit through, and stops the next", async () => {
    await fillLimit(database, "saved-write", TESS, 1);
    expect((await save(STALKER)).status).toBe(201);
    await expectTooMany(await save(SOLARIS), RATE_LIMITS["saved-write"].seconds);
    expect(await savedCount(TESS)).toBe(1);
  });

  it("stops batches at their own limit, and saves nothing of the one refused", async () => {
    await fillLimit(database, "saved-batch", TESS);
    await expectTooMany(await sendBatch({ add: [{ tmdbId: STALKER }] }), RATE_LIMITS["saved-batch"].seconds);
    expect(await savedCount()).toBe(0);
    expect((await save(STALKER)).status).toBe(201);
  });

  it("counts the films a batch would fetch from TMDB, and asks for none of them when that is over", async () => {
    await fillLimit(database, "films-fetch", TESS, 2);

    // Three films we do not have, with room for two.
    await expectTooMany(await sendBatch({ add: [9001, 9002, 9003, STALKER].map((tmdbId) => ({ tmdbId })) }), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect(await savedCount()).toBe(0);

    // Films we already have cost nothing.
    expect((await sendBatch({ add: [{ tmdbId: STALKER }, { tmdbId: SOLARIS }] })).status).toBe(200);
    expect(tmdb.asked).toEqual([]);
  });

  it("counts the film one save would fetch toward the same limit", async () => {
    await fillLimit(database, "films-fetch", TESS);
    await expectTooMany(await save(NEW_FILM), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect((await save(STALKER)).status).toBe(201);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await list(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, () => list())).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["saved-write", "saved-batch", "films-fetch", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    const [read, ...writes] = await Promise.all(everyRoute());
    expect(await read.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) expect(response.status).toBe(503);
  });

  it("never stops a full Want to watch sent in batches, taken back, and sent again", async () => {
    const batches = Math.ceil(SAVED_FILMS_MAX / SAVED_BATCH_MAX);
    for (let n = 0; n < 3 * batches; n++) expect((await sendBatch({ add: [{ tmdbId: STALKER }] })).status).toBe(200);
  });
});
