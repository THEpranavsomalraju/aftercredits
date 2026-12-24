import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { countedRatings } from "@/lib/logs/saved";
import { saveOutcome } from "@/lib/reviews/check/saved";
import { answered } from "@/lib/reviews/check/test-checks";
import { myReviewCheckAnswerSchema } from "@/lib/reviews/check/wire";
import { POST as appeal } from "./appeal/route";
import { GET } from "./route";
import { POST as watched } from "./watched/route";

// What a writer is shown about the check of their own review, and the two things they can say back (#44),
// against a real Postgres with our real migrations in it. Only the sign-in is made up, and no model is asked.
// Two people: Tess writes. Mara must get exactly what she would get if Tess's log did not exist.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null }) as { database: TestDatabase | null; configured: boolean; signedInAs: string | null });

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
const REVIEW = "Stalker. Turned it off after twenty minutes, the trolley ride bored me.";
const NOT_FOUND = { status: 404, body: JSON.stringify({ error: "That log wasn’t found." }) };
const IN_THOUGHTS = { film: "Stalker", reaction: "bored me", specific: null };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** Puts a log straight into the table, as Tess: a public review of Stalker unless `columns` says otherwise. */
async function addLog(n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: TESS, film_id: film, watched_on: "2026-12-20", rating: 4, review: REVIEW, ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}

