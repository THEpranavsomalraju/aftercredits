import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOG_BATCH_IMPORTS_MAX,
  LOG_BATCH_MAX,
  LOGS_API_PAGE_MAX_CHARS,
  LOGS_API_PAGE_SIZE,
  LOG_DETAILS_LINE_MAX_CHARS,
  LOGS_MAX,
  LOGS_TOTAL_CHARS_MAX,
  LOG_STORED_TEXT_MAX_CHARS,
  RATE_LIMITS,
  REVIEW_MAX_CHARS,
} from "@/lib/config";
import { readCardRows } from "@/lib/card/saved";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { myLogSchema } from "@/lib/logs/mine";
import { countedRatings } from "@/lib/logs/saved";
import { batchAnswerSchema, logsAnswerSchema, SIGNED_IN_AS_HEADER } from "@/lib/logs/wire";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { DELETE, PATCH } from "./[id]/route";
import { POST as batch } from "./batch/route";
import { GET, POST } from "./route";

// The five routes for a person's own logs, against a real Postgres with our real migrations in it. Only the
// sign-in is made up. Two people, Tess and Mara: whatever Tess sends, Mara's rows must come out exactly as they were.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null, afterAnswer: [] as (() => unknown)[], postersRead: [] as string[] }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
  /** What a route left to do once its answer has gone out. A test runs it when it wants it done. */
  afterAnswer: (() => unknown)[];
  /** The posters whose colour was read, in order. */
  postersRead: string[];
});

// Next runs this work after the answer is sent. Here it is kept, so a test can look before and after it.
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (work: () => unknown) => void test.afterAnswer.push(work),
}));
// Stands in for reading a poster off TMDB's image server.
vi.mock("@/lib/tmdb/poster-color", () => ({
  posterAccent: async (path: string) => {
    test.postersRead.push(path);
    return path.includes("unreadable") ? null : "#3a984b";
  },
}));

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
const LOGS = "http://localhost/api/v1/me/logs";
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;
const FILM_DID_NOT_LOAD = { error: "That film didn’t load. Try again." };
const NOT_FOUND = { error: "That log wasn’t found." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };

/** A uuid for each number, so a test can name many logs. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A log as the log window sends it. */
const log = (n: number, more: Record<string, unknown> = {}) => ({
  id: id(n),
  tmdbId: 1398,
  watchedOn: "2026-12-20",
  rating: 4,
  text: "Quiet and exact.",
  ...more,
});
/** A log as an import sends it in a batch: no rating, no date. */
const fileLog = (n: number, more: Record<string, unknown> = {}) => ({ id: id(n), tmdbId: 1398, text: "", ...more });

/**
 * What a write sends. The header says whose log this browser is showing. Our pages send the id GET gave them,
 * so here it is the person who is signed in, unless a test says otherwise. `null` leaves the header out.
 */
function write(method: string, body?: unknown, showing: string | null = test.signedInAs): RequestInit {
  return {
    method,
    headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  };
}

const list = (after?: string) => GET(new Request(after === undefined ? LOGS : `${LOGS}?after=${after}`));
const add = (body: unknown, showing?: string | null) => POST(new Request(LOGS, write("POST", body, showing)));
const change = (logId: string, body: unknown, showing?: string | null) =>
  PATCH(new Request(`${LOGS}/${logId}`, write("PATCH", body, showing)), { params: Promise.resolve({ id: logId }) });
const remove = (logId: string, showing?: string | null) =>
  DELETE(new Request(`${LOGS}/${logId}`, write("DELETE", undefined, showing)), { params: Promise.resolve({ id: logId }) });
const sendBatch = (body: unknown, showing?: string | null) => batch(new Request(`${LOGS}/batch`, write("POST", body, showing)));

/** One of each route, as five requests. */
const everyRoute = () => [list(), add(log(1)), change(id(1), { onlyMe: true }), remove(id(1)), sendBatch({ add: [fileLog(2)] })];
/** One of each route that writes. */
const everyWrite = (showing?: string | null) => [
  add(log(9), showing),
  change(id(1), { text: "Changed." }, showing),
  remove(id(1), showing),
  sendBatch({ add: [fileLog(8)], change: [{ id: id(1), onlyMe: true }], remove: [id(1)] }, showing),
];

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const logCount = async (person?: string) =>
  (await sql<{ logs: number }>("select count(*)::int as logs from logs where $1::uuid is null or user_id = $1", [person ?? null]))[0].logs;

/** Every row of one person's logs, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string[]> {
  const rows = await sql<{ row: string }>("select to_jsonb(logs)::text as row from logs where user_id = $1 order by id", [person]);
  return rows.map(({ row }) => row);
}

/** Fills a person's reviews until only `left` characters of room remain, with logs of the longest review there is. */
async function fillReviews(person: string, left: number): Promise<void> {
  const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 593");
  await sql("insert into profiles (id) values ($1) on conflict do nothing", [person]);
  await sql("insert into logs (user_id, film_id, review) select $1, $2, repeat('a', $3) from generate_series(1, $4)", [
    person,
    film,
    LOG_STORED_TEXT_MAX_CHARS,
    LOGS_TOTAL_CHARS_MAX / LOG_STORED_TEXT_MAX_CHARS - 1,
  ]);
  await sql("insert into logs (user_id, film_id, review) values ($1, $2, repeat('a', $3))", [person, film, LOG_STORED_TEXT_MAX_CHARS - left]);
}
const TOO_MUCH_TEXT = { error: "Your reviews are at the most one account can hold, 10,000,000 characters. This one wasn’t saved." };

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, 1398, { title: "Stalker", year: 1979, directors: ["Ana Reyes"], posterPath: "/stalker.jpg", accent: "#a1b2c3" });
  await addFilm(database, 593, { title: "Solaris" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS, afterAnswer: [], postersRead: [] });
  // Deleting a profile takes its logs and imports with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in (1398, 593)");
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();

  // Stands in for TMDB. Nothing here reaches the real one.
  const tmdb = testTmdb();
  tmdb.answer = (tmdbId) => {
    if (tmdbId === NO_SUCH_FILM) return tmdbSays(404);
    if (tmdbId === FILM_TMDB_FAILS_FOR) return tmdbSays(503);
    return Response.json(madeUpTmdbFilm(tmdbId));
  };
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", tmdb.fetch);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("every route", () => {
  it("refuses a person who is not signed in, and writes nothing", async () => {
    await add(log(1));
    const before = await everyRowOf(TESS);

    test.signedInAs = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    // Nor does a header that names a person stand in for a sign-in.
    for (const response of await Promise.all(everyWrite(TESS))) expect(response.status).toBe(401);
    expect(await everyRowOf(TESS)).toEqual(before);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    const serverLog = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(503);
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(body).not.toContain("ECONNREFUSED");
    }
    // One line for each of the five, and two for the rate limit, which could not count the first and then stopped trying.
    expect(serverLog).toHaveBeenCalledTimes(5 + 2);
  });

  it("says the browser keeps the log where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    const [listed, ...writes] = await Promise.all(everyRoute());
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Logs can’t be saved on this copy yet." });
    }
  });
});

