import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_FEEDBACK_PAGE_SIZE, FEEDBACK_MAX_CHARS, FEEDBACK_PAGE_MAX_CHARS, RATE_LIMITS } from "@/lib/config";
import { addAccount, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { feedbackPage } from "@/lib/feedback/saved";
import { feedbackAnswerSchema, pageOf } from "@/lib/feedback/wire";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { POST } from "./route";

// POST /feedback, and the page of messages the admins read, against a real Postgres with our real migrations in
// it. Only the sign-in is made up. Mara and Olga send. Everyone is made up.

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

const MARA = "22222222-2222-4222-8222-222222222222";
const OLGA = "33333333-3333-4333-8333-333333333333";
const NEW = "44444444-4444-4444-8444-444444444444";
const CHECK = { error: "Check what you sent." };
const MESSAGE = "The poster on this page never loads.";
const PAGE = "/films/tmdb-1398?tab=thoughts";

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

const send = (body: unknown) =>
  POST(new Request("http://localhost/api/v1/feedback", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

type Row = { id: string; user_id: string; kind: string | null; message: string; page: string };
const saved = () => sql<Row>("select id, user_id, kind, message, page from feedback order by created_at, id");

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [MARA, OLGA, NEW]) await addAccount(database, person);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: MARA });
  countAgain();
  await sql("delete from rate_limits");
  // Deleting a profile takes what its person sent with it.
  await sql("delete from profiles");
  await sql("insert into profiles (id, username) values ($1, 'mara'), ($2, null)", [MARA, OLGA]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /feedback", () => {
  it("refuses a person who is not signed in, and saves nothing", async () => {
    test.signedInAs = null;
    const response = await send({ message: MESSAGE, page: PAGE });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
    expect(await saved()).toEqual([]);
  });

  it("saves a message with who sent it, its kind and the page, and answers with the saved row", async () => {
    const response = await send({ message: `  ${MESSAGE}\n`, kind: "broken", page: PAGE });
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");

    const answer = await response.json();
    const [row] = await saved();
    expect(row).toEqual({ id: row.id, user_id: MARA, kind: "broken", message: MESSAGE, page: PAGE });
    expect(answer).toEqual({ feedback: { id: row.id, kind: "broken", message: MESSAGE, page: PAGE, createdAt: expect.any(String) } });
    expect(feedbackAnswerSchema.parse(answer)).toEqual(answer);
    expect(new Date(answer.feedback.createdAt).toISOString()).toBe(answer.feedback.createdAt);
    // Never who sent it: the person knows, and no answer gives an account's id out.
    expect(JSON.stringify(answer)).not.toContain(MARA);
  });

  it("needs no kind, sent as null or left out", async () => {
    expect((await send({ message: MESSAGE, page: PAGE })).status).toBe(201);
    expect((await send({ message: MESSAGE, kind: null, page: PAGE })).status).toBe(201);
    expect((await send({ message: MESSAGE, kind: "change", page: PAGE })).status).toBe(201);
    expect((await saved()).map((row) => row.kind).sort()).toEqual(["change", null, null]);
  });

  it("takes who is sending from the sign-in, never from what was sent", async () => {
    for (const extra of [{ userId: OLGA }, { user_id: OLGA }, { id: MARA }, { createdAt: "2020-01-01T00:00:00.000Z" }]) {
      const response = await send({ message: MESSAGE, page: PAGE, ...extra });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await saved()).toEqual([]);
  });

  it("makes the profile row of a person who sends before they have opened a page", async () => {
    test.signedInAs = NEW;
    expect((await send({ message: MESSAGE, page: "/" })).status).toBe(201);
    expect(await saved()).toMatchObject([{ user_id: NEW }]);
  });

  describe("the message", () => {
    it(`is kept at ${FEEDBACK_MAX_CHARS} characters and refused at one more`, async () => {
      const tooLong = await send({ message: "a".repeat(FEEDBACK_MAX_CHARS + 1), page: PAGE });
      expect(tooLong.status).toBe(400);
      expect(await tooLong.json()).toEqual({ error: "Use 2,000 characters or fewer." });
      expect(await saved()).toEqual([]);

      expect((await send({ message: "a".repeat(FEEDBACK_MAX_CHARS), page: PAGE })).status).toBe(201);
    });

    it("is needed", async () => {
      for (const message of ["", "   \n\t "]) {
        const response = await send({ message, page: PAGE });
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "Say what happened or what you’d change." });
      }
      expect(await saved()).toEqual([]);
    });

    it("is kept as plain text, exactly as typed, and given back as text", async () => {
      const typed = "<script>alert(1)</script> & <b>bold</b>'; drop table feedback; --\n\nSecond line.";
      const response = await send({ message: typed, page: PAGE });
      expect(response.status).toBe(201);
      expect(response.headers.get("Content-Type")).toContain("application/json");
      expect((await response.json()).feedback.message).toBe(typed);
      expect(await saved()).toMatchObject([{ message: typed }]);
    });
  });

  describe("the page", () => {
    it("is an address on this site and nothing else", async () => {
      const wrong = ["", "films", "https://example.com/films", "//example.com", "/\\example.com", "/films one", "/films\nSet-Cookie: a=b", "javascript:alert(1)", `/${"a".repeat(FEEDBACK_PAGE_MAX_CHARS)}`];
      for (const page of wrong) {
        const response = await send({ message: MESSAGE, page });
        expect(response.status, JSON.stringify(page)).toBe(400);
        expect(await response.json()).toEqual(CHECK);
      }
      expect(await saved()).toEqual([]);

      // More were sent above than the limit lets one person send, so the count starts again.
      await sql("delete from rate_limits");
      for (const page of ["/", "/@mara", "/films/tmdb-1398?tab=thoughts&order=newest", `/${"a".repeat(FEEDBACK_PAGE_MAX_CHARS - 1)}`]) {
        expect((await send({ message: MESSAGE, page })).status, page).toBe(201);
      }
    });

    it("is cut by the browser to what the server takes", () => {
      expect(pageOf({ pathname: "/films/tmdb-1398", search: "?tab=thoughts" })).toBe(PAGE);
      expect(pageOf({ pathname: "/films", search: `?q=${"a".repeat(FEEDBACK_PAGE_MAX_CHARS)}` })).toHaveLength(FEEDBACK_PAGE_MAX_CHARS);
    });
  });

  it("refuses anything that is not a message, with one plain line", async () => {
    const wrong: unknown[] = [
      "not json",
      null,
      [],
      {},
      { message: MESSAGE },
      { page: PAGE },
      { message: 7, page: PAGE },
      { message: MESSAGE, page: 7 },
      { message: MESSAGE, kind: "praise", page: PAGE },
      { message: MESSAGE, kind: "", page: PAGE },
      { message: MESSAGE, kind: ["broken"], page: PAGE },
      { message: MESSAGE, page: PAGE, rating: 5 },
    ];
    for (const body of wrong) {
      // These are more than the limit lets one person send, so each starts the count again.
      await sql("delete from rate_limits");
      const response = await send(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await saved()).toEqual([]);
  });

  it("deletes what a person sent when they delete their account", async () => {
    await send({ message: MESSAGE, page: PAGE });
    test.signedInAs = OLGA;
    await send({ message: "A darker page.", page: "/profile" });
    await sql("delete from profiles where id = $1", [MARA]);
    expect(await saved()).toMatchObject([{ user_id: OLGA, message: "A darker page." }]);
  });

  it("gives an honest error when the database does not answer, without the message", async () => {
    const serverLog = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const response = await send({ message: MESSAGE, page: PAGE });
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    expect(body).not.toContain("ECONNREFUSED");
    expect(serverLog).toHaveBeenCalled();
  });

  it("says so on a copy of the site with no database", async () => {
    test.configured = false;
    const response = await send({ message: MESSAGE, page: PAGE });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "This copy has nowhere to keep it yet." });
  });

  describe("at the limit on sending", () => {
    const { seconds } = RATE_LIMITS["feedback-write"];

    it("refuses the next message and saves nothing, whatever was sent, and another person is not held back", async () => {
      await fillLimit(database, "feedback-write", MARA);
      for (const body of [{ message: MESSAGE, page: PAGE }, "not json"]) {
        const response = await send(body);
        expect(response.status).toBe(429);
        const wait = Number(response.headers.get("Retry-After"));
        expect(wait).toBeGreaterThan(0);
        expect(wait).toBeLessThanOrEqual(seconds);
        expect(await response.json()).toEqual({ error: expect.stringMatching(/^That’s too many in a short time\. Try again in \d+ (minutes?|hours?)\.$/) });
      }
      expect(await saved()).toEqual([]);

      test.signedInAs = OLGA;
      expect((await send({ message: MESSAGE, page: PAGE })).status).toBe(201);
    });

    it("lets through as many as the rule says, and stops the next", async () => {
      await fillLimit(database, "feedback-write", MARA, 1);
      expect((await send({ message: MESSAGE, page: PAGE })).status).toBe(201);
      expect((await send({ message: MESSAGE, page: PAGE })).status).toBe(429);
      expect(await saved()).toHaveLength(1);
    });

    it("still asks a person to sign in first, and counts nothing for them", async () => {
      test.signedInAs = null;
      expect((await send({ message: MESSAGE, page: PAGE })).status).toBe(401);
      expect(await sql("select name from rate_limits")).toEqual([]);
    });
  });
});

