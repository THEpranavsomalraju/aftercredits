import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { demoFollowing } from "@/lib/demo/people";
import { follow } from "./follows";
import { getPeoplePage, getReader } from "./source";

// What the People page and the review order are given, with a database and without one.

const test = vi.hoisted(() => ({ configured: true, live: false, signedInAs: null as string | null }) as {
  database: TestDatabase | null;
  configured: boolean;
  live: boolean;
  signedInAs: string | null;
});

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
vi.mock("@/lib/env", () => ({ isLiveSite: () => test.live }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const THEO = "33333333-3333-4333-8333-333333333333";

let database: TestDatabase;

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, THEO]) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, live: false, signedInAs: TESS });
  await database.$client.query("delete from profiles");
  await database.$client.query("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara_k'), ($3, 'theo')", [TESS, MARA, THEO]);
});

describe("with a database", () => {
  it("lists the people the signed-in person really follows, and says whose page it is", async () => {
    await follow(TESS, "mara_k");
    const page = await getPeoplePage();
    expect(page.account).toBe(TESS);
    expect(page.following).toEqual(["mara_k"]);
    expect(page.people).toEqual([{ person: { name: "mara_k", color: "var(--ink)", hasPage: true }, match: null, latest: null, recent: [] }]);
  });

  it("never lists a made-up person, and never who someone else follows", async () => {
    await follow(MARA, "theo");
    const page = await getPeoplePage();
    expect(page).toEqual({ people: [], following: [], account: TESS });
    for (const madeUp of demoFollowing) expect(JSON.stringify(page)).not.toContain(madeUp);
  });

  it("lists nobody, and gives no account, when nobody is signed in", async () => {
    await follow(TESS, "mara_k");
    test.signedInAs = null;
    expect(await getPeoplePage()).toEqual({ people: [], following: [] });
    expect(await getReader()).toBeNull();
  });

  it("gives the review order who the person follows, with no matches yet", async () => {
    await follow(TESS, "mara_k");
    await follow(TESS, "theo");
    const reader = await getReader();
    expect(reader?.following.sort()).toEqual(["mara_k", "theo"]);
    expect(reader?.matches).toEqual({});
  });

  it("does not show an empty People page when the database fails, and orders reviews with no reader", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    await expect(getPeoplePage()).rejects.toThrow();
    expect(await getReader()).toBeNull();
    vi.restoreAllMocks();
  });
});

describe("with no database", () => {
  beforeEach(() => {
    test.configured = false;
  });

  it("is the demo's made-up people, with no account to save a follow to", async () => {
    const page = await getPeoplePage();
    expect(page.account).toBeUndefined();
    expect(page.following).toEqual(demoFollowing);
    expect(page.people.length).toBeGreaterThan(0);
    expect((await getReader())?.following).toEqual(demoFollowing);
  });

  it("is nobody on the live site", async () => {
    test.live = true;
    expect(await getPeoplePage()).toEqual({ people: [], following: [] });
    expect(await getReader()).toBeNull();
  });
});