describe("the guard against a changed account", () => {
  it("refuses every write that says it is showing another person's log, and writes nothing", async () => {
    await as(MARA, () => add(log(2, { text: "Mara’s own words." })));
    await as(TESS, () => add(log(1)));
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];

    // This tab last read Mara's log, and Tess has since signed in from another tab.
    for (const response of await Promise.all(everyWrite(MARA))) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);
    expect(await logCount()).toBe(2);
  });

  it("refuses every write that does not say whose log it is showing, and writes nothing", async () => {
    await add(log(1));
    const before = await everyRowOf(TESS);
    for (const response of await Promise.all(everyWrite(null))) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
    expect(await everyRowOf(TESS)).toEqual(before);
  });

  it("is never who the write is for: with the right header a log is still saved as the person signed in", async () => {
    await add(log(1), TESS);
    expect(await sql("select user_id from logs")).toEqual([{ user_id: TESS }]);
  });

  it("does not hold back reading, which changes nothing", async () => {
    expect((await GET(new Request(LOGS, { headers: { [SIGNED_IN_AS_HEADER]: MARA } }))).status).toBe(200);
  });
});

describe("GET /me/logs", () => {
  it("says who is asking and gives their logs, each in the shape the screens draw", async () => {
    await add(log(1, { howWatched: "cinema", where: "Prism Cinema", watchedWith: "Maya" }));
    const response = await list();
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer).toEqual({
      keptIn: "account",
      person: TESS,
      next: null,
      total: 1,
      logs: [
        {
          id: id(1),
          film: {
            filmId: "tmdb-1398",
            tmdbId: 1398,
            title: "Stalker",
            year: 1979,
            director: "Ana Reyes",
            poster: "https://image.tmdb.org/t/p/w500/stalker.jpg",
            accent: "#a1b2c3",
          },
          watchedOn: "2026-12-20",
          rating: 4,
          text: "Quiet and exact.",
          howWatched: "cinema",
          where: "Prism Cinema",
          watchedWith: "Maya",
          loggedAt: expect.any(String),
        },
      ],
    });
    expect(logsAnswerSchema.parse(answer)).toEqual(answer);
    expect(myLogSchema.parse(answer.logs[0])).toEqual(answer.logs[0]);
  });

  it("gives a person with no logs an empty list, and makes no row for them", async () => {
    expect(await (await list()).json()).toEqual({ keptIn: "account", person: TESS, logs: [], next: null, total: 0 });
    expect(await sql("select id from profiles")).toEqual([]);
  });

  it("never gives one person another person's logs, whatever the address says", async () => {
    await as(MARA, () => add(log(1, { text: "Mara’s own words.", watchedWith: "Her sister", onlyMe: true })));
    await as(MARA, () => add(log(2, { text: "Mara in public." })));
    await as(TESS, () => add(log(3)));

    for (const address of [LOGS, `${LOGS}?userId=${MARA}`, `${LOGS}?user_id=${MARA}&person=${MARA}`, `${LOGS}?after=${id(0)}`]) {
      const response = await as(TESS, () => GET(new Request(address)));
      const body = await response.text();
      expect(JSON.parse(body)).toMatchObject({ person: TESS, total: 1, logs: [{ id: id(3) }] });
      expect(body).not.toContain("Mara");
      expect(body).not.toContain("Her sister");
      expect(body).not.toContain(MARA);
    }
    expect(await (await as(MARA, list)).json()).toMatchObject({ person: MARA, total: 2, logs: [{ id: id(1) }, { id: id(2) }] });
  });

  it("holds every log once over three pages", async () => {
    const total = LOGS_API_PAGE_SIZE * 2 + 7;
    const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 1398");
    await sql("insert into profiles (id) values ($1), ($2)", [TESS, MARA]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, $3)", [TESS, film, total]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, 30)", [MARA, film]);

    const pages = [await (await list()).json()];
    while (pages.at(-1).next !== null) pages.push(await (await list(pages.at(-1).next)).json());

    expect(pages.map((page) => page.logs.length)).toEqual([LOGS_API_PAGE_SIZE, LOGS_API_PAGE_SIZE, 7]);
    expect(pages.every((page) => page.total === total && page.person === TESS)).toBe(true);
    const read = pages.flatMap((page) => page.logs.map((one: { id: string }) => one.id));
    const [{ ids }] = await sql<{ ids: string[] }>("select array_agg(id::text order by id) as ids from logs where user_id = $1", [TESS]);
    expect(read).toEqual(ids);
  });

  it("ends a page on the character limit", async () => {
    const perPage = LOGS_API_PAGE_MAX_CHARS / LOG_STORED_TEXT_MAX_CHARS;
    const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 1398");
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into logs (user_id, film_id, review) select $1, $2, repeat('a', $3) from generate_series(1, $4)", [
      TESS,
      film,
      LOG_STORED_TEXT_MAX_CHARS,
      perPage + 1,
    ]);

    const first = await (await list()).json();
    expect(first.logs).toHaveLength(perPage);
    expect(first.total).toBe(perPage + 1);
    const second = await (await list(first.next)).json();
    expect(second.logs).toHaveLength(1);
    expect(second.next).toBeNull();
    expect(first.logs.map((one: { id: string }) => one.id)).not.toContain(second.logs[0].id);
  });

  it.each(["nonsense", "1", "", `${id(1)}x`, "' or 1=1 --"])("refuses the cursor %j", async (after) => {
    const response = await list(encodeURIComponent(after));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
  });
});

