import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RANDOM_USERNAME_MAX_TRIES } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { LINK_REASONS } from "@/lib/profile/link";
import * as random from "@/lib/profile/random-username";
import { USERNAME_REASONS, usernameSchema } from "@/lib/profile/username";
import { GET, PUT } from "./route";
import { POST as skip } from "./skip/route";

// These run against a real Postgres with our real migrations in it. Only the sign-in is made up.

const test = vi.hoisted(() => ({ configured: true, broken: false, signedInAs: null as string | null }) as {
  database: TestDatabase;
  configured: boolean;
  broken: boolean;
  signedInAs: string | null;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (test.broken) throw new Error("connect ECONNREFUSED");
    return test.database;
  },
}));

vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs === null ? null : { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";

const noExtras = { link: "", pronouns: "", showCounts: true };
const tess = { username: "tess", displayName: "Tess Lindqvist", about: "Slow films, long takes.", ...noExtras };
const mara = { username: "mara", displayName: "Mara Okafor", about: "", ...noExtras };

const send = (body: unknown) =>
  PUT(new Request("http://localhost/api/v1/me/profile", { method: "PUT", body: JSON.stringify(body) }));

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(id: string, request: () => T): T {
  test.signedInAs = id;
  return request();
}

const rows = async () =>
  (await test.database.$client.query("select id, username, display_name, about from profiles order by id")).rows;

beforeAll(async () => {
  test.database = await testDatabase();
  await addAccount(test.database, TESS);
  await addAccount(test.database, MARA);
});

beforeEach(async () => {
  test.configured = true;
  test.broken = false;
  test.signedInAs = TESS;
  await test.database.$client.query("delete from profiles");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("signed out", () => {
  it("gets a 401 from every route, and nothing is written", async () => {
    test.signedInAs = null;
    for (const response of [await GET(), await send(tess), await skip()]) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
    expect(await rows()).toEqual([]);
  });
});

describe("GET", () => {
  it("makes a row the first time, and says there is no username yet", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ keptIn: "account", profile: null });
    expect(await rows()).toEqual([{ id: TESS, username: null, display_name: null, about: null }]);

    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile: null });
    expect(await rows()).toHaveLength(1);
  });

  it("makes one row when two pages open at once", async () => {
    const answers = await Promise.all([GET(), GET()]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(await rows()).toHaveLength(1);
  });

  it("gives a person their own profile, and nobody else's", async () => {
    await as(TESS, () => send(tess));
    await as(MARA, () => send(mara));
    expect(await (await as(TESS, GET)).json()).toEqual({ keptIn: "account", profile: tess });
    expect(await (await as(MARA, GET)).json()).toEqual({ keptIn: "account", profile: mara });
  });
});

describe("a link that got into the table some other way", () => {
  it("is never given back when people should not press it", async () => {
    await send(tess);
    await test.database.$client.query("update profiles set link = 'javascript:alert(1)'");
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile: tess });
  });
});

