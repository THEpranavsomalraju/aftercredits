import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_REVIEW_CHECKS_PAGE_SIZE, RATE_LIMITS, REVIEW_CHECK_MODEL } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { askModel, type Asked } from "@/lib/reviews/check/ask";
import { REVIEW_CHECK_PROMPT_VERSION } from "@/lib/reviews/check/prompt";
import { checkReviewOf } from "@/lib/reviews/check/run";
import { adminReviewChecksAnswerSchema, reviewChecksRunAnswerSchema } from "@/lib/reviews/check/wire";
import { GET } from "./route";
import { POST as run } from "./run/route";

// The admins' view of the review check, against a real Postgres with our real migrations in it. The sign-in and
// the model are made up. Ada is the admin. Tess writes, and may not know these routes are here.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null }) as { database: TestDatabase | null; configured: boolean; signedInAs: string | null });

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
// The admin routes wait for a real request before they do anything. A test has none.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));
vi.mock("@/lib/reviews/check/ask", async (original) => ({ ...(await original<typeof import("@/lib/reviews/check/ask")>()), askModel: vi.fn() }));

const TESS = "11111111-1111-4111-8111-111111111111";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REVIEW = "The trolley ride into the Zone put me in a trance.";
const no = { quote: "", present: false };
const ALL_THREE: Asked = {
  answered: true,
  answer: { film: { quote: "the Zone", present: true }, reaction: { quote: "put me in a trance", present: true }, specific: { quote: "The trolley ride", present: true }, not_watched: no },
  tokens: { input: 1700, output: 90 },
};
const asked = vi.mocked(askModel);
/** What Next throws for notFound(), which it answers with a 404. */
const NO_SUCH_ROUTE = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