describe("POST /me/logs", () => {
  it("saves a log as the person who is signed in, and answers 201 with it", async () => {
    const response = await add(log(1, { text: "  Quiet and exact.  ", didNotFinish: false, spoilers: true, unpublished: true }));
    expect(response.status).toBe(201);
    const answer = await response.json();
    expect(answer).toMatchObject({ log: { id: id(1), text: "Quiet and exact.", rating: 4, spoilers: true, unpublished: true, film: { title: "Stalker" } } });
    expect(await (await list()).json()).toMatchObject({ logs: [answer.log] });
    expect(await sql("select user_id, import_id, review_private from logs")).toEqual([{ user_id: TESS, import_id: null, review_private: true }]);
  });

  it("saves it as the person who is signed in, whoever the body names", async () => {
    const response = await add(log(1, { userId: MARA, user_id: MARA, person: MARA, importId: id(900), loggedAt: "2001-01-01T00:00:00.000Z" }));
    expect(response.status).toBe(201);
    expect(await sql("select user_id, import_id, created_at > '2026-01-01' as made_now from logs")).toEqual([
      { user_id: TESS, import_id: null, made_now: true },
    ]);
    expect(await logCount(MARA)).toBe(0);
    expect(await sql("select id from profiles")).toEqual([{ id: TESS }]);
  });

  it("answers with the row as the database saved it, not with what was sent", async () => {
    // Stands in for anything that makes the two differ.
    await sql("create function change_review() returns trigger language plpgsql as $$ begin new.review := 'As saved.'; return new; end $$");
    await sql("create trigger change_review before insert or update on logs for each row execute function change_review()");
    try {
      expect(await (await add(log(1))).json()).toMatchObject({ log: { text: "As saved." } });
      expect(await (await change(id(1), { text: "Sent in a change." })).json()).toMatchObject({ log: { text: "As saved." } });
      const batched = await sendBatch({ add: [fileLog(2, { text: "Sent in a batch." })], change: [{ id: id(1), text: "Sent again." }] });
      expect(await batched.json()).toMatchObject({ saved: [{ text: "As saved." }, { text: "As saved." }] });
    } finally {
      await sql("drop function change_review cascade");
    }
  });

  it("saves the same id once, and answers a second send with 200 and the row that was there", async () => {
    const first = await add(log(1));
    const [before] = await everyRowOf(TESS);
    const second = await add(log(1, { text: "Sent again with other words.", rating: 1 }));
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(await second.json()).toEqual(await first.json());
    expect(await everyRowOf(TESS)).toEqual([before]);
  });

  it("saves one log when two identical requests arrive at the same moment", async () => {
    const answers = await Promise.all([add(log(1)), add(log(1))]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 201]);
    expect(await logCount()).toBe(1);
  });

  it("changes nothing when the id is another person's log, and says nothing about that log", async () => {
    await as(MARA, () => add(log(1, { text: "Mara’s own words.", watchedWith: "Her sister" })));
    const before = await everyRowOf(MARA);

    const response = await as(TESS, () => add(log(1, { text: "Tess was here." })));
    expect(response.status).toBe(409);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: "That log wasn’t saved. Reload the page and log it again." });
    expect(body).not.toContain("Mara");
    expect(await everyRowOf(MARA)).toEqual(before);
    expect(await logCount(TESS)).toBe(0);
  });

  it("refuses the log over the limit, also when two arrive together", async () => {
    const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 593");
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, $3)", [TESS, film, LOGS_MAX - 1]);

    const answers = await Promise.all([add(log(1)), add(log(2))]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    const refused = answers.find((answer) => answer.status === 409)!;
    expect(await refused.json()).toEqual({ error: "Your log is full at 20,000. This one wasn’t saved." });

    expect((await add(log(3))).status).toBe(409);
    expect(await logCount(TESS)).toBe(LOGS_MAX);
    // One person's full log takes no room from another's.
    expect((await as(MARA, () => add(log(4)))).status).toBe(201);
  });

  it("saves text that holds the character the database cannot keep, without that character", async () => {
    // U+0000. Postgres refuses it in any text, which without the shared rule would be a 503.
    const response = await add(log(1, { text: "Quiet\u0000 and exact.\u0000", where: "Prism\u0000 Cinema", versionNote: "\u0000" }));
    expect(response.status).toBe(201);
    const answer = await response.json();
    expect(answer.log).toMatchObject({ text: "Quiet and exact.", where: "Prism Cinema" });
    expect(answer.log).not.toHaveProperty("versionNote");

    const changed = await change(id(1), { text: "Changed.\u0000", watchedWith: "Ma\u0000ya" });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ log: { text: "Changed.", watchedWith: "Maya" } });
  });

  it("refuses the review that takes a person past the most one account may hold, also when two arrive together", async () => {
    await fillReviews(TESS, 10);
    const answers = await Promise.all([add(log(1, { text: "Six ch" })), add(log(2, { text: "Six, 2" }))]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    expect(await answers.find((answer) => answer.status === 409)!.json()).toEqual(TOO_MUCH_TEXT);

    // A review may not grow past it either. It may shrink, and everything else about the log may change.
    const saved = (await answers.find((answer) => answer.status === 201)!.json()).log.id;
    const grown = await change(saved, { text: "Eleven char" });
    expect(grown.status).toBe(409);
    expect(await grown.json()).toEqual(TOO_MUCH_TEXT);
    expect((await change(saved, { text: "Ten chars.", onlyMe: true })).status).toBe(200);
    expect((await as(MARA, () => add(log(3, { text: "Mara has all her room." })))).status).toBe(201);
  });

  it("answers a film we do not have the same way whether the id is free, her own or someone else's", async () => {
    await as(MARA, () => add(log(1)));
    await as(TESS, () => add(log(2)));
    const answers = await Promise.all([1, 2, 3].map((n) => as(TESS, () => add(log(n, { tmdbId: NO_SUCH_FILM })))));
    const bodies = await Promise.all(answers.map((answer) => answer.text()));
    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404]);
    expect(new Set(bodies).size).toBe(1);
  });

  it("saves a film we do not have yet, and then the log", async () => {
    const response = await add(log(1, { tmdbId: NEW_FILM }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ log: { id: id(1), film: { filmId: `tmdb-${NEW_FILM}`, title: `Made-up film ${NEW_FILM}`, director: "Ana Reyes" } } });
    expect(await sql("select title from films where tmdb_id = $1", [NEW_FILM])).toEqual([{ title: `Made-up film ${NEW_FILM}` }]);
    expect(await logCount(TESS)).toBe(1);
  });

  it("says a film did not load when TMDB is down, the same way whoever's id it is, and writes nothing", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await as(MARA, () => add(log(1)));
    await as(TESS, () => add(log(2)));
    const before = [await everyRowOf(MARA), await everyRowOf(TESS)];

    for (const n of [1, 2, 3]) {
      const response = await as(TESS, () => add(log(n, { tmdbId: FILM_TMDB_FAILS_FOR })));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual(FILM_DID_NOT_LOAD);
    }
    expect([await everyRowOf(MARA), await everyRowOf(TESS)]).toEqual(before);
    expect(await sql("select id from films where tmdb_id = $1", [FILM_TMDB_FAILS_FOR])).toEqual([]);
  });

  it("refuses a film id that is not shaped like one before anything is asked", async () => {
    const asked = vi.fn(async () => tmdbSays(404));
    vi.stubGlobal("fetch", asked);
    for (const tmdbId of [0, -5, 1.5, 1_000_000_000, "27205", "27205/../../account", null]) {
      expect((await add(log(1, { tmdbId }))).status).toBe(400);
    }
    expect(asked).not.toHaveBeenCalled();
  });

  it("refuses a film we do not have", async () => {
    const response = await add(log(1, { tmdbId: NO_SUCH_FILM }));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "That film wasn’t found. Pick it again." });
    expect(await logCount()).toBe(0);
  });

  it.each([
    [{ rating: undefined }, "Pick a rating."],
    [{ rating: 3.3 }, "Pick a rating."],
    [{ text: "a".repeat(REVIEW_MAX_CHARS + 1) }, `A review can be at most ${REVIEW_MAX_CHARS} characters.`],
    [{ where: "x".repeat(81) }, "Where you saw it can be at most 80 characters."],
    [{ watchedOn: "2999-01-01" }, "Pick a date that isn’t in the future."],
    [{ watchedOn: "2026-02-30" }, "Check what you sent."],
    [{ watchedOn: undefined }, "Check what you sent."],
    [{ id: "kept-27205" }, "Check what you sent."],
    [{ id: undefined }, "Check what you sent."],
    [{ tmdbId: "1398" }, "Check what you sent."],
    [{ tmdbId: 1_000_000_000 }, "Check what you sent."],
    [{ howWatched: "hologram" }, "Check what you sent."],
    [{ onlyMe: "yes" }, "Check what you sent."],
  ])("refuses %o, with the reason", async (broken, error) => {
    const response = await add(log(1, broken));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(await logCount()).toBe(0);
  });

  it.each(["{not json", "null", '"log"', "[]", "{}"])("refuses the body %s with a plain line", async (body) => {
    const response = await add(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
  });
});

