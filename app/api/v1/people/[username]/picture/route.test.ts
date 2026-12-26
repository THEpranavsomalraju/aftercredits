import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as adminRemove } from "@/app/api/v1/admin/people/[username]/picture/remove/route";
import { GET as following } from "@/app/api/v1/me/following/route";
import { GET as everyone } from "@/app/api/v1/people/everyone/route";
import { GET as search } from "@/app/api/v1/people/search/route";
import { deleteAccount } from "@/lib/auth/delete-account";
import { PROFILE_PICTURE_CACHE_SECONDS } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit, from } from "@/lib/limits/test-limits";
import { personFor } from "@/lib/people/profile";
import { personForVisitors } from "@/lib/people/public";
import { pictureAddress } from "@/lib/profile/picture-wire";
import { GET } from "./route";

// Other people's profile pictures: GET /people/:username/picture, the lists that name a picture, an admin's
// removal, and what deleting an account does. Against a real Postgres with our real migrations in it. Only the
// sign-in is made up, and the pictures are a few made-up bytes: what is in a picture is lib/profile/picture.test.ts.
//
// Tess reads. Mara and Tomas have pictures, Marek has none, and Hilde hid her page from visitors.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null, address: "203.0.113.7" }) as {
  database: TestDatabase | null;
  configured: boolean;
  signedInAs: string | null;
  address: string;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
// The admin route waits for a real request before it does anything. A test has none.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": test.address }) }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    const claims = test.signedInAs && { sub: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }), getClaims: async () => ({ data: claims ? { claims } : null, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const MAREK = "33333333-3333-4333-8333-333333333333";
const TOMAS = "55555555-5555-4555-8555-555555555555";
const HILDE = "66666666-6666-4666-8666-666666666666";
/** Has a picture, and never chose a username. */
const NAMELESS = "44444444-4444-4444-8444-444444444444";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EVERYONE = [TESS, MARA, MAREK, TOMAS, HILDE, NAMELESS, ADA];

const NOT_FOUND = { status: 404, body: { error: "That picture wasn’t found." }, cache: "private, no-store" };
/** The name each person's picture goes by. */
const VERSION: Record<string, string> = { [MARA]: "aaaaaaaaaaaaaaaa", [TOMAS]: "bbbbbbbbbbbbbbbb", [HILDE]: "cccccccccccccccc", [NAMELESS]: "dddddddddddddddd" };
const bytesOf = (person: string) => Buffer.from(`RIFF a made-up picture of ${person}`);

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);
const pictures = async () => (await sql<{ person_id: string }>("select person_id from profile_pictures order by person_id")).map((row) => row.person_id);

const read = (username: string, more = "") =>
  GET(new Request(`http://localhost/api/v1/people/${username}/picture${more}`), { params: Promise.resolve({ username }) });

