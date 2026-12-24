import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as filmReviews } from "@/app/api/v1/films/[filmId]/reviews/route";
import { ADMIN_REVIEW_APPEALS_PAGE_SIZE } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { askModel, type Asked } from "@/lib/reviews/check/ask";
import { appealMyReview, myReviewCheck } from "@/lib/reviews/check/mine";
import { catchUp } from "@/lib/reviews/check/run";
import { saveOutcome } from "@/lib/reviews/check/saved";
import { answered } from "@/lib/reviews/check/test-checks";
import { adminReviewAppealsAnswerSchema, appealRuledAnswerSchema, overturnedCasesAnswerSchema } from "@/lib/reviews/check/wire";
import { reviewsAnswerSchema } from "@/lib/reviews/wire";
import { POST as rule } from "./[id]/route";
import { GET as cases } from "./cases/route";
import { GET } from "./route";

// Appeals as the admins read and decide them (#44), against a real Postgres with our real migrations in it. The
// sign-in and the model are made up. Ada is the admin. Tess writes, and Mara reads.

const test = vi.hoisted(() => ({ signedInAs: null as string | null }) as { database: TestDatabase; signedInAs: string | null });

vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), databaseConfigured: () => true, getDatabase: () => test.database }));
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
const MARA = "22222222-2222-4222-8222-222222222222";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const REVIEW = "Stalker. The trolley ride. Yes.";
const IN_THOUGHTS = { film: "Stalker", reaction: null, specific: "The trolley ride" };
/** What Next throws for notFound(), which it answers with a 404. */
const NO_SUCH_ROUTE = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
const asked = vi.mocked(askModel);
/** A model that says again what the first check said: no reaction. */
const NO_REACTION: Asked = {
  answered: true,
  answer: { film: { quote: "Stalker", present: true }, reaction: { quote: "", present: false }, specific: { quote: "The trolley ride", present: true }, not_watched: { quote: "", present: false } },
  tokens: { input: 1700, output: 90 },
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** A public review of Stalker by Tess that the check put in Thoughts and that she appealed. */
async function addAppeal(n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: TESS, film_id: film, watched_on: "2026-12-20", rating: 4, review: REVIEW, ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  await saveOutcome(id(n), String(row.review), answered(IN_THOUGHTS));
  expect(await appealMyReview(String(row.user_id), id(n))).toMatchObject({ check: { appeal: "asked" } });
  return id(n);
}

const open = async () => adminReviewAppealsAnswerSchema.parse(await (await GET()).json());
const decide = (logId: string, body: unknown = { ruling: "moved" }) =>
  rule(new Request(`http://localhost/api/v1/admin/review-appeals/${logId}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: logId }) });
/** The ids in one tab of Stalker's reviews, as Mara reads them. */
async function tab(which: "reviews" | "thoughts"): Promise<string[]> {
  const before = test.signedInAs;
  test.signedInAs = MARA;
  const response = await filmReviews(new Request(`http://localhost/api/v1/films/tmdb-1398/reviews?tab=${which}`), { params: Promise.resolve({ filmId: "tmdb-1398" }) });
  test.signedInAs = before;
  return reviewsAnswerSchema.parse(await response.json()).reviews.map((review) => review.id);
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, ADA]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, signedInAs: ADA });
  vi.stubEnv("ADMIN_USER_IDS", ADA);
  vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
  vi.spyOn(console, "info").mockImplementation(() => {});
  countAgain();
  asked.mockReset().mockResolvedValue(NO_REACTION);
  await sql("delete from rate_limits");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara'), ($3, 'ada')", [TESS, MARA, ADA]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("who may read and decide appeals", () => {
  it.each([
    ["the writer herself", () => void (test.signedInAs = TESS)],
    ["another signed-in person", () => void (test.signedInAs = MARA)],
    ["a person who is not signed in", () => void (test.signedInAs = null)],
    ["anyone, when ADMIN_USER_IDS is empty", () => vi.stubEnv("ADMIN_USER_IDS", "")],
  ])("%s gets a 404 from all three routes, and nothing is decided", async (_, become) => {
    const log = await addAppeal(1);
    become();
    await expect(GET()).rejects.toMatchObject(NO_SUCH_ROUTE);
    await expect(decide(log)).rejects.toMatchObject(NO_SUCH_ROUTE);
    await expect(cases()).rejects.toMatchObject(NO_SUCH_ROUTE);
    expect(await sql("select status from review_appeals")).toEqual([{ status: "open" }]);
    expect(await tab("thoughts")).toEqual([log]);
  });

  it("an admin over the admins' limit gets a 429", async () => {
    await fillLimit(database, "admin", ADA);
    expect((await GET()).status).toBe(429);
    expect((await decide(id(1))).status).toBe(429);
    expect((await cases()).status).toBe(429);
  });

  it("is never kept by anything between the server and the admin", async () => {
    expect((await GET()).headers.get("Cache-Control")).toBe("private, no-store");
    expect((await cases()).headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("the open appeals", () => {
  it("come oldest first, each with the text, the film, the writer and what the check found", async () => {
    await addAppeal(2);
    await addAppeal(1, { review: "Stalker. The dog. Fine." });
    await sql("update review_appeals set asked_at = '2026-12-01T10:00:00Z' where log_id = $1", [id(1)]);

    const { appeals, more } = await open();
    expect(more).toBe(false);
    expect(appeals.map((appeal) => appeal.logId)).toEqual([id(1), id(2)]);
    expect(appeals[1]).toEqual({
      logId: id(2),
      askedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      film: { id: "tmdb-1398", title: "Stalker", year: 1979 },
      writer: { username: "tess" },
      text: REVIEW,
      found: IN_THOUGHTS,
    });
  });

  it("never give out words that were edited, made private or removed since the writer asked", async () => {
    await addAppeal(1);
    await addAppeal(2);
    await addAppeal(3);
    await addAppeal(4);
    await sql("update logs set review = 'Rewritten since.' where id = $1", [id(1)]);
    await sql("update logs set review_private = true where id = $1", [id(2)]);
    await sql("update logs set review_removed_at = now() where id = $1", [id(3)]);

    const answer = await (await GET()).text();
    expect(adminReviewAppealsAnswerSchema.parse(JSON.parse(answer)).appeals.map((appeal) => appeal.logId)).toEqual([id(4)]);
    expect(answer).not.toContain("Rewritten since.");
    // And none of them can be ruled on.
    for (const log of [id(1), id(2), id(3)]) expect((await decide(log)).status).toBe(404);
  });

  it("are read a page at a time", async () => {
    for (let n = 1; n <= ADMIN_REVIEW_APPEALS_PAGE_SIZE + 1; n += 1) await addAppeal(n);
    const { appeals, more } = await open();
    expect(appeals).toHaveLength(ADMIN_REVIEW_APPEALS_PAGE_SIZE);
    expect(more).toBe(true);
  });
});

describe("a ruling", () => {
  it("that moves the text puts it in Reviews, tells its writer, and is written down with the admin's id", async () => {
    const log = await addAppeal(1);
    expect(await tab("thoughts")).toEqual([log]);

    const response = await decide(log, { ruling: "moved" });
    expect(response.status).toBe(200);
    expect(appealRuledAnswerSchema.parse(await response.json()).appeal).toMatchObject({ logId: log, status: "moved" });
    expect(await tab("reviews")).toEqual([log]);
    expect(await tab("thoughts")).toEqual([]);
    expect(await myReviewCheck(TESS, log)).toMatchObject({ check: { sits: "reviews", appeal: "moved" } });
    expect((await open()).appeals).toEqual([]);
    const written = vi.mocked(console.info).mock.calls.at(-1)?.[1];
    expect(written).toContain(`"admin":"${ADA}"`);
    expect(written).toContain(`"action":"rule-on-appeal"`);
    // Ids only: never the review's words.
    expect(written).not.toContain("trolley");
  });

  it("that keeps the text leaves it in Thoughts, and tells its writer", async () => {
    const log = await addAppeal(1);
    expect((await decide(log, { ruling: "kept" })).status).toBe(200);
    expect(await tab("thoughts")).toEqual([log]);
    expect(await myReviewCheck(TESS, log)).toMatchObject({ check: { sits: "thoughts", appeal: "kept" } });
    expect((await open()).appeals).toEqual([]);
  });

  it("is made once: an appeal already decided, and a log with none, are not found", async () => {
    const log = await addAppeal(1);
    await decide(log, { ruling: "kept" });
    for (const again of [log, id(404)]) {
      const response = await decide(again, { ruling: "moved" });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "That appeal wasn’t found." });
    }
    expect(await sql("select status from review_appeals")).toEqual([{ status: "kept" }]);
  });

  it("is refused when it is neither of the two, and changes nothing", async () => {
    const log = await addAppeal(1);
    for (const body of [{ ruling: "open" }, { ruling: "removed" }, {}, null]) expect((await decide(log, body)).status).toBe(400);
    expect((await decide("not-an-id")).status).toBe(400);
    expect(await sql("select status from review_appeals")).toEqual([{ status: "open" }]);
  });
});

describe("a text a person moved to Reviews", () => {
  it("stays there when the same words are checked again and the check says Thoughts again", async () => {
    const log = await addAppeal(1);
    await decide(log);
    // A new prompt: the catch-up asks about the same words again, and the model has not changed its mind.
    await sql("update review_checks set prompt_version = 'an-older-one'");
    expect(await catchUp()).toMatchObject({ checked: 1 });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await sql("select passes, prompt_version <> 'an-older-one' as fresh from review_checks")).toEqual([{ passes: false, fresh: true }]);

    expect(await tab("reviews")).toEqual([log]);
    expect(await tab("thoughts")).toEqual([]);
    expect(await myReviewCheck(TESS, log)).toMatchObject({ check: { sits: "reviews", appeal: "moved" } });
  });

  it("is checked afresh once its words change: the ruling was about the old ones", async () => {
    const log = await addAppeal(1);
    await decide(log);
    const newWords = "Stalker. The dog. Yes.";
    await sql("update logs set review = $2 where id = $1", [log, newWords]);
    // Waiting for the check, it sits in Reviews like any review with no answers.
    expect(await tab("reviews")).toEqual([log]);
    await saveOutcome(log, newWords, answered(IN_THOUGHTS));

    expect(await tab("thoughts")).toEqual([log]);
    expect(await myReviewCheck(TESS, log)).toMatchObject({ check: { sits: "thoughts", appeal: null } });
  });
});

describe("the rulings that overturned the check", () => {
  it("are given as test cases in the labelled set's shape: only texts a person moved, with all three true", async () => {
    const [moved, kept] = [await addAppeal(1), await addAppeal(2, { review: "Stalker. Fine." })];
    await addAppeal(3, { review: "Still waiting." });
    await decide(moved, { ruling: "moved" });
    await decide(kept, { ruling: "kept" });

    const answer = overturnedCasesAnswerSchema.parse(await (await cases()).json());
    expect(answer.about).toContain("never commit");
    expect(answer.reviews).toEqual([
      { id: `overturned-${moved}`, category: "overturned", film: "Stalker", year: 1979, text: REVIEW, labels: { film: true, reaction: true, specific: true, not_watched: false } },
    ]);
  });

  it("leave out a text whose words are no longer there to read", async () => {
    const [edited, hidden] = [await addAppeal(1), await addAppeal(2)];
    await decide(edited);
    await decide(hidden);
    await sql("update logs set review = 'Rewritten since.' where id = $1", [edited]);
    await sql("update logs set review_private = true where id = $1", [hidden]);
    expect(overturnedCasesAnswerSchema.parse(await (await cases()).json()).reviews).toEqual([]);
  });
});