describe("PATCH /me/logs/:id", () => {
  it("changes only the fields that are sent, and answers with the log as saved", async () => {
    await add(log(1, { where: "Prism Cinema", watchedWith: "Maya" }));
    const response = await change(id(1), { rating: 2.5, text: " Less on a second look. ", onlyMe: true, watchedWith: null });
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer.log).toMatchObject({ id: id(1), rating: 2.5, text: "Less on a second look.", onlyMe: true, where: "Prism Cinema", watchedOn: "2026-12-20" });
    expect(answer.log).not.toHaveProperty("watchedWith");
    expect(await (await list()).json()).toMatchObject({ logs: [answer.log] });
  });

  it("changes one viewing of a film and leaves a rewatch of it byte for byte", async () => {
    await add(log(1, { watchedOn: "2026-11-02", rating: 3, text: "The first time." }));
    await add(log(2, { watchedOn: "2026-12-20", rating: 5, text: "The second time." }));
    const [first] = await everyRowOf(TESS);

    const response = await change(id(2), { rating: 4.5, watchedOn: "2026-12-19", text: "The second time, a day earlier." });
    expect(response.status).toBe(200);
    expect((await response.json()).log).toMatchObject({ id: id(2), rating: 4.5, watchedOn: "2026-12-19", text: "The second time, a day earlier.", edited: true });
    const [untouched, changed] = await everyRowOf(TESS);
    expect(untouched).toBe(first);
    expect(JSON.parse(changed)).toMatchObject({ id: id(2), rating: 4.5, watched_on: "2026-12-19", review: "The second time, a day earlier." });
    expect(await logCount(TESS)).toBe(2);
  });

  it("clears the spoiler mark when the change leaves no words", async () => {
    await add(log(1, { spoilers: true }));
    expect(await (await change(id(1), { text: "  " })).json()).not.toHaveProperty("log.spoilers");
    expect(await sql("select spoilers, review from logs")).toEqual([{ spoilers: false, review: "" }]);
  });

  it("answers another person's log exactly as it answers a log that does not exist, and leaves it byte for byte", async () => {
    await as(MARA, () => add(log(1, { text: "Mara’s own words.", watchedWith: "Her sister" })));
    const before = await everyRowOf(MARA);

    const theirs = await as(TESS, () => change(id(1), { text: "Tess was here.", onlyMe: true, rating: 0.5, watchedWith: "Tess" }));
    const nobodys = await as(TESS, () => change(id(2), { text: "Tess was here." }));
    expect([theirs.status, nobodys.status]).toEqual([404, 404]);
    expect(await theirs.text()).toBe(await nobodys.text());
    expect(await as(TESS, () => change(id(1), {})).then((response) => response.json())).toEqual(NOT_FOUND);
    expect(await everyRowOf(MARA)).toEqual(before);
  });

  it.each(["userId", "user_id", "id", "filmId", "tmdbId", "importId", "loggedAt", "reviewRemovedAt"])(
    "refuses a change that names %s, and changes nothing",
    async (key) => {
      await as(MARA, () => add(log(2)));
      await as(TESS, () => add(log(1)));
      const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
      const response = await change(id(1), { onlyMe: true, [key]: key === "tmdbId" ? 593 : MARA });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
      expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);
    },
  );

  it("refuses to take the watch date off a log made in the log window, and lets a file's log lose its date", async () => {
    await add(log(1));
    await sendBatch({ add: [fileLog(2, { importId: id(900), watchedOn: "2019-04-02" })] });
    const before = await everyRowOf(TESS);

    const refused = await change(id(1), { watchedOn: null });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "Pick a date." });
    expect(await everyRowOf(TESS)).toEqual(before);

    const fromFile = await change(id(2), { watchedOn: null });
    expect(fromFile.status).toBe(200);
    expect(await fromFile.json()).not.toHaveProperty("log.watchedOn");
  });

  it("refuses to take the rating off a film they finished", async () => {
    await add(log(1));
    const before = await everyRowOf(TESS);
    const response = await change(id(1), { rating: null });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Pick a rating." });
    expect(await everyRowOf(TESS)).toEqual(before);
    expect((await change(id(1), { rating: null, didNotFinish: true })).status).toBe(200);
  });

  it.each([
    [{ rating: 9 }, "Pick a rating."],
    [{ text: "a".repeat(REVIEW_MAX_CHARS + 1) }, `A review can be at most ${REVIEW_MAX_CHARS} characters.`],
    [{ watchedOn: "2999-01-01" }, "Pick a date that isn’t in the future."],
    [{ onlyMe: "yes" }, "Check what you sent."],
    [{ text: null }, "Check what you sent."],
  ])("refuses the change %o, with the reason", async (broken, error) => {
    await add(log(1));
    const before = await everyRowOf(TESS);
    const response = await change(id(1), broken);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(await everyRowOf(TESS)).toEqual(before);
  });

  it.each(["{not json", "null", "[]"])("refuses the body %s with a plain line", async (body) => {
    await add(log(1));
    const response = await change(id(1), body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
  });

  it("refuses an address that is not a log's id", async () => {
    for (const response of [await change("kept-27205", { onlyMe: true }), await remove("1")]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
  });
});