describe("PUT", () => {
  it("saves what was typed, tidied, even when there is no row yet", async () => {
    const response = await send({ username: " Tess ", displayName: " Tess  Lindqvist ", about: tess.about });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ keptIn: "account", profile: tess });
    expect(await rows()).toEqual([{ id: TESS, username: "tess", display_name: "Tess Lindqvist", about: tess.about }]);
  });

  it("refuses what breaks a rule, with the reason", async () => {
    for (const [body, error] of [
      [{ ...tess, username: "admin" }, USERNAME_REASONS.reserved],
      [{ ...tess, username: "t!" }, USERNAME_REASONS.letters],
      [{ ...tess, displayName: " " }, "Add a name."],
    ]) {
      const response = await send(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error });
    }
    expect(await rows()).toEqual([]);
  });

  it("refuses a body of the wrong shape with a plain line", async () => {
    const notJson = PUT(new Request("http://localhost", { method: "PUT", body: "{not json" }));
    for (const response of [await notJson, await send(null), await send("tess"), await send({ ...tess, username: 7 }), await send({})]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
  });

  it("saves the link, the pronouns and the choice to hide the counts, and gives them back later", async () => {
    const response = await send({ ...tess, link: " tess.example/writing ", pronouns: " she  /  her ", showCounts: false });
    const profile = { ...tess, link: "https://tess.example/writing", pronouns: "she / her", showCounts: false };
    expect(await response.json()).toEqual({ keptIn: "account", profile });
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile });
  });

  it("checks the link with the same rules as the form", async () => {
    for (const [link, error] of [
      ["http://tess.example", LINK_REASONS.notHttps],
      ["javascript:alert(1)", LINK_REASONS.notHttps],
      ["https://tess:secret@tess.example", LINK_REASONS.signIn],
    ]) {
      const response = await send({ ...tess, link });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error });
    }
    expect(await rows()).toEqual([]);
  });

  it("answers with the row as the database saved it, not with what was sent", async () => {
    // Stands in for anything that makes the two differ.
    await test.database.$client.exec(`
      create function change_about() returns trigger language plpgsql as $$ begin new.about := 'As saved.'; return new; end $$;
      create trigger change_about before insert or update on profiles for each row execute function change_about();
    `);
    try {
      expect(await (await send(tess)).json()).toMatchObject({ profile: { ...tess, about: "As saved." } });
      await test.database.$client.query("delete from profiles");
      expect(await (await skip()).json()).toMatchObject({ profile: { about: "As saved." } });
    } finally {
      await test.database.$client.exec("drop trigger change_about on profiles; drop function change_about;");
    }
  });

  it("refuses a username someone else has, whatever its capitals, and changes nothing", async () => {
    await as(MARA, () => send(mara));
    await as(TESS, () => send(tess));
    for (const username of ["mara", "MARA"]) {
      const response = await as(TESS, () => send({ ...tess, username, about: "New line." }));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: USERNAME_REASONS.taken });
    }
    expect(await (await GET()).json()).toMatchObject({ profile: tess });
  });

  it("lets one person have a name that two send at the same moment, and tells the other it is taken", async () => {
    const answers = await Promise.all([
      as(TESS, () => send({ ...tess, username: "reel" })),
      as(MARA, () => send({ ...mara, username: "reel" })),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const saved = (await rows()) as { id: string; username: string | null }[];
    expect(saved.filter((row) => row.username === "reel")).toHaveLength(1);
    expect(new Set(saved.map((row) => row.id)).size).toBe(saved.length);
  });

  it("never tells a person their own username is taken", async () => {
    await send(tess);
    const response = await send({ ...tess, about: "New line." });
    expect(response.status).toBe(200);
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile: { ...tess, about: "New line." } });
  });

  it("changes only the person who is signed in, whoever the body names", async () => {
    await as(MARA, () => send(mara));
    await as(TESS, () => send({ ...tess, id: MARA, userId: MARA, avatarUrl: "https://example.com/x.png" }));
    expect(await rows()).toEqual([
      { id: TESS, username: "tess", display_name: "Tess Lindqvist", about: tess.about },
      { id: MARA, username: "mara", display_name: "Mara Okafor", about: "" },
    ]);
  });
});

describe("skip", () => {
  it("gives a random username that passes the rules, and a name to go with it", async () => {
    const { profile } = await (await skip()).json();
    expect(usernameSchema.parse(profile.username)).toBe(profile.username);
    expect(profile).toEqual({ username: profile.username, displayName: random.displayNameFrom(profile.username), about: "", ...noExtras });
    expect(await (await GET()).json()).toEqual({ keptIn: "account", profile });
  });

  it("keeps the username a person already has", async () => {
    await send(tess);
    expect(await (await skip()).json()).toEqual({ keptIn: "account", profile: tess });
  });

  it("gives one username to a person who presses it twice at once", async () => {
    const [first, second] = await Promise.all([skip(), skip()]);
    expect(await first.json()).toEqual(await second.json());
  });

  it("rolls again, with a number, when the name is taken", async () => {
    await as(MARA, () => send({ ...mara, username: "grainy_projector" }));
    const roll = vi
      .spyOn(random, "randomUsername")
      .mockReturnValueOnce("grainy_projector")
      .mockReturnValueOnce("grainy_projector_42");
    const response = await as(TESS, skip);
    expect(await response.json()).toMatchObject({
      profile: { username: "grainy_projector_42", displayName: "Grainy Projector 42" },
    });
    expect(roll.mock.calls).toEqual([[{ withNumber: false }], [{ withNumber: true }]]);
  });

  it("gives up after a set number of tries, and says so", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await as(MARA, () => send({ ...mara, username: "grainy_projector" }));
    const roll = vi.spyOn(random, "randomUsername").mockReturnValue("grainy_projector");
    expect((await as(TESS, skip)).status).toBe(503);
    expect(roll).toHaveBeenCalledTimes(RANDOM_USERNAME_MAX_TRIES);
    expect(await rows()).toHaveLength(1);
  });
});

describe("a copy of the site with no database", () => {
  it("says the browser keeps the profile, and never says a write was saved", async () => {
    test.configured = false;
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ keptIn: "browser" });
    expect((await send(tess)).status).toBe(503);
    expect((await skip()).status).toBe(503);
    expect(await rows()).toEqual([]);
  });
});

describe("a database that does not answer", () => {
  it("is an honest error everywhere, without the reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    test.broken = true;
    for (const response of [await GET(), await send(tess), await skip()]) {
      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: expect.stringContaining("Try again") });
      expect(text).not.toContain("ECONNREFUSED");
    }
    expect(log).toHaveBeenCalledTimes(3);
  });
});
