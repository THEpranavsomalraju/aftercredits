import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { IMPORT_RECORD_MAX_BYTES, IMPORT_UNDO_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { importsAnswerSchema, keptImportAnswerSchema } from "@/lib/import/record-wire";
import type { ImportRecord } from "@/lib/import/trail";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { DELETE, GET as read, PUT } from "./[id]/record/route";
import { GET } from "./route";

// The routes that keep what an import added (#358), against a real Postgres with our real migrations in it. Only
// the sign-in is made up. Two people, Tess and Mara: whatever Tess sends, Mara's rows must come out exactly as
// they were, and nothing of Mara's record may ever reach Tess. A record can hold what a person wrote on a log.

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
const IMPORTS = "http://localhost/api/v1/me/imports";
const AN_IMPORT = "33333333-3333-4333-8333-333333333333";
const MARAS_IMPORT = "44444444-4444-4444-8444-444444444444";
const CHECK = { error: "Check what you sent." };
const NOT_THERE = { error: "That import isn’t in your account." };
const TOO_LARGE = { error: "That’s more than your account keeps for one import." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };

/** A log as a record keeps one the import gave a watch date: here with words only its author may read. */
const log = (text: string, watchedOn?: string) => ({
  id: "55555555-5555-4555-8555-555555555555",
  film: { filmId: "tmdb-1398", tmdbId: 1398, title: "A Quiet Orbit" },
  text,
  loggedAt: "2026-11-01T10:00:00.000Z",
  ...(watchedOn && { watchedOn }),
});

/** What an import added, with one of everything a record can hold. */
const record = (importId = AN_IMPORT, wrote = "Tess wrote this."): ImportRecord => ({
  importId,
  at: "2026-12-24T10:00:00.000Z",
  savedFilmIds: ["tmdb-593"],
  lists: [{ listId: "66666666-6666-4666-8666-666666666666", source: "https://boxd.it/made-up", filmIds: ["tmdb-27205"] }],
  before: [log(wrote)],
  filled: [log(wrote, "2026-02-02")],
  restored: { saved: [{ filmId: "tmdb-11", savedAt: "2026-03-01T10:00:00.000Z" }], lists: [{ listId: "77777777-7777-4777-8777-777777777777", made: true, filmIds: ["tmdb-12"] }] },
});

function write(method: string, body?: unknown, showing: string | null = test.signedInAs): RequestInit {
  return {
    method,
    headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  };
}

const at = (id: string) => ({ params: Promise.resolve({ id }) });
const address = (id: string) => `${IMPORTS}/${id}/record`;
const list = () => (GET as () => Promise<Response>)();
const ask = (id = AN_IMPORT) => read(new Request(address(id)), at(id));
const keep = (id: string = AN_IMPORT, body: unknown = { record: record(id) }, showing?: string | null) => PUT(new Request(address(id), write("PUT", body, showing)), at(id));
const forget = (id = AN_IMPORT, showing?: string | null) => DELETE(new Request(address(id), write("DELETE", undefined, showing)), at(id));

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every import row of one person, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string[]> {
  const rows = await sql<{ row: string }>("select to_jsonb(imports)::text as row from imports where user_id = $1 order by id", [person]);
  return rows.map(({ row }) => row);
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting a profile takes the person's imports with it.
  await sql("delete from profiles");
  await sql("delete from rate_limits");
  countAgain();
  // Mara has an import of her own, with a record.
  expect((await as(MARA, () => keep(MARAS_IMPORT, { record: record(MARAS_IMPORT, "Mara wrote this.") }))).status).toBe(200);
  test.signedInAs = TESS;
});