describe("the page of messages the admins read", () => {
  /** Puts a message straight into the table, sent at `minute` past an hour. */
  const add = (person: string, minute: number, message: string, kind: string | null = null) =>
    sql("insert into feedback (user_id, kind, message, page, created_at) values ($1, $2, $3, '/films', $4)", [
      person,
      kind,
      message,
      new Date(Date.UTC(2026, 11, 24, 9, 0, minute)).toISOString(),
    ]);

  it("is the newest first, each with its sender's username, kind, words, page and moment", async () => {
    await add(MARA, 1, "First.", "broken");
    await add(OLGA, 2, "Second.\nOn two lines.");
    await add(MARA, 3, "Third.", "change");

    const { messages, more } = await feedbackPage(1);
    expect(more).toBe(false);
    expect(messages).toEqual([
      { id: expect.any(String), username: "mara", kind: "change", message: "Third.", page: "/films", createdAt: "2026-12-24T09:00:03.000Z" },
      // Olga has no username yet.
      { id: expect.any(String), username: null, kind: null, message: "Second.\nOn two lines.", page: "/films", createdAt: "2026-12-24T09:00:02.000Z" },
      { id: expect.any(String), username: "mara", kind: "broken", message: "First.", page: "/films", createdAt: "2026-12-24T09:00:01.000Z" },
    ]);
  });

  it(`holds ${ADMIN_FEEDBACK_PAGE_SIZE}, says when there are older ones, and the next page has them`, async () => {
    for (let n = 0; n <= ADMIN_FEEDBACK_PAGE_SIZE; n++) await add(MARA, n, `Message ${n}.`);

    const first = await feedbackPage(1);
    expect(first.messages).toHaveLength(ADMIN_FEEDBACK_PAGE_SIZE);
    expect(first.more).toBe(true);
    expect(first.messages[0].message).toBe(`Message ${ADMIN_FEEDBACK_PAGE_SIZE}.`);

    const second = await feedbackPage(2);
    expect(second).toMatchObject({ messages: [{ message: "Message 0." }], more: false });
    expect(await feedbackPage(3)).toEqual({ messages: [], more: false });
  });
});