const ROUTES = { read: GET, appeal, watched };
/** Sends one of the three requests about a log, as one person. */
function send(route: keyof typeof ROUTES, logId: string, person: string | null = TESS): Promise<Response> {
  test.signedInAs = person;
  const method = route === "read" ? "GET" : "POST";
  return ROUTES[route](new Request(`http://localhost/api/v1/me/logs/${logId}/review-check`, { method }), { params: Promise.resolve({ id: logId }) });
}
const shown = async (response: Response | Promise<Response>) => myReviewCheckAnswerSchema.parse(await (await response).json());
const answerOf = async (response: Promise<Response>) => ({ status: (await response).status, body: await (await response).clone().text() });
const appeals = () => sql<{ log_id: string; status: string }>("select log_id, status from review_appeals order by log_id");
const watchedRows = () => sql("select log_id from review_watched order by log_id");

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara')", [TESS, MARA]);
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what the writer is shown", () => {
  it("is the tab alone, for a review that has all three", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered({ film: "Stalker", reaction: "bored me", specific: "the trolley ride" }));
    expect(await shown(send("read", log))).toEqual({ check: { sits: "reviews", why: null, appeal: null, notWatched: null }, waiting: false });
  });

  it.each([
    { found: { film: null, reaction: "bored me", specific: "the trolley ride" }, why: "no-film" },
    { found: { film: null, reaction: null, specific: null }, why: "no-film" },
    { found: { film: "Stalker", reaction: null, specific: "the trolley ride" }, why: "no-reaction" },
    { found: { film: "Stalker", reaction: "bored me", specific: null }, why: "no-specific" },
    { found: { film: "Stalker", reaction: null, specific: null }, why: "no-reaction-or-specific" },
  ])("is Thoughts and why, for $found: $why", async ({ found, why }) => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(found));
    expect(await shown(send("read", log))).toEqual({ check: { sits: "thoughts", why, appeal: null, notWatched: null }, waiting: false });
  });

  it("sends none of the words the check quoted for its three questions", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered({ ...IN_THOUGHTS, notWatched: "Turned it off" }));
    const sent = await (await send("read", log)).text();
    expect(JSON.parse(sent)).toEqual({ check: { sits: "thoughts", why: "no-specific", appeal: null, notWatched: "Turned it off" }, waiting: false });
    expect(sent).not.toMatch(/bored me|"Stalker"|found/);
  });

  it("is nothing while the check has not answered, and says answers are coming only where the check runs", async () => {
    const log = await addLog(1);
    expect(await shown(send("read", log))).toEqual({ check: null, waiting: true });
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await shown(send("read", log))).toEqual({ check: null, waiting: false });
  });

  it("is nothing, and nothing is coming, when the check could not read the review", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, { checked: false, reason: "refusal", tokens: null });
    expect(await shown(send("read", log))).toEqual({ check: null, waiting: false });
  });

  it("is nothing for words that changed since the check, until they are checked", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(IN_THOUGHTS));
    await sql("update logs set review = 'Other words now.' where id = $1", [log]);
    expect(await shown(send("read", log))).toEqual({ check: null, waiting: true });
  });

  it.each([{ review_private: true }, { only_me: true }, { review_removed_at: "2026-12-21T00:00:00Z" }])("is nothing for a review nobody else may read: %o", async (columns) => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(IN_THOUGHTS));
    const [column, value] = Object.entries(columns)[0];
    await sql(`update logs set ${column} = $2 where id = $1`, [log, value]);
    expect(await shown(send("read", log))).toEqual({ check: null, waiting: false });
    // And there is nothing to appeal.
    expect((await send("appeal", log)).status).toBe(409);
    expect(await appeals()).toEqual([]);
  });

  it("is never kept by anything between the server and the writer", async () => {
    expect((await send("read", await addLog(1))).headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("another person", () => {
  it("gets, from all three routes, exactly what a log that does not exist gets, and nothing is saved", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered({ ...IN_THOUGHTS, notWatched: "Turned it off" }));

    for (const route of ["read", "appeal", "watched"] as const) {
      const theirs = await answerOf(send(route, log, MARA));
      expect(theirs, route).toEqual(NOT_FOUND);
      expect(theirs, route).toEqual(await answerOf(send(route, id(404), MARA)));
      // None of Tess's words, and none of the check's answers.
      expect(theirs.body).not.toMatch(/Stalker|bored|Turned|thoughts|sits/);
    }
    expect(await appeals()).toEqual([]);
    expect(await watchedRows()).toEqual([]);
    // Tess's rating is still left out: Mara's "I watched it" was not hers to say.
    expect(await countedRatings(film)).toEqual([]);
  });

  it("who is not signed in is refused by all three", async () => {
    const log = await addLog(1);
    for (const route of ["read", "appeal", "watched"] as const) {
      const response = await send(route, log, null);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });

  it("cannot appeal a second log of the same writer through her own log", async () => {
    // Mara's own log sits in Reviews. Her appeal is about it, and never about Tess's.
    const [hers, tesss] = [await addLog(1, { user_id: MARA }), await addLog(2)];
    await saveOutcome(hers, REVIEW, answered());
    await saveOutcome(tesss, REVIEW, answered(IN_THOUGHTS));
    expect((await send("appeal", hers, MARA)).status).toBe(409);
    expect(await appeals()).toEqual([]);
  });
});

describe("“This is a review”", () => {
  it("records an appeal for a person to decide, and moves nothing by itself", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(IN_THOUGHTS));
    expect(await shown(send("appeal", log))).toEqual({ check: { sits: "thoughts", why: "no-specific", appeal: "asked", notWatched: null }, waiting: false });
    expect(await appeals()).toEqual([{ log_id: log, status: "open" }]);
    expect(await shown(send("read", log))).toMatchObject({ check: { sits: "thoughts", appeal: "asked" } });
  });

  it("is once for the same words: a second press saves nothing, also after a person decided", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(IN_THOUGHTS));
    await send("appeal", log);
    const [{ asked_at: first }] = await sql<{ asked_at: string }>("select asked_at::text from review_appeals");
    expect(await shown(send("appeal", log))).toMatchObject({ check: { appeal: "asked" } });
    expect(await sql("select asked_at::text from review_appeals")).toEqual([{ asked_at: first }]);

    await sql("update review_appeals set status = 'kept', decided_at = now()");
    expect(await shown(send("appeal", log))).toMatchObject({ check: { sits: "thoughts", appeal: "kept" } });
    expect(await appeals()).toEqual([{ log_id: log, status: "kept" }]);
  });

  it("may be pressed once more for new words, and what was decided about the old ones no longer shows", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(IN_THOUGHTS));
    await send("appeal", log);
    await sql("update review_appeals set status = 'kept', decided_at = now()");

    const newWords = "Stalker bored me again.";
    await sql("update logs set review = $2 where id = $1", [log, newWords]);
    await saveOutcome(log, newWords, answered(IN_THOUGHTS));
    expect(await shown(send("read", log))).toMatchObject({ check: { sits: "thoughts", appeal: null } });
    expect(await shown(send("appeal", log))).toMatchObject({ check: { appeal: "asked" } });
    expect(await appeals()).toEqual([{ log_id: log, status: "open" }]);
  });

  it("is refused for a review that sits in Reviews, and for one with no answers", async () => {
    const [passes, waiting] = [await addLog(1), await addLog(2)];
    await saveOutcome(passes, REVIEW, answered());
    for (const log of [passes, waiting]) {
      const response = await send("appeal", log);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: "This isn’t in Thoughts. Reload the page." });
    }
    expect(await appeals()).toEqual([]);
  });

  it("shows what a person decided", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered(IN_THOUGHTS));
    await send("appeal", log);
    await sql("update review_appeals set status = 'moved', decided_at = now()");
    expect(await shown(send("read", log))).toEqual({ check: { sits: "reviews", why: null, appeal: "moved", notWatched: null }, waiting: false });
  });

  it("stops at the limit for writes", async () => {
    await fillLimit(database, "logs-write", TESS);
    expect((await send("appeal", await addLog(1))).status).toBe(429);
    expect((await send("watched", id(1))).status).toBe(429);
    expect(RATE_LIMITS["logs-write"].max).toBeGreaterThan(0);
  });
});

