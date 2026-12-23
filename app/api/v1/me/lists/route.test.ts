import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { LIST_DESCRIPTION_MAX_CHARS, LIST_FILMS_MAX, LIST_NAME_MAX_CHARS, LIST_NOTE_MAX_CHARS, LISTS_API_PAGE_SIZE, LISTS_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { listAnswerSchema, listFilmsAnswerSchema, listsAnswerSchema, type AccountList } from "@/lib/lists/wire";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { PUT as putFilms } from "./[id]/films/route";
import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

// The five routes for a person's own lists, against a real Postgres with our real migrations in it. Only the
// sign-in is made up. Two people, Tess and Mara: whatever Tess sends, Mara's rows must come out exactly as they
// were, and Tess must never be able to tell a list of Mara's from a list nobody has.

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
const LISTS = "http://localhost/api/v1/me/lists";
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
const NOT_FOUND = { error: "That list wasn’t found." };
const FULL = { error: "You have as many lists as an account holds. Delete one first." };
const TAKEN = { error: "That list wasn’t saved. Reload the page and make it again." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** A list of Tess's, a list of Mara's, and an id nobody has. */
const [HERS, MARAS, NOBODYS] = [id(1), id(2), id(3)];

let tmdb: ReturnType<typeof testTmdb>;

/** What a write sends. The header says whose lists this browser is showing. `null` leaves the header out. */
function write(method: string, body?: unknown, showing: string | null = test.signedInAs): RequestInit {
  return {
    method,
    headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  };
}

/** The address may be anything a person can type. */
const at = (list: string) => ({ params: Promise.resolve({ id: list }) });
const read = (query = "") => GET(new Request(`${LISTS}${query}`));
const make = (body: unknown, showing?: string | null) => POST(new Request(LISTS, write("POST", body, showing)));
const change = (list: string, body: unknown, showing?: string | null) => PATCH(new Request(`${LISTS}/${list}`, write("PATCH", body, showing)), at(list));
const remove = (list: string, showing?: string | null) => DELETE(new Request(`${LISTS}/${list}`, write("DELETE", undefined, showing)), at(list));
const setFilms = (list: string, films: unknown, showing?: string | null) =>
  putFilms(new Request(`${LISTS}/${list}/films`, write("PUT", { films }, showing)), at(list));

/** One of each route, as five requests. The read is first. */
const everyRoute = () => [read(), make({ id: NOBODYS, name: "New" }), change(HERS, { name: "Renamed" }), remove(HERS), setFilms(HERS, [{ tmdbId: SOLARIS }])];
/** One of each route that writes. */
const everyWrite = (showing?: string | null) => [
  make({ id: NOBODYS, name: "New" }, showing),
  change(HERS, { name: "Renamed" }, showing),
  remove(HERS, showing),
  setFilms(HERS, [{ tmdbId: SOLARIS }], showing),
];
/** Every route that names a list in its address, asked about one list. */
const everyRouteWithAnId = (list: string) => [change(list, { name: "Mine now" }), remove(list), setFilms(list, [{ tmdbId: SOLARIS, note: "Mine." }])];

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const listCount = async (person?: string) =>
  (await sql<{ n: number }>("select count(*)::int as n from lists where $1::uuid is null or user_id = $1", [person ?? null]))[0].n;

/** Every list one person has and every film in them, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    `select coalesce(jsonb_agg(to_jsonb(lists) || jsonb_build_object('films',
       (select jsonb_agg(to_jsonb(list_films) order by position) from list_films where list_id = lists.id)) order by lists.id)::text, 'no rows') as rows
     from lists where user_id = $1`,
    [person],
  );
  return found.rows;
}

/** Everything about an answer a person could tell two answers apart by. */
async function whole(response: Response) {
  return { status: response.status, body: await response.text(), headers: [...response.headers.entries()].sort() };
}

/** Every list a person has, read through the route, page after page. */
async function listsOf(person: string): Promise<AccountList[]> {
  const all: AccountList[] = [];
  let next: string | null = null;
  do {
    const answer = listsAnswerSchema.parse(await (await as(person, () => read(next ? `?after=${next}` : ""))).json());
    if (answer.keptIn !== "account") return [];
    all.push(...answer.lists);
    next = answer.next;
  } while (next);
  return all;
}

/** Tess and Mara each with one list that holds Stalker with a note. */
async function oneListEach(): Promise<void> {
  expect((await as(MARA, () => make({ id: MARAS, name: "Mara’s secret list", description: "Nobody may read this." }))).status).toBe(201);
  expect((await as(MARA, () => setFilms(MARAS, [{ tmdbId: STALKER, note: "Mara’s private note." }]))).status).toBe(200);
  expect((await as(TESS, () => make({ id: HERS, name: "Tess’s list" }))).status).toBe(201);
  expect((await as(TESS, () => setFilms(HERS, [{ tmdbId: STALKER, note: "Hers." }]))).status).toBe(200);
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
  // Deleting a profile takes the person's lists with it.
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
    await oneListEach();
    const before = await everyRowOf(TESS);

    test.signedInAs = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyRowOf(TESS)).toBe(before);
    expect(await listCount()).toBe(2);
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

  it("says the browser keeps the lists where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    const [reading, ...writes] = await Promise.all(everyRoute());
    expect(reading.status).toBe(200);
    expect(await reading.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Lists can’t be saved on this copy yet." });
    }
    expect(await listCount()).toBe(0);
  });
});

