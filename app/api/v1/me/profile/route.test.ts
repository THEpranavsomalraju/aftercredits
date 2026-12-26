import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RANDOM_USERNAME_MAX_TRIES, RATE_LIMITS } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { LINK_REASONS } from "@/lib/profile/link";
import { hasUsername } from "@/lib/profile/saved";
import * as random from "@/lib/profile/random-username";
import { USERNAME_REASONS } from "@/lib/profile/username";
import { GET, PUT } from "./route";
import { POST as skip } from "./skip/route";

// These run against a real Postgres with our real migrations in it. Only the sign-in is made up.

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
const mara = { ...tess, username: "mara", displayName: "Mara Okafor" };

const put = (body: string) => PUT(new Request("http://localhost/api/v1/me/profile", { method: "PUT", body }));
const send = (body: unknown) => put(JSON.stringify(body));

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(id: string, request: () => T): T {
  test.signedInAs = id;
  return request();
}

let database: TestDatabase;
const sql = async (query: string) => (await database.$client.query<Record<string, unknown>>(query)).rows;
const usernames = () => sql("select id, username from profiles order by id");

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("every route", () => {
  it("refuses a person who is not signed in, and writes nothing", async () => {
    test.signedInAs = null;
    for (const response of [await GET(), await send(tess), await skip()]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await usernames()).toEqual([]);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of [await GET(), await send(tess), await skip()]) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        error: "The site didn’t answer. Nothing was changed. Try again.",
      });
    }
    // One line for each of the three, and two for the rate limit, which could not count the first and then stopped trying.
    expect(log).toHaveBeenCalledTimes(3 + 2);
  });

  it("says the browser keeps the profile where there is no database, and never says a write was saved", async () => {
    test.configured = false;
    expect(await (await GET()).json()).toEqual({ keptIn: "browser" });
    expect((await send(tess)).status).toBe(503);
    expect((await skip()).status).toBe(503);
  });
});

describe("GET", () => {
  it("makes one row for a new person, also when two pages open at once, and says there is no username yet", async () => {
    for (const response of await Promise.all([GET(), GET()])) {
      expect(await response.json()).toEqual({ keptIn: "account", profile: null, picture: null });
    }
    expect(await usernames()).toEqual([{ id: TESS, username: null }]);
  });

  it("lets the sign-in gate ask who has a username, which makes no row", async () => {
    expect(await hasUsername(TESS)).toBe(false);
    expect(await usernames()).toEqual([]);
    await GET();
    expect(await hasUsername(TESS)).toBe(false);
    await send(tess);
    expect(await hasUsername(TESS)).toBe(true);
    expect(await hasUsername(MARA)).toBe(false);
  });

  it("never gives back a link people should not press, however it got into the table", async () => {
    await send(tess);
    await sql("update profiles set link = 'javascript:alert(1)'");
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile: tess, picture: null });
  });
});

describe("PUT", () => {
  it("saves every field, tidied, and gives it back later", async () => {
    const extras = { link: " tess.example/writing ", pronouns: " she  /  her ", showCounts: false };
    const profile = { ...tess, link: "https://tess.example/writing", pronouns: "she / her", showCounts: false };
    const response = await send({ ...tess, username: " Tess ", displayName: " Tess  Lindqvist ", ...extras });
    expect(await response.json()).toEqual({ keptIn: "account", profile, picture: null });
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile, picture: null });
  });

  it("answers with the row as the database saved it, not with what was sent", async () => {
    // Stands in for anything that makes the two differ.
    await sql("create function change_about() returns trigger language plpgsql as $$ begin new.about := 'As saved.'; return new; end $$");
    await sql("create trigger change_about before insert or update on profiles for each row execute function change_about()");
    try {
      expect(await (await send(tess)).json()).toMatchObject({ profile: { ...tess, about: "As saved." } });
      await sql("delete from profiles");
      expect(await (await skip()).json()).toMatchObject({ profile: { about: "As saved." } });
    } finally {
      await sql("drop function change_about cascade");
    }
  });

  it.each([
    [{ username: "admin" }, USERNAME_REASONS.reserved],
    [{ username: "t!" }, USERNAME_REASONS.letters],
    [{ displayName: " " }, "Add a name."],
    [{ link: "http://tess.example" }, LINK_REASONS.notHttps],
    [{ link: "javascript:alert(1)" }, LINK_REASONS.notHttps],
    [{ link: "https://tess:secret@tess.example" }, LINK_REASONS.signIn],
    [{ username: 7 }, "Check what you sent."],
  ])("refuses %o, with the reason", async (change, error) => {
    const response = await send({ ...tess, ...change });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error });
    expect(await usernames()).toEqual([]);
  });

  it.each(["{not json", "null", '"tess"', "{}"])("refuses the body %s with a plain line", async (body) => {
    const response = await put(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Check what you sent." });
  });

  it("refuses a username someone else has, whatever its capitals, and changes nothing", async () => {
    await as(MARA, () => send(mara));
    await as(TESS, () => send(tess));
    for (const username of ["mara", "MARA"]) {
      const response = await send({ ...tess, username, about: "New line." });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: USERNAME_REASONS.taken });
    }
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile: tess, picture: null });
  });

  it("lets one person have a name that two send at the same moment, and tells the other it is taken", async () => {
    const answers = await Promise.all([TESS, MARA].map((id) => as(id, () => send({ ...tess, username: "reel" }))));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
  });

  it("changes only the person who is signed in, whoever the body names, and lets them keep their username", async () => {
    await as(MARA, () => send(mara));
    await as(TESS, () => send(tess));
    const changed = { ...tess, about: "New line." };
    expect((await send({ ...changed, id: MARA, userId: MARA })).status).toBe(200);
    expect(await (await as(TESS, GET)).json()).toEqual({ keptIn: "account", profile: changed, picture: null });
    expect(await (await as(MARA, GET)).json()).toEqual({ keptIn: "account", profile: mara, picture: null });
  });
});