describe("“I watched it”", () => {
  it("is offered with the writer's own words while the rating is left out, and wins at once", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered({ notWatched: "Turned it off after twenty minutes" }));
    expect(await shown(send("read", log))).toMatchObject({ check: { sits: "reviews", notWatched: "Turned it off after twenty minutes" } });
    expect(await countedRatings(film)).toEqual([]);

    expect(await shown(send("watched", log))).toMatchObject({ check: { sits: "reviews", notWatched: null } });
    expect(await watchedRows()).toEqual([{ log_id: log }]);
    expect(await countedRatings(film)).toMatchObject([{ userId: TESS, rating: 4 }]);
    // Pressed again, it is still one row.
    await send("watched", log);
    expect(await watchedRows()).toHaveLength(1);
  });

  it("saves nothing where the check read no such thing", async () => {
    const log = await addLog(1);
    await saveOutcome(log, REVIEW, answered());
    expect((await send("watched", log)).status).toBe(200);
    expect((await send("watched", await addLog(2))).status).toBe(200);
    expect(await watchedRows()).toEqual([]);
  });

  it("is not offered for a viewing with no rating in the score anyway", async () => {
    const [unrated, stopped] = [await addLog(1, { rating: null, did_not_finish: true }), await addLog(2, { did_not_finish: true })];
    for (const log of [unrated, stopped]) {
      await saveOutcome(log, REVIEW, answered({ notWatched: "Turned it off" }));
      expect(await shown(send("read", log))).toMatchObject({ check: { notWatched: null } });
    }
  });
});

describe("when something is wrong", () => {
  it("answers a log id that is not one with a 400, and a copy with no database with a 503", async () => {
    expect((await send("read", "not-an-id")).status).toBe(400);
    test.configured = false;
    for (const route of ["read", "appeal", "watched"] as const) {
      const response = await send(route, id(1));
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Reviews aren’t checked on this copy." });
    }
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const response = await send("read", id(1));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("ECONNREFUSED");
  });
});