describe("the guard against a changed account", () => {
  it("refuses every write that says it is showing another person's lists, and writes nothing", async () => {
    await oneListEach();
    const [tess, mara] = [await everyRowOf(TESS), await everyRowOf(MARA)];

    // Tess is signed in, and the page still shows Mara's lists: Mara was signed in when they were read.
    for (const response of await Promise.all(as(TESS, () => everyWrite(MARA)))) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    expect(await everyRowOf(TESS)).toBe(tess);
    expect(await everyRowOf(MARA)).toBe(mara);
  });

  it("refuses every write that does not say whose lists it is showing, and writes nothing", async () => {
    await oneListEach();
    const before = await everyRowOf(TESS);
    for (const response of await Promise.all(as(TESS, () => everyWrite(null)))) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it("is never who the write is for: with the right header a list is still made as the person signed in", async () => {
    expect((await make({ id: HERS, name: "Hers" }, TESS)).status).toBe(201);
    expect(await listCount(TESS)).toBe(1);
    expect(await listCount(MARA)).toBe(0);
  });
});

describe("nobody else can read or change a person's list", () => {
  it("answers Tess about Mara's list exactly as about an id nobody has: the same status, body and headers, on every route with an id", async () => {
    await oneListEach();
    const before = await everyRowOf(MARA);

    const forMaras = await Promise.all((await Promise.all(as(TESS, () => everyRouteWithAnId(MARAS)))).map(whole));
    const forNobodys = await Promise.all((await Promise.all(as(TESS, () => everyRouteWithAnId(NOBODYS)))).map(whole));
    expect(forMaras).toEqual(forNobodys);
    for (const answer of forMaras) {
      expect(answer.status).toBe(404);
      expect(JSON.parse(answer.body)).toEqual(NOT_FOUND);
    }
    // Mara's list, its films and their notes are as they were, byte for byte.
    expect(await everyRowOf(MARA)).toBe(before);
    expect(await everyRowOf(TESS)).not.toContain("Mine");
  });

  it("answers text that could never be a list's id the same way, and never passes it to the database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const nobodys = await Promise.all((await Promise.all(everyRouteWithAnId(NOBODYS))).map(whole));
    for (const address of ["1", "not-a-list", "' or 1=1 --", `${NOBODYS}x`, "../lists"]) {
      expect(await Promise.all((await Promise.all(everyRouteWithAnId(address))).map(whole))).toEqual(nobodys);
    }
    expect(console.error).not.toHaveBeenCalled();
  });

  it("never gives Tess a list of Mara's, or any word of one, whatever she asks for", async () => {
    await oneListEach();
    const answers = [
      await as(TESS, () => read()),
      await as(TESS, () => read(`?after=${id(0)}`)),
      await as(TESS, () => read(`?after=${HERS}`)),
      await as(TESS, () => read(`?person=${MARA}&user_id=${MARA}`)),
      ...(await Promise.all(as(TESS, () => everyRouteWithAnId(MARAS)))),
      await as(TESS, () => make({ id: MARAS, name: "Mine now" })),
    ];
    for (const answer of answers) {
      const text = await answer.text();
      expect(text).not.toMatch(/Mara|secret|Nobody may read|private note/);
      expect(text).not.toContain(MARA);
      expect(text).not.toContain(MARAS);
    }
  });

  it("refuses to make a list under an id that is Mara's, says no more than that, and changes nothing of hers", async () => {
    await oneListEach();
    const before = await everyRowOf(MARA);
    const response = await as(TESS, () => make({ id: MARAS, name: "Mine now" }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual(TAKEN);
    expect(await everyRowOf(MARA)).toBe(before);
    expect(await listCount(TESS)).toBe(1);
  });

  it("makes and changes lists as the person who is signed in, whoever the body names, or refuses the body", async () => {
    await oneListEach();
    const before = await everyRowOf(MARA);
    for (const named of [{ userId: MARA }, { user_id: MARA }, { person: MARA }, { only_me: false }]) {
      expect((await as(TESS, () => make({ id: NOBODYS, name: "New", ...named }))).status).toBe(400);
      expect((await as(TESS, () => change(HERS, { name: "Renamed", ...named }))).status).toBe(400);
    }
    // A new list is always only its owner's to read. Letting others read it is a change made afterwards.
    expect((await as(TESS, () => make({ id: NOBODYS, name: "New", onlyMe: false }))).status).toBe(400);
    expect(await listCount(TESS)).toBe(1);
    expect(await everyRowOf(MARA)).toBe(before);
  });

  it("gives no account id but the asker's own in any answer", async () => {
    await oneListEach();
    const answers = [await as(TESS, () => read()), await as(TESS, () => change(HERS, { ranked: true })), await as(TESS, () => setFilms(HERS, [{ tmdbId: SOLARIS }]))];
    for (const answer of answers) {
      const text = await answer.text();
      expect(text).not.toContain(MARA);
      expect(text).not.toMatch(/user_?id/i);
    }
  });
});

describe("GET /me/lists", () => {
  it("gives the person their lists with every film, in the shape the screens draw, and says whose they are", async () => {
    await oneListEach();
    const response = await as(TESS, () => read());
    expect(response.status).toBe(200);
    const answer = listsAnswerSchema.parse(await response.json());
    expect(answer).toMatchObject({
      keptIn: "account",
      person: TESS,
      next: null,
      lists: [{ id: HERS, name: "Tess’s list", description: "", ranked: false, onlyMe: true, entries: [{ note: "Hers.", film: { filmId: "tmdb-1398", tmdbId: STALKER, title: "Stalker" } }] }],
    });
  });

  it(`gives ${LISTS_API_PAGE_SIZE} lists a page, and every list once across the pages`, async () => {
    const made = LISTS_API_PAGE_SIZE + 2;
    for (let n = 10; n < 10 + made; n++) expect((await make({ id: id(n), name: `List ${n}` })).status).toBe(201);
    const first = listsAnswerSchema.parse(await (await read()).json());
    expect(first).toMatchObject({ keptIn: "account", next: id(10 + LISTS_API_PAGE_SIZE - 1) });
    expect((await listsOf(TESS)).map((list) => list.id)).toEqual(Array.from({ length: made }, (_, i) => id(10 + i)));
  });

  it("gives a person with no lists none, and makes no row for them", async () => {
    expect(await (await read()).json()).toEqual({ keptIn: "account", person: TESS, lists: [], next: null });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });

  it("refuses an `after` that is not a list's id", async () => {
    for (const after of ["1", "x", "' or 1=1 --"]) {
      const response = await read(`?after=${encodeURIComponent(after)}`);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
  });
});

describe("POST /me/lists", () => {
  it("makes a list that is only its owner's to read, and answers 201 with the row that was saved", async () => {
    const response = await make({ id: HERS, name: "  Slow   cinema ", description: " Long takes. ", ranked: true, createdAt: "2026-11-02T19:30:00.000Z" });
    expect(response.status).toBe(201);
    const { list } = listAnswerSchema.parse(await response.json());
    expect(list).toMatchObject({ id: HERS, name: "Slow cinema", description: "Long takes.", ranked: true, onlyMe: true, createdAt: "2026-11-02T19:30:00.000Z", entries: [] });
    expect(await sql("select user_id, only_me from lists")).toEqual([{ user_id: TESS, only_me: true }]);
  });

  it("makes the same id once, and answers a second send with 200 and the list that was there", async () => {
    await oneListEach();
    const before = await everyRowOf(TESS);
    const again = await as(TESS, () => make({ id: HERS, name: "Another name", ranked: true }));
    expect(again.status).toBe(200);
    expect(listAnswerSchema.parse(await again.json()).list).toMatchObject({ name: "Tess’s list", ranked: false, entries: [{ note: "Hers." }] });
    expect(await everyRowOf(TESS)).toBe(before);
    expect(await listCount(TESS)).toBe(1);
  });

  it(`refuses list ${LISTS_MAX + 1}, also when two arrive together, and still answers for one that is there`, async () => {
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into lists (id, user_id, name) select ('00000000-0000-4000-8000-' || lpad((100 + n)::text, 12, '0'))::uuid, $1, 'List ' || n from generate_series(1, $2::int) n", [TESS, LISTS_MAX - 1]);

    const together = await Promise.all([make({ id: id(1), name: "One" }), make({ id: id(2), name: "Two" }), make({ id: id(3), name: "Three" })]);
    expect(together.map((response) => response.status).sort()).toEqual([201, 409, 409]);
    for (const response of together) if (response.status === 409) expect(await response.json()).toEqual(FULL);
    expect(await listCount(TESS)).toBe(LISTS_MAX);
    expect((await make({ id: id(101), name: "There already" })).status).toBe(200);
  });

  it("cuts a name and a description to the longest allowed, as the browser does", async () => {
    const response = await make({ id: HERS, name: "n".repeat(LIST_NAME_MAX_CHARS + 20), description: "d".repeat(LIST_DESCRIPTION_MAX_CHARS + 20) });
    expect(response.status).toBe(201);
    const { list } = listAnswerSchema.parse(await response.json());
    expect(list.name).toHaveLength(LIST_NAME_MAX_CHARS);
    expect(list.description).toHaveLength(LIST_DESCRIPTION_MAX_CHARS);
  });

  it("asks for a name when the name has no words", async () => {
    for (const name of ["", "   ", "\u00A0\u2003\n\t"]) {
      const response = await make({ id: HERS, name });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Give the list a name." });
    }
    expect(await listCount()).toBe(0);
  });

  it("refuses what is not a list, and writes nothing", async () => {
    const bad = [
      "not json",
      null,
      [],
      {},
      { name: "No id" },
      { id: "1", name: "Bad id" },
      { id: HERS },
      { id: HERS, name: 7 },
      { id: HERS, name: "A", ranked: "yes" },
      { id: HERS, name: "A", createdAt: "yesterday" },
      { id: HERS, name: "A", createdAt: "0001-01-01T00:00:00.000Z" },
      { id: HERS, name: "A", entries: [] },
      { id: HERS, name: "A", updatedAt: "2026-11-02T19:30:00.000Z" },
    ];
    for (const body of bad) {
      const response = await make(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await listCount()).toBe(0);
  });
});

describe("PATCH /me/lists/:id", () => {
  it("changes only what was sent, and answers with the list as saved, films and all", async () => {
    await oneListEach();
    const response = await as(TESS, () => change(HERS, { name: " Renamed  list " }));
    expect(response.status).toBe(200);
    expect(listAnswerSchema.parse(await response.json()).list).toMatchObject({ id: HERS, name: "Renamed list", description: "", ranked: false, onlyMe: true, entries: [{ note: "Hers." }] });
    expect(listAnswerSchema.parse(await (await change(HERS, { description: "Now described.", ranked: true })).json()).list).toMatchObject({
      name: "Renamed list",
      description: "Now described.",
      ranked: true,
    });
  });

  it("refuses a change of nothing, a name with no words, and anything that is not a part of a list", async () => {
    await oneListEach();
    const before = await everyRowOf(TESS);
    for (const body of ["not json", null, {}, { ranked: 1 }, { id: NOBODYS }, { createdAt: "2026-11-02T19:30:00.000Z" }, { entries: [] }]) {
      const response = await as(TESS, () => change(HERS, body));
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await (await change(HERS, { name: "  " })).json()).toEqual({ error: "Give the list a name." });
    expect(await everyRowOf(TESS)).toBe(before);
  });
});

describe("DELETE /me/lists/:id", () => {
  it("deletes the list and its films, answers with its id, and answers 404 the second time", async () => {
    await oneListEach();
    const response = await as(TESS, () => remove(HERS));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: HERS });
    expect(await listCount(TESS)).toBe(0);
    expect(await sql("select list_id from list_films")).toEqual([{ list_id: MARAS }]);

    const again = await remove(HERS);
    expect(again.status).toBe(404);
    expect(await again.json()).toEqual(NOT_FOUND);
  });

  it("finds a list whatever case its id is typed in", async () => {
    const upper = "ABCDEF00-0000-4000-8000-000000000001";
    expect((await make({ id: upper, name: "Upper" })).status).toBe(201);
    expect(await (await remove(upper)).json()).toEqual({ removed: upper.toLowerCase() });
  });
});

describe("PUT /me/lists/:id/films", () => {
  const tmdbIds = (list: AccountList) => list.entries.map((entry) => entry.film.tmdbId);

  it("leaves the list holding exactly the films sent, in that order, with their notes", async () => {
    await oneListEach();
    const response = await as(TESS, () => setFilms(HERS, [{ tmdbId: MIRROR, note: " First now. " }, { tmdbId: STALKER }, { tmdbId: SOLARIS, note: "Last." }]));
    expect(response.status).toBe(200);
    const answer = listFilmsAnswerSchema.parse(await response.json());
    expect(tmdbIds(answer.list)).toEqual([MIRROR, STALKER, SOLARIS]);
    expect(answer.list.entries.map((entry) => entry.note)).toEqual(["First now.", "", "Last."]);
    expect(answer.notSaved).toEqual([]);

    expect(tmdbIds(listFilmsAnswerSchema.parse(await (await setFilms(HERS, [{ tmdbId: SOLARIS }, { tmdbId: MIRROR }])).json()).list)).toEqual([SOLARIS, MIRROR]);
    expect(tmdbIds((await listsOf(TESS))[0])).toEqual([SOLARIS, MIRROR]);
    expect(await sql("select position from list_films where list_id = $1 order by position", [HERS])).toEqual([{ position: 0 }, { position: 1 }]);
  });

  it("leaves out a film that cannot be loaded, names it with the reason, and saves the rest", async () => {
    await oneListEach();
    const response = await as(TESS, () => setFilms(HERS, [{ tmdbId: NO_SUCH_FILM }, { tmdbId: NEW_FILM }, { tmdbId: FILM_TMDB_FAILS_FOR }, { tmdbId: STALKER }]));
    const answer = listFilmsAnswerSchema.parse(await response.json());
    expect(tmdbIds(answer.list)).toEqual([NEW_FILM, STALKER]);
    expect(answer.notSaved).toEqual([
      { tmdbId: NO_SUCH_FILM, reason: "film-not-found" },
      { tmdbId: FILM_TMDB_FAILS_FOR, reason: "film-unavailable" },
    ]);
  });

  it(`takes ${LIST_FILMS_MAX} films and refuses ${LIST_FILMS_MAX + 1}`, async () => {
    await oneListEach();
    await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n", [LIST_FILMS_MAX + 1]);
    const films = Array.from({ length: LIST_FILMS_MAX + 1 }, (_, i) => ({ tmdbId: 100001 + i }));
    const before = await everyRowOf(TESS);

    const over = await as(TESS, () => setFilms(HERS, films));
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual(CHECK);
    expect(await everyRowOf(TESS)).toBe(before);

    const full = await setFilms(HERS, films.slice(0, LIST_FILMS_MAX));
    expect(full.status).toBe(200);
    expect(listFilmsAnswerSchema.parse(await full.json()).list.entries).toHaveLength(LIST_FILMS_MAX);
  });

  it("cuts a note to the longest allowed, as the browser does", async () => {
    await oneListEach();
    const answer = listFilmsAnswerSchema.parse(await (await as(TESS, () => setFilms(HERS, [{ tmdbId: STALKER, note: "n".repeat(LIST_NOTE_MAX_CHARS + 20) }]))).json());
    expect(answer.list.entries[0].note).toHaveLength(LIST_NOTE_MAX_CHARS);
  });

  it("refuses a film named twice, a film that is not a TMDB id, and anything that is not a list of films", async () => {
    await oneListEach();
    const before = await everyRowOf(TESS);
    const bad: unknown[] = [
      [{ tmdbId: STALKER }, { tmdbId: STALKER }],
      [{ tmdbId: "1398" }],
      [{ tmdbId: -1 }],
      [{ tmdbId: 1.5 }],
      [{ tmdbId: STALKER, note: 7 }],
      [{ tmdbId: STALKER, position: 4 }],
      [{ tmdbId: STALKER, listId: MARAS }],
      [{ filmId: "tmdb-1398" }],
      [STALKER],
      "films",
      undefined,
    ];
    for (const films of bad) {
      const response = await as(TESS, () => setFilms(HERS, films));
      expect(response.status, JSON.stringify(films)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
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

  it("stops every write of a list at the limit, writes nothing, and leaves another person alone", async () => {
    await oneListEach();
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
    await fillLimit(database, "lists-write", TESS);

    for (const response of await Promise.all(as(TESS, () => everyWrite()))) {
      await expectTooMany(response, RATE_LIMITS["lists-write"].seconds);
    }
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);

    expect((await as(MARA, () => change(MARAS, { ranked: true }))).status).toBe(200);
    // Reading has a limit of its own.
    expect((await as(TESS, () => read())).status).toBe(200);
  });

  it("answers the same 429 about her own list, Mara's list and an id nobody has", async () => {
    await oneListEach();
    await fillLimit(database, "lists-write", TESS);
    const answers = [];
    for (const list of [HERS, MARAS, NOBODYS, "not-a-list"]) {
      for (const response of await Promise.all(as(TESS, () => everyRouteWithAnId(list)))) {
        const { status, body } = await whole(response);
        answers.push({ status, body });
      }
    }
    expect(answers[0].status).toBe(429);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it("asks before the body is read: a request over the limit is a 429 whatever it carries", async () => {
    await fillLimit(database, "lists-write", TESS);
    await expectTooMany(await make("not json", MARA), RATE_LIMITS["lists-write"].seconds);
    await expectTooMany(await change(HERS, "not json", null), RATE_LIMITS["lists-write"].seconds);
  });

  it("lets the last write under the limit through, and stops the next", async () => {
    await fillLimit(database, "lists-write", TESS, 1);
    expect((await make({ id: HERS, name: "One" })).status).toBe(201);
    await expectTooMany(await make({ id: NOBODYS, name: "Two" }), RATE_LIMITS["lists-write"].seconds);
    expect(await listCount(TESS)).toBe(1);
  });

  it("counts the films a list would fetch from TMDB, and asks for none of them when that is over", async () => {
    await oneListEach();
    const before = await everyRowOf(TESS);
    await fillLimit(database, "films-fetch", TESS, 2);

    // Three films we do not have, with room for two.
    await expectTooMany(await as(TESS, () => setFilms(HERS, [9001, 9002, 9003, STALKER].map((tmdbId) => ({ tmdbId })))), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect(await everyRowOf(TESS)).toBe(before);

    // Films we already have cost nothing.
    expect((await setFilms(HERS, [{ tmdbId: SOLARIS }, { tmdbId: MIRROR }])).status).toBe(200);
    expect(tmdb.asked).toEqual([]);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await read(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, () => read())).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["lists-write", "films-fetch", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    const [reading, ...writes] = await Promise.all(everyRoute());
    expect(await reading.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) expect(response.status).toBe(503);
  });

  it("never stops a person making every list an account holds and filling each", async () => {
    for (let n = 1; n <= LISTS_MAX; n++) {
      expect((await make({ id: id(200 + n), name: `List ${n}` })).status).toBe(201);
      expect((await setFilms(id(200 + n), [{ tmdbId: STALKER }])).status).toBe(200);
    }
  });
});
