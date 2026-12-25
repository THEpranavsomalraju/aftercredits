import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { DOUBLE_BILL_LINE_MAX_CHARS, DOUBLE_BILLS_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { doubleBillSchema } from "@/lib/double-bills/model";
import { billsAnswerSchema, savedBillsAnswerSchema } from "@/lib/double-bills/wire";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { GET, PUT } from "./route";

// The two routes for a person's own double bills, against a real Postgres with our real migrations in it. Only the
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
const BILLS = "http://localhost/api/v1/me/double-bills";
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

const ONE = "aaaaaaaa-0000-4000-8000-000000000001";
const TWO = "aaaaaaaa-0000-4000-8000-000000000002";
const THREE = "aaaaaaaa-0000-4000-8000-000000000003";
/** A bill as a request carries it. */
const bill = (id: string, first: number, second: number, line = "Two rooms nobody leaves.") => ({ id, first, second, line });

let tmdb: ReturnType<typeof testTmdb>;

// The route takes nothing from the request at all, not even its address. Next.js still hands it one, so the tests do too.
const read = (address = BILLS) => (GET as (request: Request) => Promise<Response>)(new Request(address));
/** A write. The header says whose bills this browser is showing. `null` leaves it out. */
const keepBody = (body: unknown, showing: string | null = test.signedInAs) =>
  PUT(
    new Request(BILLS, {
      method: "PUT",
      headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
const keep = (bills: unknown, showing?: string | null) => keepBody({ bills }, showing);

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every bill one person has, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    "select coalesce(jsonb_agg(to_jsonb(double_bills) order by position)::text, 'no rows') as rows from double_bills where user_id = $1",
    [person],
  );
  return found.rows;
}

/** A person's bills as the route gives them: each bill's id and its two films by TMDB's id, in order. */
async function billsOf(person: string): Promise<[string, number | undefined, number | undefined][]> {
  const answer = billsAnswerSchema.parse(await (await as(person, () => read())).json());
  return answer.keptIn === "account" ? answer.bills.map((one) => [one.id, one.first.tmdbId, one.second.tmdbId]) : [];
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await addFilm(database, STALKER, { title: "Stalker", year: 1979, posterPath: "/stalker.jpg", accent: "#a1b2c3", directors: ["Andrei Tarkovsky"] });
  await addFilm(database, SOLARIS, { title: "Solaris" });
  await addFilm(database, MIRROR, { title: "Mirror", directors: ["Ana Reyes", "Jun Sato"] });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting a profile takes the person's double bills with it.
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
    await keep([bill(ONE, STALKER, SOLARIS)]);
    const before = await everyRowOf(TESS);

    test.signedInAs = null;
    for (const response of await Promise.all([read(), keep([bill(TWO, SOLARIS, MIRROR)], TESS)])) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all([read(), keep([bill(ONE, STALKER, SOLARIS)])])) {
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(text).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
    }
  });

  it("says the browser keeps the bills where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    expect(await (await read()).json()).toEqual({ keptIn: "browser" });
    const write = await keep([bill(ONE, STALKER, SOLARIS)]);
    expect(write.status).toBe(503);
    expect(await write.json()).toEqual({ error: "Double bills can’t be saved on this copy yet." });
    expect(await sql("select 1 from double_bills")).toEqual([]);
  });
});

