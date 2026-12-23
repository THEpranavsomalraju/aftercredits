import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FOLLOWS_MAX } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { follow, listFollowing, unfollow } from "./follows";

// These run against a real Postgres with our real migrations in it. Tess and Mara follow people, and most tests
// end by proving that what one of them did left the other's rows exactly as they were.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const THEO = "33333333-3333-4333-8333-333333333333";
/** Signed in, and never chose a username. */
const NAMELESS = "44444444-4444-4444-8444-444444444444";

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every follow one person made, every column, as text. Two of these are equal only when nothing at all changed. */
async function followsOf(person: string): Promise<string> {
  const [found] = await sql<{ rows: string }>(
    "select coalesce(jsonb_agg(to_jsonb(follows) order by followee_id)::text, 'no rows') as rows from follows where follower_id = $1",
    [person],
  );
  return found.rows;
}

const followCount = async (person: string) => (await sql<{ n: number }>("select count(*)::int as n from follows where follower_id = $1", [person]))[0].n;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

beforeAll(async () => {
  database = test.database = await testDatabase();
  for (const person of [TESS, MARA, THEO, NAMELESS]) await addAccount(database, person);
});

beforeEach(async () => {
  // Deleting the accounts made to fill a list, and every profile, takes the follows and blocks with them.
  await sql("delete from auth.users where id not in ($1, $2, $3, $4)", [TESS, MARA, THEO, NAMELESS]);
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess'), ($2, 'mara_k', 'Mara K'), ($3, 'theo', null)", [TESS, MARA, THEO]);
  await sql("insert into profiles (id) values ($1)", [NAMELESS]);
});

/** Makes `people` more accounts with usernames, and has `person` follow every one of them. */
async function fill(person: string, people: number): Promise<void> {
  await sql("insert into auth.users (id) select gen_random_uuid() from generate_series(1, $1::int)", [people]);
  await sql(
    `insert into profiles (id, username)
     select id, 'filler_' || row_number() over () from auth.users where id not in ($1, $2, $3, $4)`,
    [TESS, MARA, THEO, NAMELESS],
  );
  await sql("insert into follows (follower_id, followee_id) select $1, id from profiles where username like 'filler\\_%'", [person]);
}

describe("follow", () => {
  it("follows a person by username and gives the follow back as the database saved it", async () => {
    const outcome = await follow(TESS, "mara_k");
    expect(outcome).toMatchObject({ made: true, followed: { username: "mara_k", displayName: "Mara K" } });
    const { followed } = outcome as { followed: { since: string } };
    expect(followed.since).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Math.abs(Date.parse(followed.since) - Date.now())).toBeLessThan(60_000);
    expect(await sql("select follower_id, followee_id from follows")).toEqual([{ follower_id: TESS, followee_id: MARA }]);
  });

  it("answers with the row the database holds, not with what was sent", async () => {
    // The database changes the moment on its way in, which no request asked for.
    await database.$client.exec(`
      create function followed_long_ago() returns trigger language plpgsql as $$
      begin new.created_at := '2020-02-02T02:02:02Z'; return new; end $$;
      create trigger followed_long_ago before insert on follows for each row execute function followed_long_ago();`);
    try {
      expect(await follow(TESS, "mara_k")).toMatchObject({ followed: { since: "2020-02-02T02:02:02.000Z" } });
    } finally {
      await database.$client.exec("drop trigger followed_long_ago on follows; drop function followed_long_ago();");
    }
  });

  it("finds a username however its capitals were typed", async () => {
    expect(await follow(TESS, "Mara_K")).toMatchObject({ made: true, followed: { username: "mara_k" } });
  });

  it("makes a name from the username for a person who gave none", async () => {
    expect(await follow(TESS, "theo")).toMatchObject({ followed: { username: "theo", displayName: expect.stringMatching(/\S/) } });
  });

  it("follows a person once: the second time gives the row that was there, untouched", async () => {
    await follow(TESS, "mara_k");
    const before = await followsOf(TESS);

    expect(await follow(TESS, "mara_k")).toMatchObject({ made: false, followed: { username: "mara_k" } });
    expect(await followsOf(TESS)).toBe(before);
    expect(await followCount(TESS)).toBe(1);
  });

  it("is one way: following someone does not make them follow back", async () => {
    await follow(TESS, "mara_k");
    expect(await listFollowing(MARA)).toEqual([]);
    expect(await follow(MARA, "tess")).toMatchObject({ made: true });
    expect(await followCount(TESS)).toBe(1);
    expect(await followCount(MARA)).toBe(1);
  });

  it("refuses a person's own username", async () => {
    expect(await follow(TESS, "tess")).toBe("yourself");
    expect(await followCount(TESS)).toBe(0);
  });

  it("says a username nobody has was not found, and writes nothing", async () => {
    expect(await follow(TESS, "nobody_here")).toBe("not-found");
    expect(await follow(TESS, "")).toBe("not-found");
    expect(await follow(TESS, "mara_k' or '1'='1")).toBe("not-found");
    expect(await followCount(TESS)).toBe(0);
  });

  it("lets a person with no username follow, and makes their profile row when they have none", async () => {
    await sql("delete from profiles where id = $1", [NAMELESS]);
    expect(await follow(NAMELESS, "mara_k")).toMatchObject({ made: true });
    expect(await sql("select username from profiles where id = $1", [NAMELESS])).toEqual([{ username: null }]);
  });

  it("answers a block, in either direction, exactly like a person who does not exist", async () => {
    await block(MARA, TESS);
    await block(TESS, THEO);

    const nobody = await follow(TESS, "nobody_here");
    expect(await follow(TESS, "mara_k")).toEqual(nobody);
    expect(await follow(TESS, "theo")).toEqual(nobody);
    expect(await followCount(TESS)).toBe(0);
    // A block between two other people is nothing to a third.
    expect(await follow(NAMELESS, "mara_k")).toMatchObject({ made: true });
  });

  it("refuses the follow over FOLLOWS_MAX, and still answers for a person already followed", async () => {
    await fill(TESS, FOLLOWS_MAX - 1);
    expect(await follow(TESS, "mara_k")).toMatchObject({ made: true });
    expect(await follow(TESS, "theo")).toBe("full");
    expect(await followCount(TESS)).toBe(FOLLOWS_MAX);
    // Sending a follow again is not a new follow, so a full list does not refuse it.
    expect(await follow(TESS, "mara_k")).toMatchObject({ made: false });
    // One person's full list is nothing to another person.
    expect(await follow(MARA, "theo")).toMatchObject({ made: true });
  });
});