/** What a read answered: its status and cache line, and the bytes of a picture or the body of a refusal. */
async function answerOf(username: string, more = "") {
  const response = await read(username, more);
  const cache = response.headers.get("Cache-Control");
  if (response.status !== 200) return { status: response.status, body: await response.json(), cache };
  return { status: 200, type: response.headers.get("Content-Type"), bytes: Buffer.from(await response.arrayBuffer()).toString(), cache };
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS, address: "203.0.113.7" });
  vi.stubEnv("ADMIN_USER_IDS", ADA);
  await sql("delete from profiles");
  await sql(
    `insert into profiles (id, username, display_name, hidden_from_visitors) values
       ($1, 'tess_marlow', 'Tess Marlow', false), ($2, 'mara_l', 'Mara Lindqvist', false), ($3, 'marek', 'Marek Dunne', false),
       ($4, 'tomas', 'Tomas Okafor', false), ($5, 'hilde', 'Hilde Brandt', true), ($6, null, 'Nameless', false), ($7, 'ada', 'Ada', false)`,
    [TESS, MARA, MAREK, TOMAS, HILDE, NAMELESS, ADA],
  );
  for (const person of [MARA, TOMAS, HILDE, NAMELESS]) {
    await sql("insert into profile_pictures (person_id, image, version) values ($1, $2, $3)", [person, bytesOf(person), VERSION[person]]);
  }
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /people/:username/picture, signed in", () => {
  it("gives a person's picture as a WebP file, whatever the capitals of the username", async () => {
    for (const username of ["mara_l", "MARA_L"]) {
      expect(await answerOf(username, `?v=${VERSION[MARA]}`)).toEqual({
        status: 200,
        type: "image/webp",
        bytes: bytesOf(MARA).toString(),
        cache: `private, max-age=${PROFILE_PICTURE_CACHE_SECONDS}, immutable`,
      });
    }
  });

  it("lets only the reader's own browser keep it, and only under the address that names it", async () => {
    for (const more of ["", "?v=bbbbbbbbbbbbbbbb", "?v="]) expect((await answerOf("mara_l", more)).cache).toBe("private, no-store");
  });

  it("gives a person their own", async () => {
    test.signedInAs = MARA;
    expect((await answerOf("mara_l")).bytes).toBe(bytesOf(MARA).toString());
  });

  it("answers the same 404 for no picture, nobody, text that is no username, and a person with no username", async () => {
    for (const username of ["marek", "nobody_here", "no", "../../etc/passwd", "a".repeat(200), "%00"]) expect(await answerOf(username), username).toEqual(NOT_FOUND);
    // Nothing names the person with no username, so nothing reaches their picture.
    expect(await answerOf(NAMELESS)).toEqual(NOT_FOUND);
  });

  it("answers that same 404 across a block, in either direction, and to nobody else", async () => {
    await block(TESS, MARA);
    await block(TOMAS, TESS);
    expect(await answerOf("mara_l", `?v=${VERSION[MARA]}`)).toEqual(NOT_FOUND);
    expect(await answerOf("tomas", `?v=${VERSION[TOMAS]}`)).toEqual(NOT_FOUND);
    // The person she blocked does not get hers either, and a third person gets everyone's.
    await sql("insert into profile_pictures (person_id, image, version) values ($1, $2, 'eeeeeeeeeeeeeeee')", [TESS, bytesOf(TESS)]);
    test.signedInAs = MARA;
    expect(await answerOf("tess_marlow")).toEqual(NOT_FOUND);
    test.signedInAs = MAREK;
    for (const username of ["mara_l", "tomas", "tess_marlow"]) expect((await answerOf(username)).status, username).toBe(200);
  });

  it("gives a signed-in reader the picture of a person who hid their page from visitors", async () => {
    expect((await answerOf("hilde")).status).toBe(200);
  });

  it("stops a reader who asks too often, by their own count", async () => {
    await fillLimit(database, "picture-read", TESS);
    const refused = await read("mara_l");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Content-Type")).toContain("application/json");
    test.signedInAs = MARA;
    expect((await read("mara_l")).status).toBe(200);
  });

  it("says so on a copy of the site with no database, and when the database does not answer", async () => {
    test.configured = false;
    expect((await answerOf("mara_l")).status).toBe(503);
    Object.assign(test, { configured: true, database: null });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await answerOf("mara_l")).toEqual({ status: 503, body: { error: "The site didn’t answer. Nothing was changed. Try again." }, cache: "private, no-store" });
  });
});

describe("GET /people/:username/picture, not signed in", () => {
  beforeEach(() => {
    test.signedInAs = null;
  });

  it("gives the picture of a person whose page is public", async () => {
    expect(await answerOf("mara_l", `?v=${VERSION[MARA]}`)).toMatchObject({ status: 200, type: "image/webp", bytes: bytesOf(MARA).toString() });
  });

  it("answers the 404 of a person with no picture for one who hid their page from visitors", async () => {
    expect(await answerOf("hilde", `?v=${VERSION[HILDE]}`)).toEqual(NOT_FOUND);
    expect(await answerOf("marek")).toEqual(NOT_FOUND);
    expect(await answerOf("nobody_here")).toEqual(NOT_FOUND);
    // The moment she opens her page again, a visitor gets it.
    await sql("update profiles set hidden_from_visitors = false where id = $1", [HILDE]);
    expect((await answerOf("hilde")).status).toBe(200);
  });

  it("is not kept from a visitor by a block, which joins two accounts", async () => {
    await block(MARA, TESS);
    expect((await answerOf("mara_l")).status).toBe(200);
  });

  it("stops a network address that asks too often, and no other", async () => {
    await fillLimit(database, "picture-read-signed-out", from("203.0.113.7"));
    expect((await read("mara_l")).status).toBe(429);
    test.address = "203.0.113.8";
    expect((await read("mara_l")).status).toBe(200);
    // A signed-in reader's count is their own, whatever address they ask from.
    Object.assign(test, { signedInAs: TESS, address: "203.0.113.7" });
    expect((await read("mara_l")).status).toBe(200);
  });
});