describe("the details line", () => {
  const line = "Netflix at home with my dad, again";
  const NOT_SAVED = { error: "The details didn’t save. Check them and try again." };

  it("is kept as written by POST, sorted on the server, and answered from the saved row", async () => {
    // What the browser says it understood is not used: the server reads the line itself.
    const response = await add(log(1, { detailsLine: `  ${line}  `, howWatched: "70mm", where: "Sent by the browser", watchedWith: "Nobody" }));
    expect(response.status).toBe(201);
    const answer = await response.json();
    expect(answer.log).toMatchObject({ detailsLine: line, howWatched: "home", versionNote: "Netflix", watchedWith: "my dad", rewatch: true });
    expect(answer.log).not.toHaveProperty("where");
    expect(await (await list()).json()).toMatchObject({ logs: [answer.log] });
    expect(await sql("select details_line, how_watched, version_note, place, watched_with, rewatch from logs")).toEqual([
      { details_line: line, how_watched: "home", version_note: "Netflix", place: null, watched_with: "my dad", rewatch: true },
    ]);
  });

  it("takes what the person corrected by hand, and refuses a correction that does not fit the line", async () => {
    const fixed = await add(log(1, { detailsLine: "Sam’s place, extended", detailsFix: { cut: null, moved: [{ text: "Sam’s place", to: "where" }] } }));
    expect((await fixed.json()).log).toMatchObject({ where: "Sam’s place", versionNote: "extended" });

    for (const detailsFix of [{ moved: [{ text: "the Prism", to: "where" }] }, { cut: "extended" }, { rewatch: false }]) {
      const refused = await add(log(2, { detailsLine: "at home", detailsFix }));
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual(NOT_SAVED);
    }
    expect((await add(log(2, { detailsFix: { rewatch: false } }))).status).toBe(400);
    expect((await add(log(2, { detailsLine: "at home", detailsFix: { where: "Anywhere" } }))).status).toBe(400);
    expect(await logCount()).toBe(1);
  });

  it("refuses a line longer than a line may be, and saves nothing", async () => {
    const response = await add(log(1, { detailsLine: "a".repeat(LOG_DETAILS_LINE_MAX_CHARS + 1) }));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: `The details can be at most ${LOG_DETAILS_LINE_MAX_CHARS} characters.` });
    expect(await logCount()).toBe(0);
  });

  it("is replaced by PATCH with what it sorts into, and left alone by a change to something else", async () => {
    await add(log(1, { detailsLine: line }));
    const kept = await (await change(id(1), { rating: 2 })).json();
    expect(kept.log).toMatchObject({ detailsLine: line, watchedWith: "my dad", rating: 2 });

    const changed = await (await change(id(1), { detailsLine: "on 35mm at the Prism", where: "Sent by the browser" })).json();
    expect(changed.log).toMatchObject({ detailsLine: "on 35mm at the Prism", howWatched: "35mm", where: "the Prism" });
    for (const gone of ["versionNote", "watchedWith", "rewatch"]) expect(changed.log).not.toHaveProperty(gone);

    const refused = await change(id(1), { detailsLine: "on 35mm", detailsFix: { moved: [{ text: "the Prism", to: "versionNote" }] } });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual(NOT_SAVED);
    expect((await change(id(1), { detailsFix: { howWatched: null } })).status).toBe(400);
    expect(await sql("select details_line from logs")).toEqual([{ details_line: "on 35mm at the Prism" }]);
  });

  it("is never taken from a batch: one sent with a log to add is dropped, and one sent with a change is refused", async () => {
    const added = await sendBatch({ add: [fileLog(1, { detailsLine: "at home" })] });
    expect((await added.json()).saved[0]).not.toHaveProperty("detailsLine");
    expect((await sendBatch({ change: [{ id: id(1), detailsLine: "at home" }] })).status).toBe(400);
    expect(await sql("select details_line, how_watched from logs")).toEqual([{ details_line: null, how_watched: null }]);
  });

  it("is only ever the asker's own: another person's log is not found, and stays byte for byte", async () => {
    await as(MARA, () => add(log(1, { detailsLine: "with Tess at home" })));
    const before = await everyRowOf(MARA);
    expect((await as(TESS, () => change(id(1), { detailsLine: "at the Prism" }))).status).toBe(404);
    expect(await everyRowOf(MARA)).toEqual(before);
    expect(JSON.stringify(await (await as(TESS, list)).json())).not.toContain("with Tess");
  });
});

