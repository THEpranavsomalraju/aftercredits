import { readdir, readFile } from "node:fs/promises";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/v1/me/following/route";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { FOLLOWS_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { followedAnswerSchema, followingAnswerSchema } from "@/lib/people/wire";
import { DELETE, PUT } from "./route";

// The three follow routes, against a real Postgres with our real migrations in it. Only the sign-in is made up.
// Tess, Mara and Theo: whatever Tess sends, the others' follows must come out exactly as they were, and nobody
// may learn who follows them or who another person follows.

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
const THEO = "33333333-3333-4333-8333-333333333333";
/** Signed in, and never chose a username. */
const NAMELESS = "44444444-4444-4444-8444-444444444444";
const EVERYONE = [TESS, MARA, THEO, NAMELESS];
const FOLLOWING = "http://localhost/api/v1/me/following";
const PEOPLE = "http://localhost/api/v1/people";
const CHECK = { error: "Check what you sent." };
const NOT_FOUND = { error: "That person wasn’t found." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };

/**
 * What a write sends. The header says whose page this browser is showing. Our pages send the id the server gave
 * them, so here it is the person who is signed in, unless a test says otherwise. `null` leaves the header out.
 */
function write(method: string, body?: unknown, showing: string | null = test.signedInAs): RequestInit {
  return {
    method,
    headers: showing === null ? {} : { [SIGNED_IN_AS_HEADER]: showing },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

const at = (username: string) => ({ params: Promise.resolve({ username }) });
// The route takes nothing from the request at all, not even its address. Next.js still hands it one, so the tests do too.
const list = (address = FOLLOWING) => (GET as (request: Request) => Promise<Response>)(new Request(address));
const follow = (username: string, showing?: string | null, body?: unknown) =>
  PUT(new Request(`${PEOPLE}/${encodeURIComponent(username)}/follow`, write("PUT", body, showing)), at(username));
const unfollow = (username: string, showing?: string | null) =>
  DELETE(new Request(`${PEOPLE}/${encodeURIComponent(username)}/follow`, write("DELETE", undefined, showing)), at(username));

/** One of each route, as three requests. */
const everyRoute = () => [list(), follow("mara_k"), unfollow("theo")];
/** One of each route that writes. */
const everyWrite = (showing?: string | null) => [follow("mara_k", showing), unfollow("theo", showing)];

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string, request: () => T): T {
  test.signedInAs = person;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

/** Every follow in the table, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyFollow(): Promise<string[]> {
  const rows = await sql<{ row: string }>("select to_jsonb(follows)::text as row from follows order by follower_id, followee_id");
  return rows.map(({ row }) => row);
}

/** The usernames a person follows, as the route gives them. */
async function followedBy(person: string): Promise<string[]> {
  const answer = followingAnswerSchema.parse(await (await as(person, () => list())).json());
  return answer.keptIn === "account" ? answer.following.map((followed) => followed.username) : [];
}

/** What a response says, in full: its status, its body as text, and its headers. */
async function whole(response: Response): Promise<{ status: number; text: string; headers: [string, string][] }> {
  return { status: response.status, text: await response.text(), headers: [...response.headers.entries()].sort() };
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting the accounts made to fill a list, and every profile, takes the follows and blocks with them.
  await sql("delete from auth.users where id not in ($1, $2, $3, $4)", EVERYONE);
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess'), ($2, 'mara_k', 'Mara K'), ($3, 'theo', 'Theo')", [TESS, MARA, THEO]);
  await sql("insert into profiles (id) values ($1)", [NAMELESS]);
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("every route", () => {
  it("refuses a person who is not signed in, and writes nothing", async () => {
    await follow("theo");
    const before = await everyFollow();

    test.signedInAs = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyFollow()).toEqual(before);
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

  it("says a follow is kept nowhere where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    const [read, ...writes] = await Promise.all(everyRoute());
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Follows can’t be saved on this copy yet." });
    }
  });
});

describe("the guard against a changed account", () => {
  it("refuses every write that says it is showing another person's page, and writes nothing", async () => {
    await follow("theo");
    await as(MARA, () => follow("theo"));
    const before = await everyFollow();

    // Tess is signed in, and the page was made for Mara.
    for (const response of await Promise.all(as(TESS, () => everyWrite(MARA)))) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    expect(await everyFollow()).toEqual(before);
  });

  it("refuses every write that does not say whose page it is showing, and writes nothing", async () => {
    await follow("theo");
    const before = await everyFollow();
    for (const response of await Promise.all(everyWrite(null))) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await everyFollow()).toEqual(before);
  });

  it("is never who follows: with the right header the follow is still made by the person signed in", async () => {
    expect((await follow("mara_k", TESS)).status).toBe(201);
    expect(await sql("select follower_id, followee_id from follows")).toEqual([{ follower_id: TESS, followee_id: MARA }]);
  });
});

describe("GET /me/following", () => {
  it("says who is asking and gives the people they follow, newest follow first", async () => {
    await follow("theo");
    await follow("mara_k");
    await sql("update follows set created_at = '2026-01-01T00:00:00Z' where followee_id = $1", [THEO]);

    const response = await list();
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(followingAnswerSchema.parse(answer)).toEqual(answer);
    expect(answer).toMatchObject({
      keptIn: "account",
      person: TESS,
      following: [
        { username: "mara_k", displayName: "Mara K" },
        { username: "theo", displayName: "Theo", since: "2026-01-01T00:00:00.000Z" },
      ],
    });
  });

  it("gives a person who follows nobody an empty list, and makes no row for them", async () => {
    await sql("delete from profiles where id = $1", [NAMELESS]);
    expect(await (await as(NAMELESS, () => list())).json()).toEqual({ keptIn: "account", person: NAMELESS, following: [] });
    expect(await sql("select 1 from profiles where id = $1", [NAMELESS])).toHaveLength(0);
  });
});

describe("nobody can read who follows a person, or who another person follows", () => {
  it("never gives one person who another follows, whatever the address says", async () => {
    await as(MARA, () => follow("theo"));
    await as(TESS, () => follow("mara_k"));

    // Every way of naming Mara in the address. None of them is read: the list is always the asker's own.
    for (const address of [`${FOLLOWING}?user=${MARA}`, `${FOLLOWING}?username=mara_k`, `${FOLLOWING}?person=${MARA}`, `${FOLLOWING}?of=mara_k`]) {
      const text = await (await as(TESS, () => list(address))).text();
      const answer = followingAnswerSchema.parse(JSON.parse(text));
      expect(answer).toMatchObject({ keptIn: "account", person: TESS });
      expect(answer.keptIn === "account" && answer.following.map((followed) => followed.username)).toEqual(["mara_k"]);
      // Mara follows Theo. Nothing of that is in what Tess gets.
      expect(text).not.toContain("theo");
    }
  });

  it("never tells a person that they are followed: every answer they can get is the same with and without the follow", async () => {
    // Everything Mara can ask about herself and about Tess, before Tess follows her.
    const everythingMaraCanAsk = async () => {
      test.signedInAs = MARA;
      const answers = [await whole(await list()), await whole(await follow("mara_k")), await whole(await unfollow("tess")), await whole(await list())];
      return answers;
    };
    const before = await everythingMaraCanAsk();
    expect((await as(TESS, () => follow("mara_k"))).status).toBe(201);
    const after = await everythingMaraCanAsk();

    expect(after).toEqual(before);
    // And Tess's follow is still there: nothing Mara sent reached it.
    expect(await followedBy(TESS)).toEqual(["mara_k"]);
  });

  it("gives no account id of anyone but the asker, and no count of followers, in any answer", async () => {
    await as(MARA, () => follow("theo"));
    await as(THEO, () => follow("tess"));
    test.signedInAs = TESS;
    const answers = [await list(), await follow("mara_k"), await follow("mara_k"), await list(), await unfollow("mara_k"), await unfollow("mara_k"), await follow("nobody_here")];

    for (const response of answers) {
      const text = await response.text();
      expect(text).not.toContain(MARA);
      expect(text).not.toContain(THEO);
      // And every key in every answer is one of these: nothing names followers, and nothing is counted.
      const keys = new Set<string>();
      JSON.parse(text, (key, value: unknown) => (Number.isNaN(Number(key)) && keys.add(key), value));
      for (const key of keys) expect(["keptIn", "person", "following", "followed", "unfollowed", "username", "displayName", "since", "error"]).toContain(key);
    }
  });

  it("has no route that reads who follows a person, and none that reads another person's follows", async () => {
    // Every route file of the API. Only these two may reach the library for follows.
    const files = (await readdir("app/api", { recursive: true })).filter((file) => /(^|\/)route\.ts$/.test(file));
    expect(files.length).toBeGreaterThan(5);
    const reaching: string[] = [];
    for (const file of files) {
      const source = await readFile(`app/api/${file}`, "utf8");
      if (/lib\/people\/follows|\bfollows\b.*from "@\/lib\/db\/schema"/.test(source)) reaching.push(file);
    }
    expect(reaching.sort()).toEqual(["v1/me/following/route.ts", "v1/people/[username]/follow/route.ts"]);

    // Each of them gives the library the id of whoever is signed in as the person who follows, and nothing else.
    for (const file of reaching) {
      const source = await readFile(`app/api/${file}`, "utf8");
      const calls = [...source.matchAll(/\b(listFollowing|follow|unfollow)\(([^,)]+)[,)]/g)];
      expect(calls.length).toBeGreaterThan(0);
      for (const [, , person] of calls) expect(person.trim()).toBe("user.id");
    }

    // And the library itself has nothing that answers "who follows this person": no query starts from the person followed.
    const library = await readFile("lib/people/follows.ts", "utf8");
    expect(library.match(/export (async )?function \w+/g)).toEqual(["export async function listFollowing", "export async function follow", "export async function unfollow"]);
    expect(library).not.toMatch(/eq\(follows\.followeeId, userId\)/);
  });

  it("answers a block, in either direction, byte for byte as it answers a username nobody has", async () => {
    await block(MARA, TESS);
    await block(TESS, THEO);

    const nobody = await whole(await follow("nobody_here"));
    expect(nobody.status).toBe(404);
    expect(JSON.parse(nobody.text)).toEqual(NOT_FOUND);
    // Mara blocked Tess, and Tess blocked Theo.
    expect(await whole(await follow("mara_k"))).toEqual(nobody);
    expect(await whole(await follow("theo"))).toEqual(nobody);
    expect(await everyFollow()).toEqual([]);
  });

  it("answers a person with no username, and text that could never be a username, the same way as nobody", async () => {
    const nobody = await whole(await follow("nobody_here"));
    for (const username of [NAMELESS, "", " ", "a", "Mara K", "mara-k", "a".repeat(21), "admin", "mara_k/follow", "mara_k' or '1'='1", "%", "márá"]) {
      expect([username, await whole(await follow(username))]).toEqual([username, nobody]);
      expect([username, await whole(await unfollow(username))]).toEqual([username, nobody]);
    }
    expect(await everyFollow()).toEqual([]);
  });
});