describe("the name of a picture, wherever a person is named", () => {
  it("is in the lists a reader is given, for the people who have one and nobody else", async () => {
    await sql("insert into follows (follower_id, followee_id) values ($1, $2), ($1, $3)", [TESS, MARA, MAREK]);
    const namesIn = (people: { username: string; picture?: string }[]) => Object.fromEntries(people.map((person) => [person.username, person.picture]));

    const listed = namesIn((await (await everyone(new Request("http://localhost/api/v1/people/everyone"))).json()).people);
    expect(listed).toEqual({ mara_l: VERSION[MARA], marek: undefined, tomas: VERSION[TOMAS], hilde: VERSION[HILDE], ada: undefined });
    const found = namesIn((await (await search(new Request("http://localhost/api/v1/people/search?q=mar"))).json()).people);
    expect(found).toEqual({ mara_l: VERSION[MARA], marek: undefined });
    const followed = namesIn((await (await following()).json()).following);
    expect(followed).toEqual({ mara_l: VERSION[MARA], marek: undefined });
  });

  it("is on a person's page for a signed-in reader and for a visitor", async () => {
    expect((await personFor(TESS, "mara_l"))?.person.picture).toBe(VERSION[MARA]);
    expect((await personFor(TESS, "marek"))?.person).not.toHaveProperty("picture");
    expect((await personForVisitors("mara_l"))?.picture).toBe(VERSION[MARA]);
    expect(await personForVisitors("hilde")).toBeNull();
  });

  it("makes an address only for a person with a picture and a username", () => {
    expect(pictureAddress("mara_l", VERSION[MARA])).toBe(`/api/v1/people/mara_l/picture?v=${VERSION[MARA]}`);
    for (const none of [undefined, null, ""]) expect(pictureAddress("marek", none)).toBeUndefined();
    expect(pictureAddress("", VERSION[NAMELESS])).toBeUndefined();
  });
});

describe("deleting an account", () => {
  it("deletes its picture, and nobody else's", async () => {
    // An account of this test's own, so the others are there for the next test.
    const leaving = "77777777-7777-4777-8777-777777777777";
    await addAccount(database, leaving);
    await sql("insert into profiles (id, username, display_name) values ($1, 'leaving', 'Leaving')", [leaving]);
    await sql("insert into profile_pictures (person_id, image, version) values ($1, $2, 'ffffffffffffffff')", [leaving, bytesOf(leaving)]);
    expect((await answerOf("leaving")).status).toBe(200);
    const before = await pictures();

    expect(await deleteAccount(leaving, "leaving")).toBe(true);
    expect(await pictures()).toEqual(before.filter((person) => person !== leaving));
    expect(await answerOf("leaving", "?v=ffffffffffffffff")).toEqual(NOT_FOUND);
  });
});

describe("POST /admin/people/:username/picture/remove", () => {
  const remove = (username: string) => adminRemove(new Request(`http://localhost/api/v1/admin/people/${username}/picture/remove`, { method: "POST" }), { params: Promise.resolve({ username }) });

  it("is not there for anyone but an admin, and removes nothing", async () => {
    for (const person of [null, TESS, MARA]) {
      test.signedInAs = person;
      await expect(remove("mara_l")).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    }
    expect(await pictures()).toContain(MARA);
  });

  it("deletes a person's picture for an admin, writes down who did it, and leaves the rest of the profile", async () => {
    test.signedInAs = ADA;
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const response = await remove("mara_l");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ person: { username: "mara_l", picture: null } });
    expect(await pictures()).not.toContain(MARA);
    expect(await sql("select username, display_name from profiles where id = $1", [MARA])).toEqual([{ username: "mara_l", display_name: "Mara Lindqvist" }]);
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(info.mock.calls[0][1])).toMatchObject({ admin: ADA, action: "remove-picture", person: MARA });

    // A second time changes nothing, answers the same and writes nothing down.
    expect((await remove("mara_l")).status).toBe(200);
    expect(info).toHaveBeenCalledTimes(1);
    test.signedInAs = TESS;
    expect(await answerOf("mara_l")).toEqual(NOT_FOUND);
  });

  it("answers a 404 for a username nobody has", async () => {
    test.signedInAs = ADA;
    for (const username of ["nobody_here", "no"]) {
      const response = await remove(username);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "That person wasn’t found." });
    }
  });
});