describe("listFollowing", () => {
  it("gives the people a person follows, newest follow first", async () => {
    await follow(TESS, "mara_k");
    await follow(TESS, "theo");
    await sql("update follows set created_at = '2026-01-01T00:00:00Z' where followee_id = $1", [THEO]);

    const following = await listFollowing(TESS);
    expect(following.map((person) => person.username)).toEqual(["mara_k", "theo"]);
    expect(following[1]).toMatchObject({ since: "2026-01-01T00:00:00.000Z" });
  });

  it("is empty for a person who follows nobody, and for a person with no profile row", async () => {
    await follow(MARA, "tess");
    expect(await listFollowing(TESS)).toEqual([]);
    expect(await listFollowing("55555555-5555-4555-8555-555555555555")).toEqual([]);
  });

  it("never gives one person who another follows, and never who follows them", async () => {
    await follow(TESS, "mara_k");
    await follow(MARA, "theo");
    await follow(THEO, "tess");

    expect((await listFollowing(TESS)).map((person) => person.username)).toEqual(["mara_k"]);
    expect((await listFollowing(MARA)).map((person) => person.username)).toEqual(["theo"]);
    // No id of any account is in an answer: a person is named by username alone.
    expect(JSON.stringify(await listFollowing(TESS))).not.toMatch(new RegExp([TESS, MARA, THEO].join("|")));
  });

  it("leaves out a person a block now stands between, in either direction, and a person who has no username any more", async () => {
    await sql("insert into auth.users (id) values ('66666666-6666-4666-8666-666666666666')");
    await sql("insert into profiles (id, username) values ('66666666-6666-4666-8666-666666666666', 'ines')");
    for (const username of ["mara_k", "theo", "ines"]) await follow(TESS, username);

    await block(MARA, TESS);
    await block(TESS, THEO);
    expect((await listFollowing(TESS)).map((person) => person.username)).toEqual(["ines"]);

    await sql("update profiles set username = null where username = 'ines'");
    expect(await listFollowing(TESS)).toEqual([]);
  });

  it("holds a whole full list in one read", async () => {
    await fill(TESS, FOLLOWS_MAX);
    expect(await listFollowing(TESS)).toHaveLength(FOLLOWS_MAX);
  });
});

describe("unfollow", () => {
  it("stops following and gives the username", async () => {
    await follow(TESS, "mara_k");
    await follow(TESS, "theo");

    expect(await unfollow(TESS, "Mara_K")).toBe("mara_k");
    expect((await listFollowing(TESS)).map((person) => person.username)).toEqual(["theo"]);
  });

  it("gives null for a person who was not followed, and for a username nobody has", async () => {
    await follow(TESS, "mara_k");
    expect(await unfollow(TESS, "theo")).toBeNull();
    expect(await unfollow(TESS, "nobody_here")).toBeNull();
    expect(await followCount(TESS)).toBe(1);
  });

  it("is safe to send twice", async () => {
    await follow(TESS, "mara_k");
    expect(await unfollow(TESS, "mara_k")).toBe("mara_k");
    expect(await unfollow(TESS, "mara_k")).toBeNull();
  });

  it("leaves everyone else's follows exactly as they were", async () => {
    await follow(MARA, "theo");
    await follow(THEO, "tess");
    await follow(TESS, "theo");
    const [mara, theo] = [await followsOf(MARA), await followsOf(THEO)];

    // Tess stops following Theo. Mara also follows Theo, and Theo follows Tess: neither row is hers to reach.
    expect(await unfollow(TESS, "theo")).toBe("theo");
    expect(await unfollow(TESS, "tess")).toBeNull();

    expect(await followsOf(MARA)).toBe(mara);
    expect(await followsOf(THEO)).toBe(theo);
  });

  it("still works when a block now stands between the two", async () => {
    await follow(TESS, "mara_k");
    await block(MARA, TESS);
    expect(await unfollow(TESS, "mara_k")).toBe("mara_k");
    expect(await followCount(TESS)).toBe(0);
  });
});

describe("deleting an account", () => {
  it("takes the follows it made and the follows of it, and nobody else's", async () => {
    await follow(TESS, "mara_k");
    await follow(MARA, "tess");
    await follow(MARA, "theo");

    await sql("delete from auth.users where id = $1", [TESS]);
    expect(await sql("select follower_id, followee_id from follows")).toEqual([{ follower_id: MARA, followee_id: THEO }]);
    await addAccount(database, TESS);
  });
});
