import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/lib/config";
import { MAY_BE_DELETED, NOT_YOUR_USERNAME } from "@/lib/auth/delete-account-lines";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { DELETE } from "./route";

// Deleting an account, against a real Postgres with our real migrations in it. Only the sign-in is made up.
// Tess deletes hers. Whatever she sends, nothing of Mara's may change.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null, signOut: vi.fn() }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
  signOut: ReturnType<typeof vi.fn>;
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
    return { auth: { getUser: async () => ({ data: { user }, error: null }), signOut: test.signOut } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const NOT_YOURS = { error: NOT_YOUR_USERNAME };

let database: TestDatabase;
let film: string;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

const send = (body: unknown) => DELETE(new Request("http://localhost/api/v1/me", { method: "DELETE", body: JSON.stringify(body) }));

/** Every table of ours, and Supabase's accounts. Read from the database, so a new table is in it from its first day. */
async function everyTable(): Promise<string[]> {
  const found = await sql<{ name: string }>(
    "select tablename as name from pg_tables where schemaname = 'public' and tablename not in ('goose_db_version', 'rate_limits') order by 1",
  );
  return ["auth.users", ...found.map(({ name }) => name)];
}

/** Each table, with its rows as text. Give a person to get only the rows that hold their id anywhere. */
async function rowsWith(person = ""): Promise<Record<string, string[]>> {
  const rows: Record<string, string[]> = {};
  for (const table of await everyTable()) {
    const found = await sql<{ row: string }>(
      `select to_jsonb(one)::text as row from ${table} one where to_jsonb(one)::text like '%' || $1 || '%' order by 1`,
      [person],
    );
    if (found.length > 0) rows[table] = found.map(({ row }) => row);
  }
  return rows;
}

/** One row of everything a person can have, for each of the two, and what joins them. */
async function fill() {
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess'), ($2, 'mara', 'Mara')", [TESS, MARA]);
  for (const [person, n] of [[TESS, 1], [MARA, 2]] as const) {
    const id = (kind: number) => `00000000-0000-4000-8000-0000000000${kind}${n}`;
    // What the import added, as the account keeps it (#358): film ids, and a log as it was, with what the person wrote.
    const record = { importId: id(1), savedFilmIds: [`tmdb-77${n}`], before: [{ id: id(2), text: `Only ${n === 1 ? "Tess" : "Mara"} wrote this.` }] };
    await sql("insert into imports (id, user_id, record) values ($1, $2, $3)", [id(1), person, JSON.stringify(record)]);
    await sql("insert into logs (id, user_id, film_id, rating, review, import_id) values ($1, $2, $3, 4, 'Quiet.', $4)", [id(2), person, film, id(1)]);
    await sql("insert into saved_films (user_id, film_id) values ($1, $2)", [person, film]);
    await sql("insert into lists (id, user_id, name) values ($1, $2, 'Slow films')", [id(3), person]);
    await sql("insert into list_films (list_id, film_id, position) values ($1, $2, 0)", [id(3), film]);
    await sql("insert into favourites (user_id, film_id, position) values ($1, $2, 0)", [person, film]);
    await sql("insert into invites (code, created_by, used_by, used_at) values ($1, $2, $2, now())", [`code-${n}`, person]);
  }
  for (const pair of [[TESS, MARA], [MARA, TESS]]) {
    await sql("insert into follows (follower_id, followee_id) values ($1, $2)", pair);
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", pair);
    await sql("insert into reports (reporter_id, target_type, target_id, reason) values ($1, 'person', $2, 'Made up.')", pair);
  }
}

beforeAll(async () => {
  database = await testDatabase();
  film = await addFilm(database, 1398, { title: "Stalker" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  test.signOut.mockReset().mockResolvedValue({ error: null });
  await sql("delete from reports");
  await sql("delete from invites");
  await sql("delete from rate_limits");
  await sql("delete from auth.users");
  countAgain();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await fill();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a request that is refused", () => {
  afterEach(() => expect(test.signOut).not.toHaveBeenCalled());

  it("is one from a person who is not signed in, whoever's username it carries", async () => {
    const before = await rowsWith();
    test.signedInAs = null;
    const response = await send({ username: "tess" });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
    expect(await rowsWith()).toEqual(before);
  });

  it("is one with another person's username, as a tab sends that was open before someone else signed in", async () => {
    const before = await rowsWith();
    for (const body of [{ username: "mara" }, { username: "mara", id: MARA }, { username: "nobody" }, { username: "tes" }, { username: "%" }]) {
      const response = await send(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(NOT_YOURS);
    }
    expect(await rowsWith()).toEqual(before);
  });

  it("is one that does not say a username", async () => {
    const before = await rowsWith();
    for (const body of [null, {}, { username: "" }, { username: "  " }, { username: 7 }, { username: ["tess"] }]) {
      const response = await send(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
    expect(await rowsWith()).toEqual(before);
  });

  it("is one from a person who has no username yet", async () => {
    await sql("update profiles set username = null where id = $1", [TESS]);
    expect((await send({ username: "tess" })).status).toBe(400);
    expect((await send({ username: "null" })).status).toBe(400);
    expect(await rowsWith(TESS)).toHaveProperty(["auth.users"]);
  });

  it("is one over the limit", async () => {
    await fillLimit(database, "profile-write", TESS);
    const response = await send({ username: "tess" });
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeLessThanOrEqual(RATE_LIMITS["profile-write"].seconds);
    expect(await rowsWith(TESS)).toHaveProperty(["auth.users"]);
  });

  it("is told the account may be deleted when the database does not answer, and that there is none where there is no database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const failed = await send({ username: "tess" });
    expect(failed.status).toBe(503);
    // Never "Nothing was changed": the answer can be lost after the delete went through.
    expect(await failed.json()).toEqual({ error: MAY_BE_DELETED });

    test.configured = false;
    const nowhere = await send({ username: "tess" });
    expect(nowhere.status).toBe(503);
    expect(await nowhere.json()).toEqual({ error: "This copy has no accounts to delete." });
  });
});

describe("every column that points at a person", () => {
  it("goes with the account, or is one of the three that stay and are emptied", async () => {
    const pointing = await sql<{ column: string; rule: string }>(
      `select conrelid::regclass || '.' || attname as column, confdeltype as rule
       from pg_constraint join pg_attribute on attrelid = conrelid and attnum = any (conkey)
       where contype = 'f' and confrelid in ('profiles'::regclass, 'auth.users'::regclass) order by 1`,
    );
    expect(pointing.length).toBeGreaterThan(10);
    // "c" is "on delete cascade", and "n" is "on delete set null". A new column that holds something of a person's needs the first.
    expect(pointing.filter(({ rule }) => rule !== "c")).toEqual([
      { column: "invites.created_by", rule: "n" },
      { column: "invites.used_by", rule: "n" },
      { column: "reports.reporter_id", rule: "n" },
    ]);
  });
});

describe("a person who types their username", () => {
  it("is in no table afterwards, except as the one a report is about", async () => {
    const before = Object.keys(await rowsWith(TESS));
    expect(before).toEqual(["auth.users", "blocks", "favourites", "follows", "imports", "invites", "lists", "logs", "profiles", "reports", "saved_films"]);

    const response = await send({ username: "tess" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });

    const left = await rowsWith(TESS);
    expect(Object.keys(left)).toEqual(["reports"]);
    expect(left.reports.map((row) => JSON.parse(row))).toMatchObject([{ reporter_id: MARA, target_id: TESS }]);
  });

  it("takes what the account noted of their imports with it, and leaves another person's", async () => {
    expect(await sql("select record->'before'->0->>'text' as wrote from imports order by 1")).toEqual([{ wrote: "Only Mara wrote this." }, { wrote: "Only Tess wrote this." }]);
    expect((await send({ username: "tess" })).status).toBe(200);
    expect(await sql("select user_id, record->'savedFilmIds' as saved, record->'before'->0->>'text' as wrote from imports")).toEqual([{ user_id: MARA, saved: ["tmdb-772"], wrote: "Only Mara wrote this." }]);
    // Nothing anywhere still holds a word of it.
    expect(Object.keys(await rowsWith("Only Tess wrote this."))).toEqual([]);
    expect(Object.keys(await rowsWith("tmdb-771"))).toEqual([]);
  });

  it("changes nothing of another person's, beyond the follow and the block between them", async () => {
    const before = await rowsWith(MARA);
    expect((await send({ username: "tess" })).status).toBe(200);
    expect(Object.keys(await rowsWith(TESS))).toEqual(["reports"]);
    const after = await rowsWith(MARA);
    for (const table of Object.keys(before).filter((table) => !["blocks", "follows", "reports"].includes(table))) {
      expect(after[table], table).toEqual(before[table]);
    }
    expect(await sql("select count(*)::int as n from list_films")).toEqual([{ n: 1 }]);
    expect(await sql("select count(*)::int as n from films")).toEqual([{ n: 1 }]);
  });

  it("leaves the reports they made and a used invite code, without their name", async () => {
    expect((await send({ username: "tess" })).status).toBe(200);
    expect(await sql("select reporter_id from reports where target_id = $1", [MARA])).toEqual([{ reporter_id: null }]);
    expect(await sql("select created_by, used_by, used_at is not null as used from invites where code = 'code-1'")).toEqual([
      { created_by: null, used_by: null, used: true },
    ]);
  });

  it("may type capitals and spaces around it", async () => {
    expect((await send({ username: " Tess " })).status).toBe(200);
    expect(await sql("select id from auth.users")).toEqual([{ id: MARA }]);
  });

  it("is signed out of this browser", async () => {
    await send({ username: "tess" });
    expect(test.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
  });

  it("is told it is deleted, also when the sign-in could not be taken out of the browser", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    test.signOut.mockRejectedValue(new Error("fetch failed"));
    const response = await send({ username: "tess" });
    expect(response.status).toBe(200);
    expect(await sql("select id from auth.users")).toEqual([{ id: MARA }]);
    expect(log).toHaveBeenCalledOnce();
  });
});
