import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { EVERYONE_MAX_PAGES, EVERYONE_PAGE_SIZE } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { everyoneFor } from "@/lib/people/everyone";
import { everyoneAnswerSchema } from "@/lib/people/shown";
import { GET } from "./route";

// Everyone on Halation: GET /people/everyone. Against a real Postgres with our real migrations in it. Only the
// sign-in is made up.
//
// Tess reads the list. She must never be in it herself, and neither may a person with no username or a person a
// block stands between, and nothing may say that anyone was left out.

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
/** Signed in, and never chose a username. */
const NAMELESS = "44444444-4444-4444-8444-444444444444";
const TOMAS = "55555555-5555-4555-8555-555555555555";
/** Was given a random username and typed no name. Hid her page from visitors, which only visitors are kept out by. */
const RANDOM = "66666666-6666-4666-8666-666666666666";
const EVERYONE = [TESS, MARA, MAREK, NAMELESS, TOMAS, RANDOM];
const CHECK = { error: "Check what you sent." };

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

const everyone = (more = "") => GET(new Request(`http://localhost/api/v1/people/everyone${more}`));
/** The usernames a page lists, in the order it gives them. */
async function listed(more = ""): Promise<string[]> {
  const response = await everyone(more);
  expect(response.status, more).toBe(200);
  return everyoneAnswerSchema.parse(await response.json()).people.map((person) => person.username);
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  // Marek joined first and the person with the random username last.
  await sql(
    `insert into profiles (id, username, display_name, created_at, hidden_from_visitors) values
       ($1, 'tess_marlow', 'Tess Marlow', '2026-03-01T10:00:00Z', false),
       ($2, 'mara_l', 'Mara Lindqvist', '2026-02-01T10:00:00Z', false),
       ($3, 'marek', 'Marek Dunne', '2026-01-01T10:00:00Z', false),
       ($4, 'tomas', 'Tomas Okafor', '2026-04-01T10:00:00Z', false),
       ($5, 'grainy_marquee_42', null, '2026-05-01T10:00:00Z', true)`,
    [TESS, MARA, MAREK, TOMAS, RANDOM],
  );
  await sql("insert into profiles (id, display_name, created_at) values ($1, 'Marnie Nameless', '2026-06-01T10:00:00Z')", [NAMELESS]);
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /people/everyone", () => {
  it("refuses a person who is not signed in", async () => {
    test.signedInAs = null;
    const response = await everyone();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
  });

  it("lists everyone but the reader, the newest account first", async () => {
    expect(await listed()).toEqual(["grainy_marquee_42", "tomas", "mara_l", "marek"]);
    test.signedInAs = MAREK;
    expect(await listed()).toEqual(["grainy_marquee_42", "tomas", "tess_marlow", "mara_l"]);
  });

  it("gives each person their name, their username and whether the reader follows them, and nothing else", async () => {
    await sql("insert into follows (follower_id, followee_id) values ($1, $2), ($3, $1), ($3, $4)", [TESS, MARA, MAREK, TOMAS]);
    const response = await everyone();
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      people: [
        { username: "grainy_marquee_42", displayName: "Grainy Marquee 42", following: false },
        // Marek follows Tess and Tomas. Neither shows: only the reader's own follows are read.
        { username: "tomas", displayName: "Tomas Okafor", following: false },
        { username: "mara_l", displayName: "Mara Lindqvist", following: true },
        { username: "marek", displayName: "Marek Dunne", following: false },
      ],
      more: false,
    });
    // No account id of anyone, no day anyone joined, no email and no count of any kind.
    for (const id of EVERYONE) expect(text).not.toContain(id);
    expect(text).not.toMatch(/followers|count|films|logged|email|@|created|joined|2026/i);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("never lists a person who has not chosen a username", async () => {
    expect(await listed()).not.toContain(null);
    expect(await (await everyone()).text()).not.toMatch(/Marnie|Nameless/);
  });

  it("lists a person who hid their page from visitors, as the search finds them: only visitors are kept out", async () => {
    await sql("update profiles set hidden_from_visitors = true where id = $1", [MARA]);
    expect(await listed()).toContain("mara_l");
  });

  it("never lists a person the reader blocked, or a person who blocked the reader, and says nothing of them", async () => {
    await block(TESS, MARA);
    await block(MAREK, TESS);
    const response = await everyone();
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      people: [
        { username: "grainy_marquee_42", displayName: "Grainy Marquee 42", following: false },
        { username: "tomas", displayName: "Tomas Okafor", following: false },
      ],
      more: false,
    });
    expect(text).not.toMatch(/mara|marek|block/i);
    // A third person is shown them both.
    test.signedInAs = TOMAS;
    expect(await listed()).toEqual(["grainy_marquee_42", "tess_marlow", "mara_l", "marek"]);
  });

  it("says so plainly, with nobody, when the reader is the only one here", async () => {
    await sql("delete from profiles where id <> $1", [TESS]);
    expect(await (await everyone()).json()).toEqual({ people: [], more: false });
  });

  it("refuses a page that is not a whole number from 1 to the last page, before anything is read", async () => {
    test.database = null;
    for (const page of ["0", "-1", "1.5", "x", "", " 2", "1e2", "0x2", String(EVERYONE_MAX_PAGES + 1), "9".repeat(40)]) {
      const response = await everyone(`?page=${encodeURIComponent(page)}`);
      expect(response.status, JSON.stringify(page)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    test.database = database;
    expect(await listed(`?page=${EVERYONE_MAX_PAGES}`)).toEqual([]);
    // Who is asking is the sign-in. Nothing sent can name another reader, or ask for more a page.
    expect(await listed(`?reader=${MAREK}&size=1000&page=1`)).toEqual(["grainy_marquee_42", "tomas", "mara_l", "marek"]);
  });

  it("gives many people a page at a time, every one once, newest first", async () => {
    const many = EVERYONE_PAGE_SIZE * 2 + 3;
    for (let n = 0; n < many; n++) {
      const id = `77777777-7777-4777-8777-${String(n).padStart(12, "0")}`;
      await addAccount(database, id).catch(() => {});
      // A minute apart from 2027 on, so a higher number joined later. Two share a moment, and still come once each.
      const minute = n === 1 ? 0 : n;
      await sql("insert into profiles (id, username, display_name, created_at) values ($1, $2, $3, timestamptz '2027-01-01T00:00:00Z' + make_interval(mins => $4))", [
        id,
        `zed_${String(n).padStart(2, "0")}`,
        `Zed ${String(n).padStart(2, "0")}`,
        minute,
      ]);
    }
    const seen: string[] = [];
    for (let page = 1; ; page++) {
      const answer = everyoneAnswerSchema.parse(await (await everyone(`?page=${page}`)).json());
      expect(answer.people.length).toBeLessThanOrEqual(EVERYONE_PAGE_SIZE);
      seen.push(...answer.people.map((person) => person.username));
      if (!answer.more) break;
    }
    const zeds = Array.from({ length: many }, (_, n) => `zed_${String(n).padStart(2, "0")}`).reverse();
    expect(seen).toEqual([...zeds, "grainy_marquee_42", "tomas", "mara_l", "marek"]);
    expect(new Set(seen).size).toBe(many + 4);
    expect(seen.slice(0, EVERYONE_PAGE_SIZE)).toEqual(zeds.slice(0, EVERYONE_PAGE_SIZE));
  });

  it("gives the People page the newest few, and says there are more", async () => {
    expect(await everyoneFor(TESS, 1, 3)).toEqual({
      people: [
        { username: "grainy_marquee_42", displayName: "Grainy Marquee 42", following: false },
        { username: "tomas", displayName: "Tomas Okafor", following: false },
        { username: "mara_l", displayName: "Mara Lindqvist", following: false },
      ],
      more: true,
    });
    expect((await everyoneFor(TESS, 1, 4)).more).toBe(false);
  });

  it("answers a 429 that says when to try again once the reader is over the limit, and counts each reader alone", async () => {
    await fillLimit(database, "people-everyone", TESS);
    const response = await everyone();
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect((await response.json()).error).toMatch(/^That’s too many in a short time\. Try again in /);
    test.signedInAs = TOMAS;
    expect((await everyone()).status).toBe(200);
  });

  it("gives an honest error when the database does not answer, and says so on a copy with no database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const down = await everyone();
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    test.configured = false;
    const none = await everyone();
    expect(none.status).toBe(503);
    expect(await none.json()).toEqual({ error: "Profiles can’t be read on this copy yet." });
  });
});