describe("keeping a record", () => {
  it("makes the import's row when it has none, names every column, and answers with the row that was saved", async () => {
    const response = await keep();
    expect(response.status).toBe(200);
    const answer = keptImportAnswerSchema.parse(await response.json());
    expect(answer).toEqual({ import: { id: AN_IMPORT, record: record() } });

    // The answer is what the database holds, read back from it.
    const [row] = await sql<{ user_id: string; status: string; total: number; error: string | null; record: unknown }>(
      "select user_id, status, total, error, record from imports where id = $1",
      [AN_IMPORT],
    );
    expect(row).toEqual({ user_id: TESS, status: "done", total: 0, error: null, record: record() });
    // A person with no profile row yet gets one, as with their first log.
    expect(await sql("select id from profiles where id = $1", [TESS])).toEqual([{ id: TESS }]);
  });

  it("keeps the record on a row the import's logs made first, and leaves the rest of the row as it was", async () => {
    await sql("insert into profiles (id) values ($1) on conflict do nothing", [TESS]);
    await sql("insert into imports (id, user_id, status, total, created_at) values ($1, $2, 'done', 12, '2026-01-01T00:00:00Z')", [AN_IMPORT, TESS]);
    expect((await keep()).status).toBe(200);
    expect(await sql("select total, created_at::text, record->>'importId' as import from imports where id = $1", [AN_IMPORT])).toEqual([
      { total: 12, created_at: "2026-01-01 00:00:00+00", import: AN_IMPORT },
    ]);
  });

  it("puts a newer record in place of the one before it, and sending the same one twice changes nothing", async () => {
    await keep();
    const once = await everyRowOf(TESS);
    await keep();
    expect(await everyRowOf(TESS)).toEqual(once);

    const newer = { ...record(), savedFilmIds: ["tmdb-593", "tmdb-600"] };
    expect(await (await keep(AN_IMPORT, { record: newer })).json()).toEqual({ import: { id: AN_IMPORT, record: newer } });
    expect(await sql("select count(*)::int as n from imports where user_id = $1", [TESS])).toEqual([{ n: 1 }]);
  });

  it("keeps only what a record is: an entry that is not a log is dropped, and nothing else gets in", async () => {
    const sent = { ...record(), before: [log("Tess wrote this."), { id: "not a log" }] };
    const answer = keptImportAnswerSchema.parse(await (await keep(AN_IMPORT, { record: sent })).json());
    expect(answer.import.record?.before).toEqual([log("Tess wrote this.")]);
    expect(await sql("select jsonb_array_length(record->'before') as n from imports where id = $1", [AN_IMPORT])).toEqual([{ n: 1 }]);
  });

  it.each([
    ["nothing at all", ""],
    ["text that is not JSON", "not json"],
    ["no record", {}],
    ["a record that is not an object", { record: [] }],
    ["a record with a part missing", { record: { importId: AN_IMPORT, at: "2026-12-24T10:00:00.000Z" } }],
    ["a record of another import", { record: record(MARAS_IMPORT) }],
    ["a record with something else in it", { record: { ...record(), userId: MARA } }],
    ["a record worked out in a browser that did not run the import", { record: { ...record(), elsewhere: true } }],
    ["something beside the record", { record: record(), userId: MARA }],
  ])("refuses %s, and keeps nothing", async (_name, body) => {
    const response = await keep(AN_IMPORT, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(CHECK);
    expect(await everyRowOf(TESS)).toEqual([]);
  });

  it("refuses an address that is not an import's id", async () => {
    for (const id of ["1", "not-an-id", `${AN_IMPORT}0`]) {
      expect((await keep(id, { record: record(id) })).status).toBe(400);
      expect((await ask(id)).status).toBe(400);
      expect((await forget(id)).status).toBe(400);
    }
    expect(await everyRowOf(TESS)).toEqual([]);
  });

  it("refuses a record over IMPORT_RECORD_MAX_BYTES before it reads it, and keeps one that is under", async () => {
    // Words on a log are the one part of a record with no small limit of its own.
    const withWords = (chars: number) => JSON.stringify({ record: { ...record(), before: [], filled: [], savedFilmIds: Array.from({ length: Math.ceil(chars / 10) }, (_, n) => `tmdb-${String(n).padStart(5, "0")}`) } });
    const over = await keep(AN_IMPORT, withWords(IMPORT_RECORD_MAX_BYTES));
    expect(over.status).toBe(400);
    expect(await over.json()).toEqual(TOO_LARGE);
    expect(await everyRowOf(TESS)).toEqual([]);

    expect((await keep(AN_IMPORT, withWords(IMPORT_RECORD_MAX_BYTES / 4))).status).toBe(200);
    expect(await sql("select pg_column_size(record) <= $2 as fits from imports where id = $1", [AN_IMPORT, IMPORT_RECORD_MAX_BYTES])).toEqual([{ fits: true }]);
  });

  it("answers the same way when it is the database's own limit that refuses the record", async () => {
    // Under the limit as it is sent, and over it as the database holds it: short pieces take more room there.
    const ids = Array.from({ length: Math.floor((IMPORT_RECORD_MAX_BYTES - 1_000) / 4) }, () => "1");
    const body = JSON.stringify({ record: { ...record(), before: [], filled: [], savedFilmIds: ids } });
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(IMPORT_RECORD_MAX_BYTES);
    const response = await keep(AN_IMPORT, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(TOO_LARGE);
    expect(await everyRowOf(TESS)).toEqual([]);
  });
});

describe("one person and another's import", () => {
  it("does not keep a record on another person's import, and answers as for one that is not there", async () => {
    const before = await everyRowOf(MARA);
    const response = await keep(MARAS_IMPORT, { record: record(MARAS_IMPORT, "Tess wrote over it.") });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_THERE);
    expect(await everyRowOf(MARA)).toEqual(before);
    expect(await everyRowOf(TESS)).toEqual([]);
  });

  it("does not read another person's record, or say that it exists", async () => {
    const theirs = await ask(MARAS_IMPORT);
    const nobodys = await ask("99999999-9999-4999-8999-999999999999");
    expect([theirs.status, nobodys.status]).toEqual([404, 404]);
    expect(await theirs.text()).toBe(await nobodys.text());
    // Her own browser reads it.
    expect(await (await as(MARA, () => ask(MARAS_IMPORT))).json()).toEqual({ import: { id: MARAS_IMPORT, record: record(MARAS_IMPORT, "Mara wrote this.") } });
  });

  it("does not forget another person's record", async () => {
    const before = await everyRowOf(MARA);
    const response = await forget(MARAS_IMPORT);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual(NOT_THERE);
    expect(await everyRowOf(MARA)).toEqual(before);
  });

  it("lists only the asker's own records, and says whose they are", async () => {
    await keep();
    const mine = importsAnswerSchema.parse(await (await list()).json());
    expect(mine).toEqual({ keptIn: "account", person: TESS, records: [record()] });
    expect(JSON.stringify(mine)).not.toContain("Mara wrote this.");

    const hers = importsAnswerSchema.parse(await (await as(MARA, () => list())).json());
    expect(hers).toEqual({ keptIn: "account", person: MARA, records: [record(MARAS_IMPORT, "Mara wrote this.")] });
  });

  it("takes who is asking from the sign-in alone: an id in the body or the header changes nothing", async () => {
    // The header names Mara while Tess is signed in: the page is showing someone else's things, so nothing is written.
    for (const response of [await keep(AN_IMPORT, { record: record() }, MARA), await forget(MARAS_IMPORT, MARA)]) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    // A request made by hand, with no header at all.
    expect((await keep(AN_IMPORT, { record: record() }, null)).status).toBe(400);
    expect((await forget(AN_IMPORT, null)).status).toBe(400);
    expect(await everyRowOf(TESS)).toEqual([]);
    expect(await sql("select count(*)::int as n from imports where record is not null")).toEqual([{ n: 1 }]);
  });
});

describe("reading and forgetting", () => {
  it("reads the record back, and null for an import that never had one", async () => {
    await keep();
    expect(await (await ask()).json()).toEqual({ import: { id: AN_IMPORT, record: record() } });

    // An import made before the account kept records: a row, and nothing on it.
    const old = "88888888-8888-4888-8888-888888888888";
    await sql("insert into imports (id, user_id, status) values ($1, $2, 'done')", [old, TESS]);
    expect(await (await ask(old)).json()).toEqual({ import: { id: old, record: null } });
    expect(importsAnswerSchema.parse(await (await list()).json())).toMatchObject({ records: [record()] });
  });

  it("forgets the record and keeps the row, so the account still says the person has imported", async () => {
    await keep();
    const response = await forget();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ import: { id: AN_IMPORT, record: null } });
    expect(await sql("select user_id, status, record from imports where id = $1", [AN_IMPORT])).toEqual([{ user_id: TESS, status: "done", record: null }]);
    expect(importsAnswerSchema.parse(await (await list()).json())).toMatchObject({ records: [] });
    // Forgetting twice is the same as once, and an import that is not there has nothing to forget.
    expect((await forget()).status).toBe(200);
    expect((await forget("99999999-9999-4999-8999-999999999999")).status).toBe(404);
  });

  it("reads a stored record that is no longer one as no record, and never fails on it", async () => {
    await keep();
    await sql(`update imports set record = '{"importId": 7}' where id = $1`, [AN_IMPORT]);
    expect(await (await ask()).json()).toEqual({ import: { id: AN_IMPORT, record: null } });
    expect(importsAnswerSchema.parse(await (await list()).json())).toMatchObject({ records: [] });
  });

  it("lists the newest first, and no more than IMPORT_UNDO_MAX of them", async () => {
    await sql("insert into profiles (id) values ($1) on conflict do nothing", [TESS]);
    const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;
    for (let n = 1; n <= IMPORT_UNDO_MAX + 2; n++) {
      await sql("insert into imports (id, user_id, status, record, created_at) values ($1, $2, 'done', $3, now() - make_interval(days => $4))", [
        id(n),
        TESS,
        JSON.stringify({ ...record(id(n)), before: [], filled: [] }),
        n,
      ]);
    }
    const answer = importsAnswerSchema.parse(await (await list()).json());
    if (answer.keptIn !== "account") throw new Error("The account keeps them here.");
    expect(answer.records.map((one) => one.importId)).toEqual(Array.from({ length: IMPORT_UNDO_MAX }, (_, n) => id(n + 1)));
  });

  it("lists no more than IMPORT_RECORD_MAX_BYTES of records together, and always the newest", async () => {
    await sql("insert into profiles (id) values ($1) on conflict do nothing", [TESS]);
    const id = (n: number) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;
    // Three records of a little over a third of the limit each: two fit together, and the third does not.
    const ids = Array.from({ length: Math.ceil(IMPORT_RECORD_MAX_BYTES / 3 / 13) }, (_, n) => `tmdb-${String(n).padStart(5, "0")}`);
    for (let n = 1; n <= 3; n++) {
      await sql("insert into imports (id, user_id, status, record, created_at) values ($1, $2, 'done', $3, now() - make_interval(days => $4))", [
        id(n),
        TESS,
        JSON.stringify({ ...record(id(n)), before: [], filled: [], savedFilmIds: ids }),
        n,
      ]);
    }
    const response = await list();
    const text = await response.text();
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(IMPORT_RECORD_MAX_BYTES);
    const answer = importsAnswerSchema.parse(JSON.parse(text));
    if (answer.keptIn !== "account") throw new Error("The account keeps them here.");
    expect(answer.records.map((one) => one.importId)).toEqual([id(1), id(2)]);
    // The one left out is still there to ask for by its id, which is what undo does.
    expect(keptImportAnswerSchema.parse(await (await ask(id(3))).json()).import.record?.importId).toBe(id(3));
  });
});