describe("PUT /people/:username/follow", () => {
  it("follows a person as the person who is signed in, and answers 201 with the follow", async () => {
    const response = await follow("mara_k");
    expect(response.status).toBe(201);
    const answer = followedAnswerSchema.parse(await response.json());
    expect(answer.followed).toMatchObject({ username: "mara_k", displayName: "Mara K" });
    expect(Math.abs(Date.parse(answer.followed.since) - Date.now())).toBeLessThan(60_000);
    expect(await sql("select follower_id, followee_id from follows")).toEqual([{ follower_id: TESS, followee_id: MARA }]);
  });

  it("follows as the person who is signed in, whatever a body says", async () => {
    // The route reads no body at all, so one that names another follower changes nothing.
    expect((await follow("theo", undefined, { followerId: MARA, userId: MARA, follower_id: MARA })).status).toBe(201);
    expect(await sql("select follower_id, followee_id from follows")).toEqual([{ follower_id: TESS, followee_id: THEO }]);
  });

  it("answers with the row as the database saved it, not with what was sent", async () => {
    await database.$client.exec(`
      create function followed_long_ago() returns trigger language plpgsql as $$
      begin new.created_at := '2020-02-02T02:02:02Z'; return new; end $$;
      create trigger followed_long_ago before insert on follows for each row execute function followed_long_ago();`);
    try {
      expect(await (await follow("mara_k")).json()).toMatchObject({ followed: { since: "2020-02-02T02:02:02.000Z" } });
    } finally {
      await database.$client.exec("drop trigger followed_long_ago on follows; drop function followed_long_ago();");
    }
  });

  it("follows once, and answers a second send with 200 and the row that was there", async () => {
    const first = await follow("mara_k");
    const before = await everyFollow();
    const second = await follow("Mara_K");

    expect([first.status, second.status]).toEqual([201, 200]);
    expect(await second.json()).toEqual(await first.json());
    expect(await everyFollow()).toEqual(before);
  });

  it("follows once when two identical requests arrive at the same moment", async () => {
    const responses = await Promise.all([follow("mara_k"), follow("mara_k")]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(await everyFollow()).toHaveLength(1);
  });

  it("refuses a person's own username with a 400", async () => {
    const response = await follow("tess");
    expect([response.status, await response.json()]).toEqual([400, { error: "You can’t follow yourself." }]);
    expect(await everyFollow()).toEqual([]);
  });

  it("refuses the follow over the limit with a 409, also when two arrive together", async () => {
    await sql("insert into auth.users (id) select gen_random_uuid() from generate_series(1, $1::int)", [FOLLOWS_MAX - 1]);
    await sql("insert into profiles (id, username) select id, 'filler_' || row_number() over () from auth.users where id not in ($1, $2, $3, $4)", EVERYONE);
    await sql("insert into follows (follower_id, followee_id) select $1, id from profiles where username like 'filler%'", [TESS]);

    const responses = await Promise.all([follow("mara_k"), follow("theo")]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const refused = responses.find((response) => response.status === 409)!;
    expect(await refused.json()).toEqual({ error: "You follow as many people as an account can. Unfollow someone first." });
    expect((await sql("select 1 from follows where follower_id = $1", [TESS])).length).toBe(FOLLOWS_MAX);

    // Someone already followed is not a new follow, and one person's full list is nothing to another person.
    expect((await follow("filler_1")).status).toBe(200);
    expect((await as(MARA, () => follow("theo"))).status).toBe(201);
  });

  it("lets a person with no username follow", async () => {
    expect((await as(NAMELESS, () => follow("mara_k"))).status).toBe(201);
    expect(await followedBy(NAMELESS)).toEqual(["mara_k"]);
  });
});

describe("DELETE /people/:username/follow", () => {
  it("stops following, and answers 404 once it is done", async () => {
    await follow("mara_k");
    await follow("theo");

    const response = await unfollow("Mara_K");
    expect([response.status, await response.json()]).toEqual([200, { unfollowed: "mara_k" }]);
    expect(await followedBy(TESS)).toEqual(["theo"]);

    const again = await unfollow("mara_k");
    expect([again.status, await again.json()]).toEqual([404, NOT_FOUND]);
  });

  it("cannot undo another person's follow, and leaves every other follow byte for byte", async () => {
    await as(MARA, () => follow("theo"));
    await as(THEO, () => follow("tess"));
    const before = await everyFollow();

    // Mara follows Theo and Theo follows Tess. Neither row is Tess's to reach, by any username.
    for (const username of ["theo", "mara_k", "tess"]) {
      const response = await as(TESS, () => unfollow(username));
      expect([username, response.status, await response.json()]).toEqual([username, 404, NOT_FOUND]);
    }
    expect(await everyFollow()).toEqual(before);
  });

  it("still works when a block now stands between the two", async () => {
    await follow("mara_k");
    await block(MARA, TESS);
    expect((await unfollow("mara_k")).status).toBe(200);
    expect(await everyFollow()).toEqual([]);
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

  it("stops following and unfollowing at the limit, writes nothing, and leaves another person alone", async () => {
    await follow("theo");
    const before = await everyFollow();
    await fillLimit(database, "follows-write", TESS);

    for (const send of [() => follow("mara_k"), () => unfollow("theo")]) {
      await expectTooMany(await as(TESS, send), RATE_LIMITS["follows-write"].seconds);
    }
    expect(await everyFollow()).toEqual(before);

    expect((await as(MARA, () => follow("theo"))).status).toBe(201);
    // Reading has a limit of its own.
    expect((await as(TESS, () => list())).status).toBe(200);
  });

  it("answers the same 429 for a person who can be followed, a person a block stands between, and a username nobody has", async () => {
    await block(MARA, TESS);
    await fillLimit(database, "follows-write", TESS);
    const answers = [];
    for (const username of ["theo", "mara_k", "nobody_here", "not a username"]) {
      const { status, text } = await whole(await follow(username));
      answers.push({ status, text });
    }
    expect(answers[0].status).toBe(429);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it("asks before anything else is read: a request over the limit is a 429 even with the wrong header", async () => {
    await fillLimit(database, "follows-write", TESS);
    await expectTooMany(await follow("theo", MARA), RATE_LIMITS["follows-write"].seconds);
    await expectTooMany(await unfollow("theo", null), RATE_LIMITS["follows-write"].seconds);
  });

  it("lets the last follow under the limit through, and stops the next", async () => {
    await fillLimit(database, "follows-write", TESS, 1);
    expect((await follow("theo")).status).toBe(201);
    await expectTooMany(await follow("mara_k"), RATE_LIMITS["follows-write"].seconds);
    expect(await followedBy(TESS)).toEqual(["theo"]);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await list(), RATE_LIMITS["me-read"].seconds);
    expect((await as(MARA, () => list())).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    for (const name of ["follows-write", "me-read"] as const) await fillLimit(database, name, TESS);
    test.configured = false;
    const [read, ...writes] = await Promise.all(everyRoute());
    expect(await read.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) expect(response.status).toBe(503);
  });
});