describe("DELETE /me/logs/:id", () => {
  it("removes the person's own log, and answers 404 once it is gone", async () => {
    await add(log(1));
    await add(log(2));
    const response = await remove(id(1));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ removed: id(1) });
    expect(await (await list()).json()).toMatchObject({ total: 1, logs: [{ id: id(2) }] });

    const again = await remove(id(1));
    expect(again.status).toBe(404);
    expect(await again.json()).toEqual(NOT_FOUND);
  });

  it("takes what was kept about the review with it, and leaves everything that is about the film", async () => {
    await add(log(1, { text: "I walked out before the Zone." }));
    await add(log(2, { tmdbId: 593, text: "" }));
    const hash = "encode(sha256(convert_to(review, 'UTF8')), 'hex')";
    await sql(
      `insert into review_checks (log_id, prompt_version, model, text_hash, status, about_film, about_film_quote, reaction, specific, not_watched, not_watched_quote, passes)
       select id, 'made-up', 'made-up', ${hash}, 'checked', true, 'the Zone', false, false, true, 'I walked out', false from logs where id = $1`,
      [id(1)],
    );
    await sql(`insert into review_appeals (log_id, text_hash) select id, ${hash} from logs where id = $1`, [id(1)]);
    await sql(`insert into review_watched (log_id, text_hash) select id, ${hash} from logs where id = $1`, [id(1)]);
    // What is about the film, and one thing another person keeps about the review.
    const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 1398");
    await sql("insert into favourites (user_id, film_id, position) values ($1, $2, 0)", [TESS, film]);
    await sql("insert into saved_films (user_id, film_id) values ($1, $2)", [TESS, film]);
    await sql("insert into lists (id, user_id, name) values ($1, $2, 'Zones')", [id(50), TESS]);
    await sql("insert into list_films (list_id, film_id, position) values ($1, $2, 0)", [id(50), film]);
    await sql("insert into profiles (id) values ($1) on conflict do nothing", [MARA]);
    await sql("insert into reports (reporter_id, target_type, target_id, reason) values ($1, 'review', $2, 'spam')", [MARA, id(1)]);

    expect(await (await remove(id(1))).json()).toEqual({ removed: id(1) });

    const rows = async (table: string) => (await sql<{ rows: number }>(`select count(*)::int as rows from ${table}`))[0].rows;
    expect(await Promise.all(["review_checks", "review_appeals", "review_watched"].map(rows))).toEqual([0, 0, 0]);
    expect(await Promise.all(["favourites", "saved_films", "lists", "list_films"].map(rows))).toEqual([1, 1, 1, 1]);
    // A report of the review outlives it, for the admins to close.
    expect(await sql("select target_id, status from reports")).toEqual([{ target_id: id(1), status: "open" }]);
    // The other film's log is as it was.
    expect(await (await list()).json()).toMatchObject({ total: 1, logs: [{ id: id(2) }] });
    await sql("delete from reports");
  });

  it("takes the rating out of the film's score, and the person's other viewing of the film then counts", async () => {
    await add(log(1, { watchedOn: "2026-11-02", rating: 3 }));
    await add(log(2, { watchedOn: "2026-12-20", rating: 5 }));
    const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 1398");
    expect((await countedRatings(film)).map((one) => one.rating)).toEqual([5]);

    await remove(id(2));
    expect((await countedRatings(film)).map((one) => one.rating)).toEqual([3]);
    await remove(id(1));
    expect(await countedRatings(film)).toEqual([]);
  });

  it("leaves an import's row where it is when one of its logs is removed, so the rest can still be undone", async () => {
    const importId = id(70);
    await sendBatch({ add: [fileLog(1, { importId }), fileLog(2, { importId, tmdbId: 593 })] });
    expect((await remove(id(1))).status).toBe(200);
    expect(await sql("select id from imports")).toEqual([{ id: importId }]);
    expect(await (await list()).json()).toMatchObject({ total: 1, logs: [{ id: id(2), importId }] });
    // Undoing the import removes what is left of it, and a log that is gone already is not an error to the browser.
    expect(await (await sendBatch({ remove: [id(1), id(2)] })).json()).toMatchObject({ removed: [id(2)], notSaved: [{ id: id(1), reason: "not-found" }] });
  });

  it("marks a file's log as changed once it is edited, which is how undoing its import knows to leave it", async () => {
    const importId = id(70);
    await sendBatch({ add: [fileLog(1, { importId, rating: 3 })] });
    expect((await (await list()).json()).logs[0].edited).toBeUndefined();
    const changed = await (await change(id(1), { rating: 4 })).json();
    expect(changed.log).toMatchObject({ id: id(1), rating: 4, importId, edited: true });
  });

  it("answers another person's log exactly as it answers a log that does not exist, and leaves it byte for byte", async () => {
    await as(MARA, () => add(log(1, { text: "Mara’s own words." })));
    const before = await everyRowOf(MARA);

    const theirs = await as(TESS, () => remove(id(1)));
    const nobodys = await as(TESS, () => remove(id(2)));
    expect([theirs.status, nobodys.status]).toEqual([404, 404]);
    expect(await theirs.text()).toBe(await nobodys.text());
    expect(await everyRowOf(MARA)).toEqual(before);
  });
});