describe("a visitor, a copy with no database, and a database that fails", () => {
  it("refuses a visitor who is not signed in, and tells them nothing", async () => {
    test.signedInAs = null;
    for (const response of [await list(), await ask(MARAS_IMPORT), await keep(), await forget(MARAS_IMPORT)]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await sql("select count(*)::int as n from imports")).toEqual([{ n: 1 }]);
  });

  it("says the browser keeps them on a copy with no database, and writes nothing there", async () => {
    test.configured = false;
    expect(await (await list()).json()).toEqual({ keptIn: "browser" });
    for (const response of [await ask(), await keep(), await forget()]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Imports can’t be saved on this copy yet." });
    }
  });

  it("answers a 503 that gives nothing away when the database fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of [await list(), await ask(), await keep(), await forget()]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    }
    vi.restoreAllMocks();
  });
});

describe("rate limits", () => {
  const TOO_MANY = /^That’s too many in a short time\. Try again in \d+ (second|minute|hour)s?\.$/;

  it("stops keeping and forgetting at the limit, before the body is read, and leaves another person alone", async () => {
    await keep();
    const before = await everyRowOf(TESS);
    await fillLimit(database, "import-record-write", TESS);

    for (const send of [() => keep(AN_IMPORT, "not json", null), () => forget()]) {
      const response = await as(TESS, send);
      expect(response.status).toBe(429);
      expect(Number(response.headers.get("Retry-After"))).toBeLessThanOrEqual(RATE_LIMITS["import-record-write"].seconds);
      expect(await response.json()).toEqual({ error: expect.stringMatching(TOO_MANY) });
    }
    expect(await everyRowOf(TESS)).toEqual(before);
    // Reading has a limit of its own, and so has Mara.
    expect((await as(TESS, () => ask())).status).toBe(200);
    expect((await as(MARA, () => forget(MARAS_IMPORT))).status).toBe(200);
  });

  it("stops reading at the limit for reads", async () => {
    await fillLimit(database, "me-read", TESS);
    expect((await list()).status).toBe(429);
    expect((await ask()).status).toBe(429);
  });
});
