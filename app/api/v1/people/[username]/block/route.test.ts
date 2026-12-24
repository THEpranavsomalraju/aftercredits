import { readdir, readFile } from "node:fs/promises";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as filmReviews } from "@/app/api/v1/films/[filmId]/reviews/route";
import { GET as oneList } from "@/app/api/v1/lists/[id]/route";
import { GET } from "@/app/api/v1/me/blocks/route";
import { GET as myFollowing } from "@/app/api/v1/me/following/route";
import { GET as theirFavourites } from "@/app/api/v1/people/[username]/favourites/route";
import { DELETE as unfollowRoute, PUT as followRoute } from "@/app/api/v1/people/[username]/follow/route";
import { GET as theirLists } from "@/app/api/v1/people/[username]/lists/route";
import { GET as theirLogs } from "@/app/api/v1/people/[username]/logs/route";
import { GET as theirReviews } from "@/app/api/v1/people/[username]/reviews/route";
import { GET as shared } from "@/app/api/v1/people/[username]/shared/route";
import { GET as lately } from "@/app/api/v1/people/lately/route";
import { GET as search } from "@/app/api/v1/people/search/route";
import { POST as report } from "@/app/api/v1/reports/route";
import { GET as oneReview } from "@/app/api/v1/reviews/[id]/route";
import { SIGNED_IN_AS_HEADER } from "@/lib/api/signed-in-as";
import { BLOCKS_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { blockedAnswerSchema, blocksAnswerSchema, followingAnswerSchema } from "@/lib/people/wire";
import { DELETE, PUT } from "./route";

// The three block routes, against a real Postgres with our real migrations in it. Only the sign-in is made up.
// Tess, Mara and Theo: whatever Tess sends, the others' blocks and follows with each other must come out exactly
// as they were, and nobody may learn that they were blocked, from these routes or from any route that reads a person.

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
const SITE = "http://localhost/api/v1";
const BLOCKS = `${SITE}/me/blocks`;
const CHECK = { error: "Check what you sent." };
const NOT_FOUND = { error: "That person wasn’t found." };
const SOMEONE_ELSE = { error: "You’re signed in as someone else in this browser now. Reload the page." };
/** One review each, of the same film. */
const TESS_REVIEW = "00000000-0000-4000-8000-000000000001";
const MARA_REVIEW = "00000000-0000-4000-8000-000000000002";
const TESS_LIST = "00000000-0000-4000-8000-000000000011";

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
const person = (username: string, part: string) => `${SITE}/people/${encodeURIComponent(username)}/${part}`;
// The route takes nothing from the request at all, not even its address. Next.js still hands it one, so the tests do too.
const list = (address = BLOCKS) => (GET as (request: Request) => Promise<Response>)(new Request(address));
const block = (username: string, showing?: string | null, body?: unknown) => PUT(new Request(person(username, "block"), write("PUT", body, showing)), at(username));
const unblock = (username: string, showing?: string | null) => DELETE(new Request(person(username, "block"), write("DELETE", undefined, showing)), at(username));
const follow = (username: string) => followRoute(new Request(person(username, "follow"), write("PUT")), at(username));
const unfollow = (username: string) => unfollowRoute(new Request(person(username, "follow"), write("DELETE")), at(username));

/** One of each route, as three requests. */
const everyRoute = () => [list(), block("mara_k"), unblock("theo")];
/** One of each route that writes. */
const everyWrite = (showing?: string | null) => [block("mara_k", showing), unblock("theo", showing)];

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(who: string, request: () => T): T {
  test.signedInAs = who;
  return request();
}

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Every row of a table, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRow(table: "blocks" | "follows"): Promise<string[]> {
  const rows = await sql<{ row: string }>(`select to_jsonb(t)::text as row from ${table} t order by 1`);
  return rows.map(({ row }) => row);
}
const everyBlock = () => everyRow("blocks");

/** The usernames a person has blocked, as the route gives them. */
async function blockedBy(who: string): Promise<string[]> {
  const answer = blocksAnswerSchema.parse(await (await as(who, () => list())).json());
  return answer.keptIn === "account" ? answer.blocked.map((blocked) => blocked.username) : [];
}

/** The usernames a person follows, as the route gives them. */
async function followedBy(who: string): Promise<string[]> {
  const answer = followingAnswerSchema.parse(await (await as(who, () => myFollowing())).json());
  return answer.keptIn === "account" ? answer.following.map((followed) => followed.username) : [];
}

/** What a response says, in full: its status, its body as text, and its headers. */
async function whole(response: Response | Promise<Response>): Promise<{ status: number; text: string; headers: [string, string][] }> {
  const answered = await response;
  return { status: answered.status, text: await answered.text(), headers: [...answered.headers.entries()].sort() };
}

/**
 * Every way one signed-in person can ask about another by username, across the site: the routes that read a
 * person, and the writes that name one. Each is asked from a fresh count, so only who is named can change an answer.
 */
async function everythingAbout(username: string): Promise<Record<string, { status: number; text: string; headers: [string, string][] }>> {
  const get = (part: string) => new Request(person(username, part));
  const ask = async (send: () => Response | Promise<Response>) => {
    await sql("delete from rate_limits");
    return whole(send());
  };
  return {
    favourites: await ask(() => theirFavourites(get("favourites"), at(username))),
    lists: await ask(() => theirLists(get("lists"), at(username))),
    logs: await ask(() => theirLogs(get("logs"), at(username))),
    reviews: await ask(() => theirReviews(get("reviews"), at(username))),
    shared: await ask(() => shared(get("shared"), at(username))),
    follow: await ask(() => follow(username)),
    unfollow: await ask(() => unfollow(username)),
    search: await ask(() => search(new Request(`${SITE}/people/search?q=${encodeURIComponent(`@${username}`)}`))),
    // Last, because it changes what the others answer.
    block: await ask(() => block(username)),
  };
}

beforeAll(async () => {
  database = await testDatabase();
  for (const who of EVERYONE) await addAccount(database, who);
  await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  // Deleting the accounts made to fill a list, and every profile, takes the follows, blocks, logs and lists with them.
  await sql("delete from auth.users where id not in ($1, $2, $3, $4)", EVERYONE);
  await sql("delete from reports");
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

/** Tess and Mara each with a public review of the same film, and Tess with a list and a favourite others may read. */
async function fillTessAndMara(): Promise<void> {
  await sql(
    `insert into logs (id, user_id, film_id, watched_on, rating, review)
     select v.id::uuid, v.person::uuid, films.id, current_date, 4, v.words from films,
       (values ($1, $2, 'Tess wrote this.'), ($3, $4, 'Mara wrote this.')) as v (id, person, words)
     where films.tmdb_id = 1398`,
    [TESS_REVIEW, TESS, MARA_REVIEW, MARA],
  );
  await sql("insert into lists (id, user_id, name, only_me) values ($1, $2, 'Zones', false)", [TESS_LIST, TESS]);
  await sql("insert into list_films (list_id, film_id, position) select $1, id, 0 from films where tmdb_id = 1398", [TESS_LIST]);
  await sql("insert into favourites (user_id, film_id, position) select $1, id, 0 from films where tmdb_id = 1398", [TESS]);
}

describe("every route", () => {
  it("refuses a person who is not signed in, and writes nothing", async () => {
    await block("theo");
    const before = await everyBlock();

    test.signedInAs = null;
    for (const response of await Promise.all(everyRoute())) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await everyBlock()).toEqual(before);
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

  it("says there is nobody to block where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    const [read, ...writes] = await Promise.all(everyRoute());
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ keptIn: "browser" });
    for (const response of writes) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Blocks can’t be saved on this copy yet." });
    }
  });

  it("lets nothing between the server and the person keep an answer", async () => {
    const answers = [await list(), await block("mara_k"), await block("nobody_here"), await unblock("mara_k"), await list()];
    for (const response of answers) expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("the guard against a changed account", () => {
  it("refuses every write that says it is showing another person's page, and writes nothing", async () => {
    await block("theo");
    await as(MARA, () => block("theo"));
    const before = await everyBlock();

    // Tess is signed in, and the page was made for Mara.
    for (const response of await Promise.all(as(TESS, () => everyWrite(MARA)))) {
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual(SOMEONE_ELSE);
    }
    expect(await everyBlock()).toEqual(before);
  });

  it("refuses every write that does not say whose page it is showing, and writes nothing", async () => {
    await block("theo");
    const before = await everyBlock();
    for (const response of await Promise.all(everyWrite(null))) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await everyBlock()).toEqual(before);
  });

  it("is never who blocks: with the right header the block is still made by the person signed in", async () => {
    expect((await block("mara_k", TESS)).status).toBe(201);
    expect(await sql("select blocker_id, blocked_id from blocks")).toEqual([{ blocker_id: TESS, blocked_id: MARA }]);
  });
});

describe("GET /me/blocks", () => {
  it("says who is asking and gives the people they blocked, newest block first", async () => {
    await block("theo");
    await block("mara_k");
    await sql("update blocks set created_at = '2026-01-01T00:00:00Z' where blocked_id = $1", [THEO]);

    const response = await list();
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(blocksAnswerSchema.parse(answer)).toEqual(answer);
    expect(answer).toMatchObject({
      keptIn: "account",
      person: TESS,
      blocked: [
        { username: "mara_k", displayName: "Mara K" },
        { username: "theo", displayName: "Theo", since: "2026-01-01T00:00:00.000Z" },
      ],
    });
  });

  it("gives a person who blocked nobody an empty list, and makes no row for them", async () => {
    await sql("delete from profiles where id = $1", [NAMELESS]);
    expect(await (await as(NAMELESS, () => list())).json()).toEqual({ keptIn: "account", person: NAMELESS, blocked: [] });
    expect(await sql("select 1 from profiles where id = $1", [NAMELESS])).toHaveLength(0);
  });

  it("never gives one person who another blocked, whatever the address says", async () => {
    await as(MARA, () => block("theo"));
    await as(TESS, () => block("mara_k"));

    // Every way of naming Mara in the address. None of them is read: the list is always the asker's own.
    for (const address of [`${BLOCKS}?user=${MARA}`, `${BLOCKS}?username=mara_k`, `${BLOCKS}?person=${MARA}`, `${BLOCKS}?of=mara_k`]) {
      const text = await (await as(TESS, () => list(address))).text();
      const answer = blocksAnswerSchema.parse(JSON.parse(text));
      expect(answer).toMatchObject({ keptIn: "account", person: TESS });
      expect(answer.keptIn === "account" && answer.blocked.map((blocked) => blocked.username)).toEqual(["mara_k"]);
      // Mara blocked Theo. Nothing of that is in what Tess gets.
      expect(text).not.toContain("theo");
    }
  });

  it("stops at its limit, which is the limit for reading your own things", async () => {
    await fillLimit(database, "me-read", TESS);
    expect((await list()).status).toBe(429);
    expect((await as(MARA, () => list())).status).toBe(200);
  });
});

describe("PUT /people/:username/block", () => {
  it("blocks a person as the person who is signed in, and answers 201 with the block", async () => {
    const response = await block("mara_k");
    expect(response.status).toBe(201);
    const answer = blockedAnswerSchema.parse(await response.json());
    expect(answer.blocked).toMatchObject({ username: "mara_k", displayName: "Mara K" });
    expect(Math.abs(Date.parse(answer.blocked.since) - Date.now())).toBeLessThan(60_000);
    expect(await sql("select blocker_id, blocked_id from blocks")).toEqual([{ blocker_id: TESS, blocked_id: MARA }]);
  });

  it("blocks as the person who is signed in, whatever a body says", async () => {
    // The route reads no body at all, so one that names another blocker changes nothing.
    expect((await block("theo", undefined, { blockerId: MARA, userId: MARA, blocker_id: MARA, blocked_id: TESS })).status).toBe(201);
    expect(await sql("select blocker_id, blocked_id from blocks")).toEqual([{ blocker_id: TESS, blocked_id: THEO }]);
  });

  it("answers with the row as the database saved it, not with what was sent", async () => {
    await database.$client.exec(`
      create function blocked_long_ago() returns trigger language plpgsql as $$
      begin new.created_at := '2020-02-02T02:02:02Z'; return new; end $$;
      create trigger blocked_long_ago before insert on blocks for each row execute function blocked_long_ago();`);
    try {
      expect(await (await block("MARA_K")).json()).toEqual({ blocked: { username: "mara_k", displayName: "Mara K", since: "2020-02-02T02:02:02.000Z" } });
    } finally {
      await database.$client.exec("drop trigger blocked_long_ago on blocks; drop function blocked_long_ago();");
    }
  });

  it("blocks once, and answers a second send with 200 and the row that was there", async () => {
    const first = await block("mara_k");
    const before = await everyBlock();
    const second = await block("Mara_K");

    expect([first.status, second.status]).toEqual([201, 200]);
    expect(await second.json()).toEqual(await first.json());
    expect(await everyBlock()).toEqual(before);
  });

  it("blocks once when two identical requests arrive at the same moment", async () => {
    const responses = await Promise.all([block("mara_k"), block("mara_k")]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    expect(await everyBlock()).toHaveLength(1);
  });

  it("refuses a person's own username with a 400, on both writes", async () => {
    for (const response of [await block("tess"), await unblock("tess")]) {
      expect([response.status, await response.json()]).toEqual([400, { error: "You can’t block yourself." }]);
    }
    expect(await everyBlock()).toEqual([]);
  });

  it("ends the follows between the two, in both directions, and no other follow", async () => {
    await follow("mara_k");
    await follow("theo");
    await as(MARA, () => follow("tess"));
    await as(MARA, () => follow("theo"));
    await as(THEO, () => follow("mara_k"));

    expect((await as(TESS, () => block("mara_k"))).status).toBe(201);

    expect(await followedBy(TESS)).toEqual(["theo"]);
    expect(await followedBy(MARA)).toEqual(["theo"]);
    expect(await followedBy(THEO)).toEqual(["mara_k"]);
    expect(await sql("select follower_id, followee_id from follows order by 1, 2")).toEqual([
      { follower_id: TESS, followee_id: THEO },
      { follower_id: MARA, followee_id: THEO },
      { follower_id: THEO, followee_id: MARA },
    ]);
  });

  it("keeps the block and ends nothing when the follows cannot be ended: it is one transaction", async () => {
    await follow("mara_k");
    await database.$client.exec(`
      create function follows_stay() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$;
      create trigger follows_stay before delete on follows for each row execute function follows_stay();`);
    vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await block("mara_k")).status).toBe(503);
    } finally {
      await database.$client.exec("drop trigger follows_stay on follows; drop function follows_stay();");
    }
    expect(await everyBlock()).toEqual([]);
    expect(await followedBy(TESS)).toEqual(["mara_k"]);
  });

  it("lets neither follow the other while the block stands, and either again once it is taken back", async () => {
    await block("mara_k");
    const nobody = await whole(follow("nobody_here"));
    expect(await whole(follow("mara_k"))).toEqual(nobody);
    expect(await whole(as(MARA, () => follow("tess")))).toEqual(nobody);
    expect(await everyRow("follows")).toEqual([]);

    expect((await as(TESS, () => unblock("mara_k"))).status).toBe(200);
    expect((await as(MARA, () => follow("tess"))).status).toBe(201);
    expect((await as(TESS, () => follow("mara_k"))).status).toBe(201);
  });

  it("leaves no follow behind when a follow and a block between the same two arrive at the same moment", async () => {
    for (let round = 0; round < 5; round++) {
      await sql("delete from blocks");
      await sql("delete from follows");
      const [blocked] = await Promise.all([as(TESS, () => block("mara_k")), as(MARA, () => follow("tess")), as(TESS, () => follow("mara_k"))]);
      expect(blocked.status).toBe(201);
      expect(await everyRow("follows")).toEqual([]);
    }
  });

  it("refuses the block over the limit with a 409, also when two arrive together", async () => {
    await sql("insert into auth.users (id) select gen_random_uuid() from generate_series(1, $1::int)", [BLOCKS_MAX - 1]);
    await sql("insert into profiles (id, username) select id, 'filler_' || row_number() over () from auth.users where id not in ($1, $2, $3, $4)", EVERYONE);
    await sql("insert into blocks (blocker_id, blocked_id) select $1, id from profiles where username like 'filler%'", [TESS]);

    const responses = await Promise.all([block("mara_k"), block("theo")]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    const refused = responses.find((response) => response.status === 409)!;
    expect(await refused.json()).toEqual({ error: "You’ve blocked as many people as an account can. Unblock someone first." });
    expect((await sql("select 1 from blocks where blocker_id = $1", [TESS])).length).toBe(BLOCKS_MAX);

    // Someone already blocked is not a new block, and one person's full list is nothing to another person.
    expect((await block("filler_1")).status).toBe(200);
    expect((await as(MARA, () => block("theo"))).status).toBe(201);
  });

  it("lets a person with no username block, and nobody block them", async () => {
    expect((await as(NAMELESS, () => block("mara_k"))).status).toBe(201);
    expect(await blockedBy(NAMELESS)).toEqual(["mara_k"]);
    const response = await as(TESS, () => block(NAMELESS));
    expect([response.status, await response.json()]).toEqual([404, NOT_FOUND]);
  });

  it("keeps a person blocked when they change their username, and lists and unblocks them under the new one", async () => {
    await fillTessAndMara();
    await block("mara_k");
    await sql("update profiles set username = 'marguerite' where id = $1", [MARA]);

    expect(await blockedBy(TESS)).toEqual(["marguerite"]);
    // Still nobody to each other, under either name.
    const nobody = await whole(follow("nobody_here"));
    expect(await whole(follow("marguerite"))).toEqual(nobody);
    expect(await whole(follow("mara_k"))).toEqual(nobody);
    expect((await as(TESS, () => oneReview(new Request(`${SITE}/reviews/${MARA_REVIEW}`), { params: Promise.resolve({ id: MARA_REVIEW }) }))).status).toBe(404);
    expect((await as(MARA, () => oneReview(new Request(`${SITE}/reviews/${TESS_REVIEW}`), { params: Promise.resolve({ id: TESS_REVIEW }) }))).status).toBe(404);

    const response = await as(TESS, () => unblock("marguerite"));
    expect([response.status, await response.json()]).toEqual([200, { unblocked: "marguerite" }]);
    expect(await everyBlock()).toEqual([]);
  });
});

describe("DELETE /people/:username/block", () => {
  it("unblocks, and answers the same once it is done", async () => {
    await block("mara_k");
    await block("theo");

    const response = await unblock("Mara_K");
    expect([response.status, await response.json()]).toEqual([200, { unblocked: "mara_k" }]);
    expect(await blockedBy(TESS)).toEqual(["theo"]);

    expect(await whole(unblock("mara_k"))).toEqual(await whole(unblock("mara_k")));
    const again = await unblock("mara_k");
    expect([again.status, await again.json()]).toEqual([200, { unblocked: "mara_k" }]);
    expect(await blockedBy(TESS)).toEqual(["theo"]);
  });

  it("does not bring back the follows the block ended", async () => {
    await follow("mara_k");
    await as(MARA, () => follow("tess"));
    await as(TESS, () => block("mara_k"));
    await unblock("mara_k");
    expect(await everyRow("follows")).toEqual([]);
  });

  it("cannot undo another person's block, and leaves every other block byte for byte", async () => {
    await as(MARA, () => block("theo"));
    await as(THEO, () => block("tess"));
    const before = await everyBlock();

    // Mara blocked Theo and Theo blocked Tess. Neither row is Tess's to reach, by any username.
    expect((await as(TESS, () => unblock("theo"))).status).toBe(404);
    expect((await as(TESS, () => unblock("mara_k"))).status).toBe(200);
    expect((await as(TESS, () => unblock("nobody_here"))).status).toBe(404);
    expect(await everyBlock()).toEqual(before);
  });

  it("takes back the asker's own block and leaves the other person's, when each blocked the other", async () => {
    // No route makes this pair, so it is put in the table: one row each way.
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2), ($2, $1)", [TESS, MARA]);
    expect((await unblock("mara_k")).status).toBe(200);
    expect(await sql("select blocker_id, blocked_id from blocks")).toEqual([{ blocker_id: MARA, blocked_id: TESS }]);
  });
});

describe("a person who was blocked is never told", () => {
  it("answers them, at every route that names a person, byte for byte as it answers a username nobody has", async () => {
    await fillTessAndMara();
    await as(MARA, () => follow("tess"));

    // Before the block Mara can read Tess, so the comparison below is not of two things that were always alike.
    test.signedInAs = MARA;
    const visible = await everythingAbout("tess");
    expect(Object.fromEntries(Object.entries(visible).map(([route, answer]) => [route, answer.status]))).toEqual({
      favourites: 200, lists: 200, logs: 200, reviews: 200, shared: 200, follow: 200, unfollow: 200, search: 200, block: 201,
    });
    expect(visible.search.text).toContain("tess");
    // That asked every write too. Mara's own block is taken back, so the only block is the one Tess makes now.
    await as(MARA, () => unblock("tess"));
    expect((await as(TESS, () => block("mara_k"))).status).toBe(201);

    test.signedInAs = MARA;
    const blocked = await everythingAbout("tess");
    const nobody = await everythingAbout("nobody_here");
    expect(blocked).toEqual(nobody);
    expect(blocked.block.status).toBe(404);
    expect(blocked.search.text).not.toContain("displayName");

    // Unblocking is the same too, and Mara's list of blocks has nothing of Tess in it.
    expect(await whole(unblock("tess"))).toEqual(await whole(unblock("nobody_here")));
    expect(await blockedBy(MARA)).toEqual([]);
    // Nothing Mara sent reached the block.
    expect(await sql("select blocker_id, blocked_id from blocks")).toEqual([{ blocker_id: TESS, blocked_id: MARA }]);
  });

  it("hides each one's reviews, list and name from the other across the site, and from nobody else", async () => {
    await fillTessAndMara();
    await as(THEO, () => follow("tess"));
    await as(THEO, () => follow("mara_k"));
    await as(TESS, () => block("mara_k"));

    const of = (reviewId: string) => oneReview(new Request(`${SITE}/reviews/${reviewId}`), { params: Promise.resolve({ id: reviewId }) });
    const film = () => filmReviews(new Request(`${SITE}/films/tmdb-1398/reviews`), { params: Promise.resolve({ filmId: "tmdb-1398" }) });
    const named = async (who: string, query: string) => (await as(who, () => search(new Request(`${SITE}/people/search?q=${query}`)))).text();

    // A film's reviews, and one review by its id.
    const forTess = await (await as(TESS, film)).text();
    const forMara = await (await as(MARA, film)).text();
    expect(forTess).not.toContain("Mara wrote this.");
    expect(forMara).not.toContain("Tess wrote this.");
    expect((await as(TESS, () => of(MARA_REVIEW))).status).toBe(404);
    expect((await as(MARA, () => of(TESS_REVIEW))).status).toBe(404);
    expect((await as(MARA, () => oneList(new Request(`${SITE}/lists/${TESS_LIST}`), { params: Promise.resolve({ id: TESS_LIST }) }))).status).toBe(404);

    // Search, by name and by username.
    expect(await named(TESS, "mara")).not.toContain("mara_k");
    expect(await named(MARA, "tess")).not.toContain("tess");

    // Lately, the feed of the people a person follows, has nothing of the other: the follow ended with the block.
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2) on conflict do nothing", [TESS, MARA]);
    expect(await (await as(TESS, () => lately(new Request(`${SITE}/people/lately`)))).text()).not.toContain("mara_k");
    expect(await (await as(MARA, () => lately(new Request(`${SITE}/people/lately`)))).text()).not.toContain("tess");

    // Theo is no part of it: he still reads both, and still follows both.
    const forTheo = await (await as(THEO, film)).text();
    expect(forTheo).toContain("Mara wrote this.");
    expect(forTheo).toContain("Tess wrote this.");
    expect(await followedBy(THEO)).toEqual(expect.arrayContaining(["tess", "mara_k"]));
    const theosFeed = await (await as(THEO, () => lately(new Request(`${SITE}/people/lately`)))).text();
    expect(theosFeed).toContain("tess");
    expect(theosFeed).toContain("mara_k");
  });

  it("still takes their report on the person who blocked them, with the answer anyone gets", async () => {
    await as(TESS, () => block("mara_k"));
    const send = (username: string) =>
      report(new Request(`${SITE}/reports`, { method: "POST", body: JSON.stringify({ target: { type: "person", username }, reason: "Spam." }) }));
    const onTess = await as(MARA, () => send("tess"));
    const onNobody = await as(MARA, () => send("nobody_here"));
    expect([onTess.status, onNobody.status]).toEqual([201, 201]);
    const shape = (text: string) => JSON.stringify(Object.keys((JSON.parse(text) as { report: object }).report).sort());
    expect(shape(await onTess.text())).toEqual(shape(await onNobody.text()));
  });

  it("gives no account id of anyone but the asker, and no count, in any answer", async () => {
    test.signedInAs = TESS;
    const answers = [await list(), await block("mara_k"), await block("mara_k"), await list(), await unblock("mara_k"), await unblock("mara_k"), await block("nobody_here")];

    for (const response of answers) {
      const text = await response.text();
      expect(text).not.toContain(MARA);
      expect(text).not.toContain(THEO);
      const keys = new Set<string>();
      JSON.parse(text, (key, value: unknown) => (Number.isNaN(Number(key)) && keys.add(key), value));
      for (const key of keys) expect(["keptIn", "person", "blocked", "unblocked", "username", "displayName", "since", "error"]).toContain(key);
    }
  });

  it("has no route that reads who blocked a person, and none that reads another person's blocks", async () => {
    // Every route file of the API. Only these two may reach the library for blocks.
    const files = (await readdir("app/api", { recursive: true })).filter((file) => /(^|\/)route\.ts$/.test(file));
    expect(files.length).toBeGreaterThan(5);
    const reaching: string[] = [];
    for (const file of files) {
      const source = await readFile(`app/api/${file}`, "utf8");
      if (/lib\/people\/blocks|\bblocks\b.*from "@\/lib\/db\/schema"/.test(source)) reaching.push(file);
    }
    expect(reaching.sort()).toEqual(["v1/me/blocks/route.ts", "v1/people/[username]/block/route.ts"]);

    // Each of them gives the library the id of whoever is signed in as the person who blocks, and nothing else.
    for (const file of reaching) {
      const source = await readFile(`app/api/${file}`, "utf8");
      const calls = [...source.matchAll(/\b(listBlocks|block|unblock)\(([^,)]+)[,)]/g)];
      expect(calls.length).toBeGreaterThan(0);
      for (const [, , who] of calls) expect(who.trim()).toBe("user.id");
    }

    // And the library itself has nothing that answers "who blocked this person": no list starts from the person blocked.
    const library = await readFile("lib/people/blocks.ts", "utf8");
    expect(library.match(/export (async )?function \w+/g)).toEqual(["export async function listBlocks", "export async function block", "export async function unblock"]);
    // The one statement that starts from the person blocked is inside block(), and its answer never leaves it:
    // someone who has blocked the asker is "not-found" there, like a username nobody has.
    expect(library.match(/eq\(blocks\.blockedId, userId\)/g)).toHaveLength(1);
  });

  it("answers a person with no username, and text that could never be a username, the same way as nobody", async () => {
    const nobody = await whole(block("nobody_here"));
    expect(nobody.status).toBe(404);
    expect(JSON.parse(nobody.text)).toEqual(NOT_FOUND);
    for (const username of [NAMELESS, "", " ", "a", "Mara K", "mara-k", "a".repeat(21), "admin", "mara_k/block", "mara_k' or '1'='1", "%", "márá"]) {
      expect([username, await whole(block(username))]).toEqual([username, nobody]);
      expect([username, await whole(unblock(username))]).toEqual([username, nobody]);
    }
    expect(await everyBlock()).toEqual([]);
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

  it("stops blocking and unblocking at the limit, writes nothing, and leaves another person alone", async () => {
    await block("theo");
    const before = await everyBlock();
    await fillLimit(database, "blocks-write", TESS);

    for (const send of [() => block("mara_k"), () => unblock("theo")]) {
      await expectTooMany(await as(TESS, send), RATE_LIMITS["blocks-write"].seconds);
    }
    expect(await everyBlock()).toEqual(before);

    expect((await as(MARA, () => block("theo"))).status).toBe(201);
    // Reading has a limit of its own, and so does following.
    expect((await as(TESS, () => list())).status).toBe(200);
    expect((await as(TESS, () => follow("mara_k"))).status).toBe(201);
  });

  it("answers the same 429 for a person who can be blocked, a person who blocked the asker, and a username nobody has", async () => {
    await as(MARA, () => block("tess"));
    await fillLimit(database, "blocks-write", TESS);
    test.signedInAs = TESS;
    const answers = [];
    for (const username of ["theo", "mara_k", "nobody_here", "not a username"]) {
      const { status, text } = await whole(block(username));
      answers.push({ status, text });
    }
    expect(answers[0].status).toBe(429);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it("asks before anything else is read: a request over the limit is a 429 even with the wrong header", async () => {
    await fillLimit(database, "blocks-write", TESS);
    await expectTooMany(await block("theo", MARA), RATE_LIMITS["blocks-write"].seconds);
    await expectTooMany(await unblock("theo", null), RATE_LIMITS["blocks-write"].seconds);
  });

  it("lets the last block under the limit through, and stops the next", async () => {
    await fillLimit(database, "blocks-write", TESS, 1);
    expect((await block("theo")).status).toBe(201);
    await expectTooMany(await block("mara_k"), RATE_LIMITS["blocks-write"].seconds);
    expect(await blockedBy(TESS)).toEqual(["theo"]);
  });
});