describe("POST /me/logs/batch", () => {
  it("adds, changes and removes together, and answers with the rows as saved", async () => {
    await add(log(1));
    await add(log(2));
    const response = await sendBatch({
      add: [fileLog(3, { rating: 3.5, watchedOn: "2019-04-02", tags: [" 35mm ", "35MM"], rewatch: true, importId: id(900), loggedAt: "2019-04-03T08:00:00.000Z" })],
      change: [{ id: id(1), unpublished: true }],
      remove: [id(2)],
    });
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(batchAnswerSchema.parse(answer)).toEqual(answer);
    expect(answer).toMatchObject({
      removed: [id(2)],
      notSaved: [],
      saved: [
        { id: id(1), unpublished: true, text: "Quiet and exact." },
        { id: id(3), rating: 3.5, watchedOn: "2019-04-02", tags: ["35mm"], rewatch: true, importId: id(900), loggedAt: "2019-04-03T08:00:00.000Z" },
      ],
    });
    expect((await (await list()).json()).logs).toEqual(answer.saved);
    expect(await sql("select user_id, status from imports")).toEqual([{ user_id: TESS, status: "done" }]);
  });

  it("gives the films it named their poster colour once it has answered, so the first card is in colour", async () => {
    const accents = async () => sql("select tmdb_id, accent_hex from films where tmdb_id in ($1, 9001, 1398, 593) order by tmdb_id", [NEW_FILM]);
    const tmdb = testTmdb();
    tmdb.answer = (tmdbId) => Response.json(madeUpTmdbFilm(tmdbId, tmdbId === 9001 ? { poster_path: "/unreadable.jpg" } : {}));
    vi.stubGlobal("fetch", tmdb.fetch);
    const response = await sendBatch({ add: [fileLog(1, { tmdbId: NEW_FILM }), fileLog(2, { tmdbId: 9001 }), fileLog(3), fileLog(4, { tmdbId: NEW_FILM })] });
    expect(batchAnswerSchema.parse(await response.json()).saved).toHaveLength(4);

    // The answer waited for no poster.
    expect(test.postersRead).toEqual([]);
    expect(await accents()).toEqual([
      { tmdb_id: 593, accent_hex: null },
      { tmdb_id: 1398, accent_hex: "#a1b2c3" },
      { tmdb_id: 9001, accent_hex: null },
      { tmdb_id: NEW_FILM, accent_hex: null },
    ]);

    expect(test.afterAnswer).toHaveLength(1);
    await test.afterAnswer[0]();
    // Only the films of this batch that had a poster and no colour were read. One that had a colour keeps it, a
    // film nobody named is left alone, and a poster that could not be read is left for a later view of the profile.
    expect([...test.postersRead].sort()).toEqual([`/poster-${NEW_FILM}.jpg`, "/unreadable.jpg"]);
    expect(await accents()).toEqual([
      { tmdb_id: 593, accent_hex: null },
      { tmdb_id: 1398, accent_hex: "#a1b2c3" },
      { tmdb_id: 9001, accent_hex: null },
      { tmdb_id: NEW_FILM, accent_hex: "#3a984b" },
    ]);
    // The card is printed from these rows: the film is in colour the first time it is read.
    const card = await readCardRows(TESS);
    expect(card.films.find((film) => film.title === `Made-up film ${NEW_FILM}`)?.accent).toBe("#3a984b");

    // A batch reads only its own films again, and only those still without a colour. None of it is counted as a
    // view of the profile.
    test.postersRead = [];
    await sendBatch({ add: [fileLog(1, { tmdbId: NEW_FILM }), fileLog(2, { tmdbId: 9001 }), fileLog(3)] });
    await test.afterAnswer[1]();
    expect(test.postersRead).toEqual(["/unreadable.jpg"]);
    expect(await sql("select 1 from rate_limits where name = 'card-fill'")).toEqual([]);
  });

  it("leaves nothing to do after a batch that adds no log", async () => {
    await add(log(1));
    expect((await sendBatch({ change: [{ id: id(1), onlyMe: true }] })).status).toBe(200);
    expect(test.afterAnswer).toEqual([]);
  });

  it("saves a batch whose text holds the character the database cannot keep, without that character", async () => {
    await add(log(1));
    const response = await sendBatch({
      add: [fileLog(2, { text: "From\u0000 a file.", tags: ["35\u0000mm", "\u0000"], where: "\u0000Prism Cinema" }), fileLog(3)],
      change: [{ id: id(1), text: "\u0000Changed in a batch.", tags: ["fes\u0000tival"] }],
    });
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer.notSaved).toEqual([]);
    expect(answer.saved).toMatchObject([
      { id: id(1), text: "Changed in a batch.", tags: ["festival"] },
      { id: id(2), text: "From a file.", tags: ["35mm"], where: "Prism Cinema" },
      { id: id(3) },
    ]);
    expect(JSON.stringify(answer)).not.toContain("\\u0000");
  });

  it("saves every log of a batch when one of them has that character in a tag", async () => {
    const response = await sendBatch({ add: [fileLog(2), fileLog(3, { tags: ["35mm", "fes\u0000tival", "\u0000"] }), fileLog(4)] });
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer.notSaved).toEqual([]);
    expect(answer.saved).toMatchObject([{ id: id(2) }, { id: id(3), tags: ["35mm", "festival"] }, { id: id(4) }]);
  });

  it("names the logs whose words do not fit in the account, and saves the rest", async () => {
    await fillReviews(TESS, 10);
    const answer = await (await sendBatch({ add: [fileLog(1, { text: "Eleven char" }), fileLog(2, { text: "Ten chars." }), fileLog(3, { text: "x" }), fileLog(4)] })).json();
    expect(answer.notSaved).toEqual([
      { id: id(1), reason: "too-much-text" },
      { id: id(3), reason: "too-much-text" },
    ]);
    expect(answer.saved).toMatchObject([{ id: id(2) }, { id: id(4) }]);
  });

  it("leaves no import row and no profile row behind when none of its logs is saved", async () => {
    const response = await sendBatch({
      add: Array.from({ length: LOG_BATCH_IMPORTS_MAX }, (_, i) => fileLog(i + 1, { tmdbId: NO_SUCH_FILM, importId: id(900 + i) })),
    });
    expect(response.status).toBe(200);
    expect((await response.json()).notSaved).toHaveLength(LOG_BATCH_IMPORTS_MAX);
    expect(await sql("select id from imports")).toEqual([]);
    expect(await sql("select id from profiles")).toEqual([]);
  });

  it("keeps a moment from long ago as itself, and refuses one from before there were films with a 400", async () => {
    const old = await sendBatch({ add: [fileLog(1, { loggedAt: "1888-01-01T00:00:00.000Z" }), fileLog(2, { loggedAt: "1950-07-04T10:20:30.400Z" })] });
    expect(await old.json()).toMatchObject({ saved: [{ loggedAt: "1888-01-01T00:00:00.000Z" }, { loggedAt: "1950-07-04T10:20:30.400Z" }] });

    // Year 0 is a moment the database cannot hold, and year 1 would not read back as year 1.
    for (const loggedAt of ["0000-01-01T00:00:00.000Z", "0001-01-01T00:00:00.000Z", "1887-12-31T23:59:59.000Z"]) {
      const response = await sendBatch({ add: [fileLog(3, { loggedAt })] });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
    expect(await logCount()).toBe(2);
  });

  it("saves every log as the person who is signed in, whoever the body names", async () => {
    const response = await sendBatch({ userId: MARA, add: [fileLog(1, { userId: MARA, user_id: MARA })] });
    expect(response.status).toBe(200);
    expect(await sql("select user_id from logs")).toEqual([{ user_id: TESS }]);
    // A change is strict, so a name in it refuses the batch.
    expect((await sendBatch({ change: [{ id: id(1), userId: MARA, onlyMe: true }] })).status).toBe(400);
  });

  it("holds the most logs a batch may, and the same batch sent twice saves them once", async () => {
    const full = { add: Array.from({ length: LOG_BATCH_MAX }, (_, i) => fileLog(100 + i)) };
    const first = await (await sendBatch(full)).json();
    expect(first.saved).toHaveLength(LOG_BATCH_MAX);
    const second = await (await sendBatch(full)).json();
    expect(second).toEqual(first);
    expect(await logCount(TESS)).toBe(LOG_BATCH_MAX);
  });

  it("answers ids that are another person's as not found, saves the rest, and leaves the other person's rows byte for byte", async () => {
    await as(MARA, () => add(log(1, { text: "Mara’s own words.", watchedWith: "Her sister" })));
    await as(MARA, () => add(log(2)));
    await as(MARA, () => add(log(3)));
    await as(MARA, () => sendBatch({ add: [fileLog(4, { importId: id(900) })] }));
    await as(TESS, () => add(log(5)));
    const before = await everyRowOf(MARA);

    const response = await as(TESS, () =>
      sendBatch({
        add: [fileLog(1, { text: "Tess was here." }), fileLog(6, { importId: id(900) }), fileLog(7)],
        change: [
          { id: id(2), text: "Tess was here.", onlyMe: true },
          { id: id(5), onlyMe: true },
        ],
        remove: [id(3), id(77)],
      }),
    );
    expect(response.status).toBe(200);
    const body = await response.text();
    const answer = JSON.parse(body);
    expect(answer.removed).toEqual([]);
    expect(answer.notSaved.sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id))).toEqual([
      // Mara's log, by add, change and remove. Then a log pointing at Mara's import, and a log nobody has.
      { id: id(1), reason: "not-found" },
      { id: id(2), reason: "not-found" },
      { id: id(3), reason: "not-found" },
      { id: id(6), reason: "not-found" },
      { id: id(77), reason: "not-found" },
    ]);
    expect(answer.saved).toMatchObject([{ id: id(5), onlyMe: true }, { id: id(7) }]);
    expect(body).not.toContain("Mara");
    expect(body).not.toContain("Her sister");
    expect(await everyRowOf(MARA)).toEqual(before);
    expect(await sql("select user_id from imports")).toEqual([{ user_id: MARA }]);
  });

  it("saves the films it does not have yet, names the one TMDB failed for, and saves the rest", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await sendBatch({
      add: [fileLog(1, { tmdbId: NEW_FILM }), fileLog(2, { tmdbId: FILM_TMDB_FAILS_FOR }), fileLog(3), fileLog(4, { tmdbId: NO_SUCH_FILM })],
    });
    expect(response.status).toBe(200);
    const answer = batchAnswerSchema.parse(await response.json());
    expect(answer.saved.map((saved) => [saved.id, saved.film.title])).toEqual([
      [id(1), `Made-up film ${NEW_FILM}`],
      [id(3), "Stalker"],
    ]);
    expect(answer.notSaved).toEqual([
      { id: id(2), reason: "film-unavailable" },
      { id: id(4), reason: "film-not-found" },
    ]);
    expect(await logCount(TESS)).toBe(2);
  });

  it("names a film we do not have and a log over the limit, and saves the rest", async () => {
    const [{ id: film }] = await sql<{ id: string }>("select id from films where tmdb_id = 593");
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, $3)", [TESS, film, LOGS_MAX - 1]);

    const answer = await (await sendBatch({ add: [fileLog(1, { tmdbId: NO_SUCH_FILM }), fileLog(2), fileLog(3)] })).json();
    expect(answer.saved).toMatchObject([{ id: id(2) }]);
    expect(answer.notSaved).toEqual([
      { id: id(1), reason: "film-not-found" },
      { id: id(3), reason: "full" },
    ]);
    expect(await logCount(TESS)).toBe(LOGS_MAX);
  });

  it.each([
    ["more logs than a batch may hold", { add: Array.from({ length: LOG_BATCH_MAX + 1 }, (_, i) => fileLog(100 + i)) }],
    ["more logs than a batch may hold, counted over its parts", { add: Array.from({ length: LOG_BATCH_MAX }, (_, i) => fileLog(100 + i)), remove: [id(1)] }],
    ["more words than a batch may hold", { add: Array.from({ length: 11 }, (_, i) => fileLog(100 + i, { text: "a".repeat(LOG_STORED_TEXT_MAX_CHARS) })) }],
    ["a log named twice", { add: [fileLog(1)], remove: [id(1)] }],
    ["more imports than a batch may name", { add: Array.from({ length: LOG_BATCH_IMPORTS_MAX + 1 }, (_, i) => fileLog(i + 1, { importId: id(900 + i) })) }],
    ["a part that is not a list", { add: fileLog(1) }],
    ["an id to remove that is not a uuid", { remove: ["kept-27205"] }],
  ])("refuses %s, and saves none of it", async (_, body) => {
    const response = await sendBatch(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
    expect(await logCount()).toBe(0);
  });

  it("refuses the whole batch when one log in it breaks a rule, with the rule's line", async () => {
    const response = await sendBatch({ add: [fileLog(1), fileLog(2, { rating: 9 })] });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Pick a rating." });
    expect(await logCount()).toBe(0);
  });

  it.each(["{not json", "null", "[]"])("refuses the body %s with a plain line", async (body) => {
    const response = await sendBatch(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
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

  it("stops the writes of one log at the limit, writes nothing, and leaves another person alone", async () => {
    await add(log(1));
    await as(MARA, () => add(log(2)));
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
    await fillLimit(database, "logs-write", TESS);

    for (const send of [() => add(log(9)), () => change(id(1), { text: "Changed." }), () => remove(id(1))]) {
      await expectTooMany(await as(TESS, send), RATE_LIMITS["logs-write"].seconds);
    }
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);

    expect((await as(MARA, () => change(id(2), { text: "Changed." }))).status).toBe(200);
    // Reading and batches have limits of their own.
    expect((await as(TESS, list)).status).toBe(200);
    expect((await sendBatch({ add: [fileLog(3)] })).status).toBe(200);
  });

  it("lets the last write under the limit through, and stops the next", async () => {
    await fillLimit(database, "logs-write", TESS, 1);
    expect((await add(log(1))).status).toBe(201);
    await expectTooMany(await add(log(2)), RATE_LIMITS["logs-write"].seconds);
    expect(await logCount(TESS)).toBe(1);
  });

  it("stops batches at their own limit, and saves nothing of the one refused", async () => {
    await fillLimit(database, "logs-batch", TESS);
    await expectTooMany(await sendBatch({ add: [fileLog(1)] }), RATE_LIMITS["logs-batch"].seconds);
    expect(await logCount()).toBe(0);
    expect((await add(log(2))).status).toBe(201);
  });

  it("counts the films a batch would fetch from TMDB, and asks for none of them when that is over", async () => {
    const tmdb = testTmdb();
    vi.stubGlobal("fetch", tmdb.fetch);
    await fillLimit(database, "films-fetch", TESS, 2);

    // Three films we do not have, with room for two.
    const three = { add: [fileLog(1, { tmdbId: 9001 }), fileLog(2, { tmdbId: 9002 }), fileLog(3, { tmdbId: 9003 }), fileLog(4)] };
    await expectTooMany(await sendBatch(three), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect(await logCount()).toBe(0);

    // Films we already have cost nothing, however many logs name them.
    const ours = await sendBatch({ add: Array.from({ length: LOG_BATCH_MAX }, (_, n) => fileLog(100 + n, { tmdbId: n % 2 ? 1398 : 593 })) });
    expect(batchAnswerSchema.parse(await ours.json()).saved).toHaveLength(LOG_BATCH_MAX);
    expect(tmdb.asked).toEqual([]);
  });

  it("counts a new film once, however many logs of a batch name it", async () => {
    await fillLimit(database, "films-fetch", TESS, 1);
    const response = await sendBatch({ add: [fileLog(1, { tmdbId: NEW_FILM }), fileLog(2, { tmdbId: NEW_FILM })] });
    expect(batchAnswerSchema.parse(await response.json()).saved).toHaveLength(2);
    // The film is here now, so logging it again fetches nothing and is not counted.
    expect((await sendBatch({ add: [fileLog(3, { tmdbId: NEW_FILM })] })).status).toBe(200);
    await expectTooMany(await sendBatch({ add: [fileLog(4, { tmdbId: 9001 })] }), RATE_LIMITS["films-fetch"].seconds);
  });

  it("counts the film one log would fetch toward the same limit", async () => {
    await fillLimit(database, "films-fetch", TESS);
    await expectTooMany(await add(log(1, { tmdbId: NEW_FILM })), RATE_LIMITS["films-fetch"].seconds);
    expect((await add(log(2))).status).toBe(201);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await list(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, list)).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["logs-write", "logs-batch", "films-fetch", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    expect(await (await list()).json()).toEqual({ keptIn: "browser" });
    for (const response of await Promise.all(everyRoute().slice(1))) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Logs can’t be saved on this copy yet." });
    }
  });

  it("never stops an import of 5,000 logs in 100 batches, of films we do not have", { timeout: 120_000 }, async () => {
    const imported = id(900);
    for (let sent = 0; sent < 100; sent++) {
      const logs = Array.from({ length: LOG_BATCH_MAX }, (_, n) => {
        const number = sent * LOG_BATCH_MAX + n;
        return fileLog(1000 + number, { tmdbId: 10_000 + number, importId: imported });
      });
      const response = await sendBatch({ add: logs });
      expect(response.status).toBe(200);
      expect(batchAnswerSchema.parse(await response.json()).notSaved).toEqual([]);
    }
    expect(await logCount(TESS)).toBe(5000);
  });
});