describe("the guard against a changed account", () => {
  it("refuses a write that says it is showing another person's bills, and writes nothing", async () => {
    await keep([bill(ONE, STALKER, SOLARIS)]);
    await as(MARA, () => keep([bill(TWO, SOLARIS, MIRROR)]));
    const [tess, mara] = [await everyRowOf(TESS), await everyRowOf(MARA)];

    // Tess is signed in, and the page still shows Mara's bills: Mara was signed in when they were read.
    const response = await as(TESS, () => keep([bill(THREE, MIRROR, STALKER)], MARA));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual(SOMEONE_ELSE);
    expect(await everyRowOf(TESS)).toBe(tess);
    expect(await everyRowOf(MARA)).toBe(mara);
  });

  it("refuses a write that does not say whose bills it is showing, and writes nothing", async () => {
    const response = await keep([bill(ONE, STALKER, SOLARIS)], null);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(CHECK);
    expect(await sql("select 1 from double_bills")).toEqual([]);
  });

  it("is never who the write is for: with the right header the bills are still saved as the person signed in", async () => {
    expect((await keep([bill(ONE, STALKER, SOLARIS)], TESS)).status).toBe(200);
    expect(await sql("select user_id from double_bills")).toEqual([{ user_id: TESS }]);
  });
});

