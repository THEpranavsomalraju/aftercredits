import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PEOPLE_SEARCH_MAX_CHARS, PEOPLE_SEARCH_MAX_PAGES, PEOPLE_SEARCH_PAGE_SIZE } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { peopleSearchAnswerSchema } from "@/lib/people/shown";
import { GET } from "./route";

// The search for a person: GET /people/search. Against a real Postgres with our real migrations in it. Only the
// sign-in is made up.
//
// Tess searches. Whatever she types, she must never find herself, a person with no username, or a person a block
// stands between, and nothing may say that anyone was left out.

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
const MAREK = "33333333-3333-4333-8333-333333333333";
/** Signed in, and never chose a username. Her name alone would match "mar". */
const NAMELESS = "44444444-4444-4444-8444-444444444444";
const TOMAS = "55555555-5555-4555-8555-555555555555";
/** Was given a random username and typed no name. */
const RANDOM = "66666666-6666-4666-8666-666666666666";
const EVERYONE = [TESS, MARA, MAREK, NAMELESS, TOMAS, RANDOM];
const CHECK = { error: "Check what you sent." };

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

const search = (q: string, more = "") => GET(new Request(`http://localhost/api/v1/people/search?q=${encodeURIComponent(q)}${more}`));
/** The usernames a search finds, in the order it gives them. */
async function found(q: string, more = ""): Promise<string[]> {
  const response = await search(q, more);
  expect(response.status, q).toBe(200);
  return peopleSearchAnswerSchema.parse(await response.json()).people.map((person) => person.username);
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  await sql(
    `insert into profiles (id, username, display_name) values
       ($1, 'tess_marlow', 'Tess Marlow'),
       ($2, 'mara_l', 'Mara Lindqvist'),
       ($3, 'marek', 'Marek Dunne'),
       ($4, 'tomas', 'Tomas Okafor de la Mar'),
       ($5, 'grainy_marquee_42', null)`,
    [TESS, MARA, MAREK, TOMAS, RANDOM],
  );
  await sql("insert into profiles (id, display_name) values ($1, 'Marnie Nameless')", [NAMELESS]);
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /people/search", () => {
  it("refuses a person who is not signed in", async () => {
    test.signedInAs = null;
    const response = await search("mar");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
  });

  it("finds a username that starts with the text and a name with a word that starts with it, whatever the capitals, in alphabetical order", async () => {
    // "mar" starts two usernames, a first name, a word at the end of a name, and a word of a username shown as a name.
    expect(await found("mar")).toEqual(["grainy_marquee_42", "mara_l", "marek", "tomas"]);
    expect(await found("MAR")).toEqual(["grainy_marquee_42", "mara_l", "marek", "tomas"]);
    expect(await found("  lind ")).toEqual(["mara_l"]);
    expect(await found("okafor de")).toEqual(["tomas"]);
    // Inside a word is not the start of one.
    expect(await found("ara")).toEqual([]);
    expect(await found("indqvist")).toEqual([]);
  });

  it("puts the one person whose username is exactly the text first", async () => {
    expect(await found("marek")).toEqual(["marek"]);
    await sql("update profiles set display_name = 'Aaron Marek' where id = $1", [TOMAS]);
    expect(await found("marek")).toEqual(["marek", "tomas"]);
  });

  it("looks at usernames only when the text starts with @", async () => {
    expect(await found("@mar")).toEqual(["mara_l", "marek"]);
    expect(await found("@ mar")).toEqual(["mara_l", "marek"]);
    // A name alone is not found that way, and neither is a word inside a username.
    expect(await found("@lind")).toEqual([]);
    expect(await found("@okafor")).toEqual([]);
    expect(await found("@marquee")).toEqual([]);
    expect(await found("@TOM")).toEqual(["tomas"]);
  });

  it("gives each person their name, their username and whether the reader follows them, and nothing else", async () => {
    await sql("insert into follows (follower_id, followee_id) values ($1, $2), ($3, $1), ($3, $4)", [TESS, MARA, MAREK, TOMAS]);
    const response = await search("mar");
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      people: [
        { username: "grainy_marquee_42", displayName: "Grainy Marquee 42", following: false },
        { username: "mara_l", displayName: "Mara Lindqvist", following: true },
        // Marek follows Tess and Tomas. Neither shows: only the reader's own follows are read.
        { username: "marek", displayName: "Marek Dunne", following: false },
        { username: "tomas", displayName: "Tomas Okafor de la Mar", following: false },
      ],
      more: false,
    });
    // No account id of anyone, and no count of any kind.
    for (const id of EVERYONE) expect(text).not.toContain(id);
    expect(text).not.toMatch(/followers|count|films|logged/i);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("never finds the reader themselves", async () => {
    expect(await found("tess")).toEqual([]);
    expect(await found("@tess_marlow")).toEqual([]);
    expect(await found("marlow")).toEqual([]);
  });

  it("never finds a person who has not chosen a username", async () => {
    expect(await found("marnie")).toEqual([]);
    expect(await found("nameless")).toEqual([]);
    expect(await found(NAMELESS.slice(0, 8))).toEqual([]);
  });

  it("never finds a person the reader blocked, or a person who blocked the reader, and answers as if they were not there", async () => {
    const before = await (await search("zzzz")).text();
    await block(TESS, MARA);
    await block(MAREK, TESS);
    expect(await found("mar")).toEqual(["grainy_marquee_42", "tomas"]);
    for (const q of ["mara_l", "@mara_l", "lindqvist", "marek", "@marek", "dunne"]) {
      // Word for word what a search that finds nobody says.
      expect(await (await search(q)).text(), q).toBe(before);
    }
    // A third person finds them both.
    test.signedInAs = TOMAS;
    expect(await found("@mar")).toEqual(["mara_l", "marek"]);
  });

  it("reads the marks LIKE gives a meaning as plain text", async () => {
    expect(await found("%%")).toEqual([]);
    expect(await found("__")).toEqual([]);
    expect(await found("ma%")).toEqual([]);
    expect(await found("m_r")).toEqual([]);
    await sql("update profiles set display_name = '100% Marek' where id = $1", [MAREK]);
    expect(await found("100%")).toEqual(["marek"]);
    expect(await found("\\\\")).toEqual([]);
    expect(await found("'; drop table profiles; --")).toEqual([]);
    expect(await found("mar")).toHaveLength(4);
  });

  it("refuses text that is too short or too long, with or without the @, before anything is read", async () => {
    test.database = null;
    for (const q of ["", " ", "m", " m ", "@", "@m", "@ m", "x".repeat(PEOPLE_SEARCH_MAX_CHARS + 1), `@${"x".repeat(PEOPLE_SEARCH_MAX_CHARS + 1)}`, "x".repeat(5000)]) {
      const response = await search(q);
      expect(response.status, JSON.stringify(q)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    for (const page of ["0", "-1", "1.5", "x", String(PEOPLE_SEARCH_MAX_PAGES + 1)]) {
      expect((await search("mar", `&page=${page}`)).status, page).toBe(400);
    }
    // The longest text there may be is taken, and so is one with the @ in front.
    test.database = database;
    expect(await found("x".repeat(PEOPLE_SEARCH_MAX_CHARS))).toEqual([]);
    expect(await found(`@${"x".repeat(PEOPLE_SEARCH_MAX_CHARS)}`)).toEqual([]);
    expect((await GET(new Request("http://localhost/api/v1/people/search"))).status).toBe(400);
  });

  it("gives many people a page at a time, every one once, and stops at the last page it gives", async () => {
    const many = PEOPLE_SEARCH_PAGE_SIZE * 2 + 3;
    for (let n = 0; n < many; n++) {
      const id = `77777777-7777-4777-8777-${String(n).padStart(12, "0")}`;
      await addAccount(database, id).catch(() => {});
      await sql("insert into profiles (id, username, display_name) values ($1, $2, $3)", [id, `zed_${String(n).padStart(2, "0")}`, `Zed ${String(n).padStart(2, "0")}`]);
    }
    const seen: string[] = [];
    for (let page = 1; ; page++) {
      const answer = peopleSearchAnswerSchema.parse(await (await search("zed", `&page=${page}`)).json());
      expect(answer.people.length).toBeLessThanOrEqual(PEOPLE_SEARCH_PAGE_SIZE);
      seen.push(...answer.people.map((person) => person.username));
      if (!answer.more) break;
    }
    expect(seen).toEqual(Array.from({ length: many }, (_, n) => `zed_${String(n).padStart(2, "0")}`));
    expect(new Set(seen).size).toBe(many);
  });

  it("answers a 429 that says when to try again once the reader is over the limit, and counts each reader alone", async () => {
    await fillLimit(database, "people-search", TESS);
    const response = await search("mar");
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await response.json()).error).toMatch(/^That’s too many in a short time\. Try again in /);
    test.signedInAs = TOMAS;
    expect((await search("mar")).status).toBe(200);
    // Reading other people is a count of its own.
    test.signedInAs = TESS;
    await sql("delete from rate_limits");
    countAgain();
    await fillLimit(database, "people-read", TESS);
    expect((await search("mar")).status).toBe(200);
  });

  it("gives an honest error when the database does not answer, and says so on a copy with no database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const down = await search("mar");
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    test.configured = false;
    const none = await search("mar");
    expect(none.status).toBe(503);
    expect(await none.json()).toEqual({ error: "Profiles can’t be read on this copy yet." });
  });
});