async function addLog(n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: TESS, film_id: film, watched_on: "2026-12-20", rating: 4, review: REVIEW, ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}
const read = async () => adminReviewChecksAnswerSchema.parse(await (await GET()).json());

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, ADA]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: ADA });
  vi.stubEnv("ADMIN_USER_IDS", ADA);
  vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
  vi.spyOn(console, "info").mockImplementation(() => {});
  countAgain();
  asked.mockReset().mockResolvedValue(ALL_THREE);
  await sql("delete from rate_limits");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'ada')", [TESS, ADA]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("who may read the checks", () => {
  it.each([
    ["a signed-in person who is not an admin", () => void (test.signedInAs = TESS)],
    ["a person who is not signed in", () => void (test.signedInAs = null)],
    ["anyone, when ADMIN_USER_IDS is empty", () => vi.stubEnv("ADMIN_USER_IDS", "")],
  ])("%s gets a 404 from both routes, and nothing is asked", async (_, become) => {
    await addLog(1);
    become();
    await expect(GET()).rejects.toMatchObject(NO_SUCH_ROUTE);
    await expect(run()).rejects.toMatchObject(NO_SUCH_ROUTE);
    expect(asked).not.toHaveBeenCalled();
    expect(await sql("select * from review_checks")).toEqual([]);
  });

  it("an admin over the admins' limit gets a 429", async () => {
    await fillLimit(database, "admin", ADA);
    expect((await GET()).status).toBe(429);
    expect((await run()).status).toBe(429);
    expect(RATE_LIMITS.admin.max).toBeGreaterThan(0);
  });

  it("is never kept by anything between the server and the admin", async () => {
    expect((await GET()).headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("what an admin reads", () => {
  it("is each check with the review's words, the film, the writer, the answers and their quotes", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);

    const answer = await read();
    expect(answer).toMatchObject({ on: true, promptVersion: REVIEW_CHECK_PROMPT_VERSION, model: REVIEW_CHECK_MODEL, more: false });
    expect(answer.checks).toEqual([
      {
        logId: log,
        checkedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        promptVersion: REVIEW_CHECK_PROMPT_VERSION,
        model: REVIEW_CHECK_MODEL,
        current: true,
        film: { title: "Stalker", year: 1979 },
        writer: { id: TESS, username: "tess" },
        text: REVIEW,
        status: "checked",
        notCheckedReason: null,
        answers: {
          aboutFilm: { present: true, quote: "the Zone" },
          reaction: { present: true, quote: "put me in a trance" },
          specific: { present: true, quote: "The trolley ride" },
          notWatched: { present: false, quote: null },
          passes: true,
        },
        tokens: { input: 1700, output: 90 },
      },
    ]);
  });

  it("counts what was found, what was not checked and why, and what still waits", async () => {
    await checkReviewOf(await addLog(1));
    asked.mockResolvedValue({ answered: true, answer: { film: { quote: "it", present: true }, reaction: no, specific: no, not_watched: { quote: "Turned it off", present: true } }, tokens: { input: 1, output: 1 } });
    await checkReviewOf(await addLog(2, { review: "Turned it off." }));
    asked.mockResolvedValue({ answered: false, reason: "timeout", tokens: null });
    await checkReviewOf(await addLog(3, { review: "Third." }));
    asked.mockResolvedValue({ answered: false, reason: "refusal", tokens: null });
    await checkReviewOf(await addLog(4, { review: "Fourth." }));
    await addLog(5, { review: "Never asked about." });
    await addLog(6, { review: "Private.", only_me: true });

    expect((await read()).counts).toEqual({
      checked: 2,
      notChecked: 2,
      passes: 1,
      aboutFilm: 2,
      reaction: 1,
      specific: 1,
      notWatched: 1,
      notCheckedBy: { timeout: 1, refusal: 1 },
      // The one never asked about, and the one that timed out. The refusal would get the same again, and the private one is never sent.
      waiting: 2,
    });
  });

  it("says when a check is about older words", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    await sql("update logs set review = 'New words.' where id = $1", [log]);
    const [check] = (await read()).checks;
    expect(check).toMatchObject({ current: false, text: "New words." });
  });

  it("never holds the words or the quotes of a review nobody else may read now", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    // Made private behind the check's back, so the row is still there. The save that does this deletes the row.
    for (const hidden of ["only_me = true", "review_private = true", "review_removed_at = now()"]) {
      await sql(`update logs set only_me = false, review_private = false, review_removed_at = null where id = $1`, [log]);
      await sql(`update logs set ${hidden} where id = $1`, [log]);
      const answer = await (await GET()).text();
      expect(answer, hidden).not.toContain("trolley");
      expect(answer, hidden).not.toContain("trance");
      expect(answer, hidden).not.toContain("the Zone");
      expect(JSON.parse(answer).checks[0], hidden).toMatchObject({ text: null, answers: { reaction: { present: true, quote: null }, passes: true } });
    }
  });

  it("is the newest first, a page at most, and says when there are more", async () => {
    for (let n = 1; n <= ADMIN_REVIEW_CHECKS_PAGE_SIZE + 1; n += 1) {
      await addLog(n, { review: `Review number ${n}.` });
      await sql(
        `insert into review_checks (log_id, prompt_version, model, text_hash, status, not_checked_reason, checked_at)
         values ($1, 'v', 'm', repeat('a', 64), 'not-checked', 'timeout', now() - make_interval(mins => $2))`,
        [id(n), n],
      );
    }
    const answer = await read();
    expect(answer.checks).toHaveLength(ADMIN_REVIEW_CHECKS_PAGE_SIZE);
    expect(answer.checks[0].logId).toBe(id(1));
    expect(answer.more).toBe(true);
  });

  it("says the check is off on a copy with no key, and still shows what is stored", async () => {
    await checkReviewOf(await addLog(1));
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await read()).toMatchObject({ on: false, checks: [{ logId: id(1) }] });
  });

  it("is a 503 with no database", async () => {
    test.configured = false;
    expect((await GET()).status).toBe(503);
  });
});

describe("catching up", () => {
  it("asks about the public reviews that wait, answers with what came of them, and writes down that an admin did it", async () => {
    await addLog(1);
    await addLog(2, { review: "Second." });
    await addLog(3, { review: "Private.", review_private: true });
    // Each of these is asked once: an answer whose quotes are not in the review would be asked a second time.
    asked.mockResolvedValue({ answered: true, answer: { film: no, reaction: no, specific: no, not_watched: no }, tokens: { input: 1, output: 1 } });

    const answer = reviewChecksRunAnswerSchema.parse(await (await run()).json());
    expect(answer).toEqual({ run: { checked: 2, notChecked: 0, skipped: 0, atCap: false }, waiting: 0 });
    expect(asked).toHaveBeenCalledTimes(2);
    expect(vi.mocked(console.info).mock.calls.at(-1)?.[1]).toContain(`"admin":"${ADA}","action":"run-review-checks","checked":2`);
  });

  it("does nothing, and says why, on a copy with no key", async () => {
    await addLog(1);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const answer = await run();
    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({ error: "The review check is off on this copy. It has no ANTHROPIC_API_KEY." });
    expect(asked).not.toHaveBeenCalled();
  });
});