describe("Tess cannot change Mara's double bills", () => {
  it("writes as the person who is signed in, whoever the body or the address names, or refuses the body", async () => {
    await as(MARA, () => keep([bill(ONE, STALKER, SOLARIS)]));
    const before = await everyRowOf(MARA);

    for (const named of [{ userId: MARA }, { user_id: MARA }, { person: MARA }, { username: "mara" }]) {
      const response = await as(TESS, () => keepBody({ bills: [bill(TWO, MIRROR, SOLARIS)], ...named }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
      // A bill that names a person is refused too.
      expect((await as(TESS, () => keep([{ ...bill(TWO, MIRROR, SOLARIS), ...named }]))).status).toBe(400);
    }
    expect(await everyRowOf(TESS)).toBe("no rows");

    // An address that names Mara is not read at all: the write is Tess's.
    const response = await as(TESS, () =>
      PUT(new Request(`${BILLS}?person=${MARA}&user_id=${MARA}`, { method: "PUT", headers: { [SIGNED_IN_AS_HEADER]: TESS }, body: JSON.stringify({ bills: [] }) })),
    );
    expect(response.status).toBe(200);
    expect(await everyRowOf(MARA)).toBe(before);
  });

  it("leaves Mara's bills byte for byte when Tess sends a bill with Mara's id, and keeps Tess's own under it", async () => {
    await as(MARA, () => keep([bill(ONE, STALKER, SOLARIS, "Mara’s line.")]));
    const before = await everyRowOf(MARA);

    // The same id is two bills: one of each person. Nothing tells Tess that Mara has it.
    const response = await as(TESS, () => keep([bill(ONE, MIRROR, SOLARIS, "Tess’s line.")]));
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain("Mara");
    await as(TESS, () => keep([bill(ONE, SOLARIS, MIRROR, "Tess, turned around.")]));
    expect(await everyRowOf(MARA)).toBe(before);
    expect(await billsOf(MARA)).toEqual([[ONE, STALKER, SOLARIS]]);
    expect(await billsOf(TESS)).toEqual([[ONE, SOLARIS, MIRROR]]);

    await as(TESS, () => keep([]));
    expect(await everyRowOf(MARA)).toBe(before);
  });

  it("reads only the bills of the person signed in, whatever the address says, and names no other account", async () => {
    await as(MARA, () => keep([bill(ONE, STALKER, MIRROR, "Mara’s line.")]));
    await as(TESS, () => keep([bill(TWO, SOLARIS, MIRROR, "Tess’s line.")]));
    for (const address of [BILLS, `${BILLS}?person=${MARA}`, `${BILLS}?user_id=${MARA}&username=mara`]) {
      const text = await (await as(TESS, () => read(address))).text();
      expect(text).not.toContain(MARA);
      expect(text).not.toContain("Stalker");
      expect(text).not.toContain("Mara’s line.");
      expect(JSON.parse(text)).toMatchObject({ keptIn: "account", person: TESS, bills: [{ id: TWO, line: "Tess’s line." }] });
    }
  });
});

describe("GET /me/double-bills", () => {
  it("gives a person with no bills none, and makes no row for them", async () => {
    expect(await (await read()).json()).toEqual({ keptIn: "account", person: TESS, bills: [] });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });
});

describe("PUT /me/double-bills", () => {
  it("leaves exactly the bills sent, in that order, and answers with them as the profile draws them", async () => {
    const response = await keep([bill(ONE, STALKER, MIRROR, "  Rooms   nobody\nleaves. "), bill(TWO, SOLARIS, STALKER)]);
    expect(response.status).toBe(200);
    const answer = savedBillsAnswerSchema.parse(await response.json());
    expect(answer.notSaved).toEqual([]);
    expect(answer.bills).toEqual([
      {
        id: ONE,
        first: { filmId: "tmdb-1398", tmdbId: STALKER, title: "Stalker", inCatalogue: true, year: 1979, poster: "https://image.tmdb.org/t/p/w500/stalker.jpg", accent: "#a1b2c3", director: "Andrei Tarkovsky" },
        second: { filmId: "tmdb-1396", tmdbId: MIRROR, title: "Mirror", inCatalogue: true, director: "Ana Reyes and Jun Sato" },
        // On one line and trimmed, as the profile keeps it.
        line: "Rooms nobody leaves.",
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      },
      { id: TWO, first: expect.objectContaining({ tmdbId: SOLARIS }), second: expect.objectContaining({ tmdbId: STALKER }), line: "Two rooms nobody leaves.", createdAt: expect.any(String) },
    ]);
    for (const one of answer.bills) expect(doubleBillSchema.parse(one)).toEqual(one);

    // A new order, a bill turned around, a new line and a bill removed are each the same write.
    await keep([bill(TWO, SOLARIS, STALKER), bill(ONE, STALKER, MIRROR)]);
    expect(await billsOf(TESS)).toEqual([[TWO, SOLARIS, STALKER], [ONE, STALKER, MIRROR]]);
    await keep([bill(TWO, STALKER, SOLARIS, "Turned around."), bill(ONE, STALKER, MIRROR)]);
    expect(await billsOf(TESS)).toEqual([[TWO, STALKER, SOLARIS], [ONE, STALKER, MIRROR]]);
    expect(await sql("select line, position from double_bills order by position")).toEqual([
      { line: "Turned around.", position: 0 },
      { line: "Two rooms nobody leaves.", position: 1 },
    ]);
    await keep([bill(ONE, STALKER, MIRROR)]);
    expect(await billsOf(TESS)).toEqual([[ONE, STALKER, MIRROR]]);
    expect(await sql("select position from double_bills")).toEqual([{ position: 0 }]);
    await keep([]);
    expect(await billsOf(TESS)).toEqual([]);
  });

  it("lets two bills trade their films in one write", async () => {
    await keep([bill(ONE, STALKER, SOLARIS), bill(TWO, SOLARIS, MIRROR)]);
    const response = await keep([bill(ONE, MIRROR, SOLARIS), bill(TWO, SOLARIS, STALKER)]);
    expect(response.status).toBe(200);
    expect(await billsOf(TESS)).toEqual([[ONE, MIRROR, SOLARIS], [TWO, SOLARIS, STALKER]]);
  });

  it("keeps the moment a bill was programmed when it stays, takes an earlier moment for a new one, and never a later one", async () => {
    await keep([{ ...bill(ONE, STALKER, SOLARIS), createdAt: "2026-03-01T10:00:00.000Z" }]);
    await keep([
      { ...bill(TWO, SOLARIS, MIRROR), createdAt: "2999-01-01T00:00:00.000Z" },
      { ...bill(ONE, STALKER, SOLARIS, "A new line."), createdAt: "2026-06-06T10:00:00.000Z" },
    ]);
    const rows = await sql<{ at: string; late: boolean }>("select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as at, created_at > now() as late from double_bills order by position");
    expect(rows[1]).toEqual({ at: "2026-03-01", late: false });
    expect(rows[0].late).toBe(false);
    expect(rows[0].at).not.toBe("2999-01-01");
  });

  it("answers with the rows the database saved, not with what was sent", async () => {
    await database.$client.exec(`
      create function always_this_line() returns trigger language plpgsql as $$
      begin new.line := 'What the database kept.'; return new; end $$;
      create trigger always_this_line before insert on double_bills for each row execute function always_this_line();`);
    try {
      const answer = savedBillsAnswerSchema.parse(await (await keep([bill(ONE, STALKER, SOLARIS, "What was sent.")])).json());
      expect(answer.bills.map((one) => one.line)).toEqual(["What the database kept."]);
    } finally {
      await database.$client.exec("drop trigger always_this_line on double_bills; drop function always_this_line();");
    }
  });

  it("saves a film we do not have from TMDB first, and leaves out and names the bills it cannot load a film of", async () => {
    const answer = savedBillsAnswerSchema.parse(
      await (await keep([bill(ONE, NO_SUCH_FILM, STALKER), bill(TWO, NEW_FILM, STALKER), bill(THREE, SOLARIS, FILM_TMDB_FAILS_FOR)])).json(),
    );
    expect(answer.bills.map((one) => [one.id, one.first.tmdbId, one.second.tmdbId])).toEqual([[TWO, NEW_FILM, STALKER]]);
    expect(answer.notSaved).toEqual([
      { id: ONE, reason: "film-not-found" },
      { id: THREE, reason: "film-unavailable" },
    ]);
    expect(await sql("select position from double_bills")).toEqual([{ position: 0 }]);
  });

  it("writes nothing of the person's, not even a profile row, when no bill could be kept", async () => {
    const answer = savedBillsAnswerSchema.parse(await (await keep([bill(ONE, NO_SUCH_FILM, STALKER)])).json());
    expect(answer).toEqual({ bills: [], notSaved: [{ id: ONE, reason: "film-not-found" }] });
    expect(await sql("select 1 from profiles")).toEqual([]);
  });

  it(`takes ${DOUBLE_BILLS_MAX} bills, and refuses ${DOUBLE_BILLS_MAX + 1} before anything is written`, async () => {
    await sql("insert into films (tmdb_id, title) select 100000 + n, 'Filler ' || n from generate_series(1, $1::int) n", [DOUBLE_BILLS_MAX + 1]);
    const bills = Array.from({ length: DOUBLE_BILLS_MAX + 1 }, (_, i) => bill(`bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`, STALKER, 100001 + i));

    const full = await keep(bills.slice(0, DOUBLE_BILLS_MAX));
    expect(full.status).toBe(200);
    expect(savedBillsAnswerSchema.parse(await full.json()).bills).toHaveLength(DOUBLE_BILLS_MAX);
    const before = await everyRowOf(TESS);

    const over = await keep(bills);
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual(CHECK);
    expect(await everyRowOf(TESS)).toBe(before);
  });

  it("is refused by the database too: no place past the last, no film with itself, and no pair twice", async () => {
    await keep([bill(ONE, STALKER, SOLARIS)]);
    const add = "insert into double_bills (user_id, id, first_film_id, second_film_id, line, position) select $1, gen_random_uuid(), a.id, b.id, $5, $2 from films a, films b where a.tmdb_id = $3 and b.tmdb_id = $4";
    await expect(sql(add, [TESS, DOUBLE_BILLS_MAX, SOLARIS, MIRROR, "A line."])).rejects.toThrow(/double_bills_position_in_row/);
    await expect(sql(add, [TESS, 1, MIRROR, MIRROR, "A line."])).rejects.toThrow(/double_bills_two_films/);
    await expect(sql(add, [TESS, 1, SOLARIS, STALKER, "A line."])).rejects.toThrow(/double_bills_pair_key/);
    await expect(sql(add, [TESS, 1, SOLARIS, MIRROR, " \n "])).rejects.toThrow(/double_bills_line_has_words/);
    await expect(sql(add, [TESS, 1, SOLARIS, MIRROR, "a".repeat(DOUBLE_BILL_LINE_MAX_CHARS + 1)])).rejects.toThrow(/double_bills_line_not_too_long/);
  });

  it("says why a bill with no line is refused, and cuts a line that is too long", async () => {
    const response = await keep([bill(ONE, STALKER, SOLARIS, "  \n ")]);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Say what links the two films." });

    const answer = savedBillsAnswerSchema.parse(await (await keep([bill(ONE, STALKER, SOLARIS, "a".repeat(DOUBLE_BILL_LINE_MAX_CHARS + 20))])).json());
    expect(answer.bills[0].line).toHaveLength(DOUBLE_BILL_LINE_MAX_CHARS);
  });

  it("refuses a film with itself, the same two films twice, an id twice, and anything that is not a list of bills", async () => {
    await keep([bill(ONE, STALKER, SOLARIS)]);
    const before = await everyRowOf(TESS);
    const refused: unknown[] = [
      [bill(ONE, STALKER, STALKER)],
      [bill(ONE, STALKER, SOLARIS), bill(TWO, SOLARIS, STALKER)],
      [bill(ONE, STALKER, SOLARIS), bill(ONE, SOLARIS, MIRROR)],
      [bill("night-one", STALKER, SOLARIS)],
      [bill(ONE, -1, SOLARIS)],
      [{ id: ONE, first: "1398", second: SOLARIS, line: "A line." }],
      [{ id: ONE, first: STALKER, second: SOLARIS }],
      [{ ...bill(ONE, STALKER, SOLARIS), createdAt: "yesterday" }],
      [{ ...bill(ONE, STALKER, SOLARIS), position: 4 }],
      [null],
      "bills",
      7,
      undefined,
    ];
    for (const bills of refused) {
      const response = await keep(bills);
      expect(response.status, JSON.stringify(bills)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    for (const body of ["not json", null, [], { bills: [], position: 0 }]) {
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

  it("stops setting bills at the limit, writes nothing, and leaves another person alone", async () => {
    await keep([bill(ONE, STALKER, SOLARIS)]);
    await as(MARA, () => keep([bill(ONE, SOLARIS, MIRROR)]));
    const before = [await everyRowOf(TESS), await everyRowOf(MARA)];
    await fillLimit(database, "double-bills-write", TESS);

    await expectTooMany(await as(TESS, () => keep([])), RATE_LIMITS["double-bills-write"].seconds);
    expect([await everyRowOf(TESS), await everyRowOf(MARA)]).toEqual(before);

    expect((await as(MARA, () => keep([bill(TWO, STALKER, MIRROR)]))).status).toBe(200);
    // Reading has a limit of its own.
    expect((await as(TESS, () => read())).status).toBe(200);
  });

  it("asks before the body is read: a request over the limit is a 429 whatever it carries", async () => {
    await fillLimit(database, "double-bills-write", TESS);
    await expectTooMany(await keepBody("not json", MARA), RATE_LIMITS["double-bills-write"].seconds);
  });

  it("counts the films it would fetch from TMDB, and asks for none of them when that is over", async () => {
    await keep([bill(ONE, STALKER, SOLARIS)]);
    const before = await everyRowOf(TESS);
    await fillLimit(database, "films-fetch", TESS, 1);

    await expectTooMany(await keep([bill(TWO, 9001, 9002)]), RATE_LIMITS["films-fetch"].seconds);
    expect(tmdb.asked).toEqual([]);
    expect(await everyRowOf(TESS)).toBe(before);
    // Films we already have cost nothing.
    expect((await keep([bill(TWO, SOLARIS, MIRROR)])).status).toBe(200);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await read(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, () => read())).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["double-bills-write", "films-fetch", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    expect(await (await read()).json()).toEqual({ keptIn: "browser" });
    expect((await keep([bill(ONE, STALKER, SOLARIS)])).status).toBe(503);
  });
});