describe("skip", () => {
  it("gives one random username, also when it is pressed twice at once, and a name to go with it", async () => {
    const [first, second] = await Promise.all([skip(), skip()]);
    const { profile } = await first.json();
    expect(profile).toEqual({ ...tess, about: "", username: profile.username, displayName: random.displayNameFrom(profile.username) });
    expect(await second.json()).toEqual({ keptIn: "account", profile, picture: null });
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile, picture: null });
  });

  it("keeps the username a person already has", async () => {
    await send(tess);
    expect(await (await skip()).json()).toEqual({ keptIn: "account", profile: tess, picture: null });
  });

  it("gives the username to the person who is signed in, and leaves another person who has none without one", async () => {
    await as(MARA, GET);
    const response = await as(TESS, skip);
    expect(response.status).toBe(200);
    const { profile } = await response.json();
    expect(await usernames()).toEqual([
      { id: TESS, username: profile.username },
      { id: MARA, username: null },
    ]);
  });

  it("rolls again, with a number, when the name is taken", async () => {
    await as(MARA, () => send({ ...mara, username: "grainy_projector" }));
    const roll = vi.spyOn(random, "randomUsername").mockReturnValueOnce("grainy_projector").mockReturnValueOnce("grainy_projector_42");
    const response = await as(TESS, skip);
    expect(await response.json()).toMatchObject({ profile: { username: "grainy_projector_42", displayName: "Grainy Projector 42" } });
    expect(roll.mock.calls).toEqual([[{ withNumber: false }], [{ withNumber: true }]]);
  });

  it("gives up after a set number of tries, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await as(MARA, () => send({ ...mara, username: "grainy_projector" }));
    const roll = vi.spyOn(random, "randomUsername").mockReturnValue("grainy_projector");
    expect((await as(TESS, skip)).status).toBe(503);
    expect(roll).toHaveBeenCalledTimes(RANDOM_USERNAME_MAX_TRIES);
  });
});

describe("rate limits", () => {
  async function expectTooMany(response: Response, stretchSeconds: number): Promise<void> {
    expect(response.status).toBe(429);
    const wait = Number(response.headers.get("Retry-After"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(stretchSeconds);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^That’s too many in a short time\. Try again in \d+ minutes?\.$/) });
  }

  it("stops saving a profile and skipping at one limit, and writes nothing", async () => {
    await fillLimit(database, "profile-write", TESS);
    await expectTooMany(await send(tess), RATE_LIMITS["profile-write"].seconds);
    await expectTooMany(await skip(), RATE_LIMITS["profile-write"].seconds);
    expect(await usernames()).toEqual([]);

    // Another person is not held back, and reading has a limit of its own.
    expect((await as(MARA, () => send(mara))).status).toBe(200);
    expect((await as(TESS, GET)).status).toBe(200);
  });

  it("lets through as many saves as the rule says, and stops the next", async () => {
    await fillLimit(database, "profile-write", TESS, 2);
    expect((await send(tess)).status).toBe(200);
    expect((await skip()).status).toBe(200);
    await expectTooMany(await send(tess), RATE_LIMITS["profile-write"].seconds);
  });

  it("stops reading at its limit", async () => {
    await fillLimit(database, "me-read", TESS);
    await expectTooMany(await GET(), RATE_LIMITS["me-read"].seconds);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    await fillLimit(database, "me-read", TESS);
    await fillLimit(database, "profile-write", TESS);
    test.configured = false;
    expect(await (await GET()).json()).toEqual({ keptIn: "browser" });
    expect((await send(tess)).status).toBe(503);
  });
});
