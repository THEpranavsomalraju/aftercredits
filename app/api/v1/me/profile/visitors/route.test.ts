import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { personForVisitors } from "@/lib/people/public";
import { isHiddenFromVisitors } from "@/lib/profile/hidden";
import { PUT as saveProfile } from "../route";
import { PUT } from "./route";

// The switch that hides a person from visitors without an account (#321), against a real Postgres with our real
// migrations in it. Only the sign-in is made up.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED");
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
const tess = { username: "tess", displayName: "Tess Lindqvist", about: "Slow films.", link: "", pronouns: "", showCounts: true };

const put = (body: string) => PUT(new Request("http://localhost/api/v1/me/profile/visitors", { method: "PUT", body }));
const send = (body: unknown) => put(JSON.stringify(body));
const hide = (hiddenFromVisitors: boolean) => send({ hiddenFromVisitors });

let database: TestDatabase;
const sql = async (query: string) => (await database.$client.query<Record<string, unknown>>(query)).rows;
const rows = () => sql("select id, username, hidden_from_visitors from profiles order by id");

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ('" + TESS + "', 'tess', 'Tess Lindqvist'), ('" + MARA + "', 'mara', 'Mara Okafor')");
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();
});

describe("PUT /api/v1/me/profile/visitors", () => {
  it("is off for everyone until they turn it on", async () => {
    expect(await rows()).toEqual([
      { id: TESS, username: "tess", hidden_from_visitors: false },
      { id: MARA, username: "mara", hidden_from_visitors: false },
    ]);
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
    expect(await personForVisitors("tess")).not.toBeNull();
  });

  it("turns it on and off for the person who is signed in, answers with what was saved, and a visitor's read follows", async () => {
    const on = await hide(true);
    expect(on.status).toBe(200);
    expect(await on.json()).toEqual({ hiddenFromVisitors: true });
    expect(await isHiddenFromVisitors(TESS)).toBe(true);
    expect(await personForVisitors("tess")).toBeNull();

    const off = await hide(false);
    expect(await off.json()).toEqual({ hiddenFromVisitors: false });
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
    expect(await personForVisitors("tess")).toMatchObject({ username: "tess" });
  });

  it("changes nobody else's, and nothing else of the person's own", async () => {
    await hide(true);
    expect(await rows()).toEqual([
      { id: TESS, username: "tess", hidden_from_visitors: true },
      { id: MARA, username: "mara", hidden_from_visitors: false },
    ]);
    expect(await personForVisitors("mara")).not.toBeNull();
    expect(await sql("select display_name from profiles where username = 'tess'")).toEqual([{ display_name: "Tess Lindqvist" }]);
  });

  it("takes whose profile it is from the sign-in only: an id or a username that is sent is refused", async () => {
    for (const body of [
      { hiddenFromVisitors: true, id: MARA },
      { hiddenFromVisitors: true, userId: MARA },
      { hiddenFromVisitors: true, username: "mara" },
    ]) {
      const response = await send(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
    expect(await isHiddenFromVisitors(MARA)).toBe(false);
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
  });

  it("refuses anything that is not one true or false, and writes nothing", async () => {
    for (const body of ["", "not json", "null", "true", "{}", '{"hiddenFromVisitors":"yes"}', '{"hiddenFromVisitors":1}', '{"hiddenFromVisitors":null}', '{"hidden_from_visitors":true}']) {
      const response = await put(body);
      expect(response.status, body).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
  });

  it("refuses a person who is not signed in, and writes nothing", async () => {
    test.signedInAs = null;
    const response = await hide(true);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
    expect((await rows()).map((row) => row.hidden_from_visitors)).toEqual([false, false]);
  });

  it("makes the row for a person who has none yet, with no username", async () => {
    await sql("delete from profiles");
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
    expect(await (await hide(true)).json()).toEqual({ hiddenFromVisitors: true });
    expect(await rows()).toEqual([{ id: TESS, username: null, hidden_from_visitors: true }]);
  });

  it("is kept when the profile is saved afterwards", async () => {
    await hide(true);
    const saved = await saveProfile(new Request("http://localhost/api/v1/me/profile", { method: "PUT", body: JSON.stringify({ ...tess, about: "Slower films." }) }));
    expect(saved.status).toBe(200);
    // The profile's own answer does not carry the switch, and saving it does not touch the column.
    expect(JSON.stringify(await saved.json())).not.toMatch(/hidden/i);
    expect(await isHiddenFromVisitors(TESS)).toBe(true);
    expect(await personForVisitors("tess")).toBeNull();
  });

  it("is counted toward the limit for profile writes, and refused past it", async () => {
    await fillLimit(database, "profile-write", TESS);
    const response = await hide(true);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).not.toBeNull();
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
    expect(RATE_LIMITS["profile-write"].max).toBeGreaterThan(0);
  });

  it("gives an honest error when the database does not answer, and never says a write was saved where there is none", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const failed = await hide(true);
    expect(failed.status).toBe(503);
    expect(await failed.json()).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    expect(log).toHaveBeenCalled();
    log.mockRestore();

    Object.assign(test, { database, configured: false });
    countAgain();
    expect((await hide(true)).status).toBe(503);
    test.configured = true;
    expect(await isHiddenFromVisitors(TESS)).toBe(false);
  });
});
