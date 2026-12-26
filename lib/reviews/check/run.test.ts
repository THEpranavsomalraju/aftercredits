import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RATE_LIMITS,
  REVIEW_CHECK_CATCH_UP_MAX,
  REVIEW_CHECK_MODEL,
  REVIEW_CHECK_PERSON_DAILY_MAX,
  REVIEW_CHECK_TRY_AGAIN_MINUTES,
  REVIEW_CHECK_TURN_SECONDS,
  REVIEW_CHECK_WAITING_AT_ONCE,
  REVIEW_CHECK_WAITING_RUN_MS,
} from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { endEveryStretch, fillLimit } from "@/lib/limits/test-limits";
import { askModel, type Asked } from "./ask";
import { REVIEW_CHECK_PROMPT_VERSION } from "./prompt";
import { catchUp, checkAfterSaving, checkOnVisit, checkReviewOf, checkWaitingOf } from "./run";
import { hashOf } from "./saved";

// When the review check runs and what it stores, against a real Postgres with our real migrations in it.
// The model is made up: no test calls the API.

const test = vi.hoisted(() => ({ configured: true, after: [] as (() => unknown)[] }) as { database: TestDatabase | null; configured: boolean; after: (() => unknown)[] });

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => {
    if (!test.database) throw new Error("connect ECONNREFUSED 10.0.0.7:5432");
    return test.database;
  },
}));
// Work for after the answer is kept here, and a test runs it when it wants to.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => unknown) => void test.after.push(work) }));
vi.mock("./ask", async (original) => ({ ...(await original<typeof import("./ask")>()), askModel: vi.fn() }));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const REVIEW = "The trolley ride into the Zone put me in a trance.";
const no = { quote: "", present: false };
/** A model that finds all three in REVIEW, with its own words. */
const ALL_THREE: Asked = {
  answered: true,
  answer: { film: { quote: "the Zone", present: true }, reaction: { quote: "put me in a trance", present: true }, specific: { quote: "The trolley ride", present: true }, not_watched: no },
  tokens: { input: 1700, output: 90 },
};
/** A model that finds nothing, for the tests about which reviews are asked about: with no yes there is no quote to be wrong, so each review is asked about once. */
const NOTHING: Asked = { answered: true, answer: { film: no, reaction: no, specific: no, not_watched: no }, tokens: { input: 1700, output: 40 } };
const asked = vi.mocked(askModel);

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
const checks = () => sql<Record<string, unknown>>("select * from review_checks order by log_id");
const logsNow = () => sql("select * from logs order by id");

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara')", [TESS, MARA]);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  test.database = database;
  test.configured = true;
  test.after = [];
  countAgain();
  vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  asked.mockReset().mockResolvedValue(ALL_THREE);
  await sql("delete from logs");
  await sql("delete from rate_limits");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("a public review", () => {
  it("is sent as its words and the film's title and year, and nothing else", async () => {
    const log = await addLog(1);
    expect(await checkReviewOf(log)).toBe("checked");
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked.mock.calls[0]).toEqual([{ text: REVIEW, filmTitle: "Stalker", filmYear: 1979 }]);
  });

  it("has its answers stored with the prompt's version, the model, the words' hash and each quote", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    expect(await checks()).toEqual([
      expect.objectContaining({
        log_id: log,
        prompt_version: REVIEW_CHECK_PROMPT_VERSION,
        model: REVIEW_CHECK_MODEL,
        text_hash: hashOf(REVIEW),
        status: "checked",
        not_checked_reason: null,
        about_film: true,
        about_film_quote: "the Zone",
        reaction: true,
        reaction_quote: "put me in a trance",
        specific: true,
        specific_quote: "The trolley ride",
        not_watched: false,
        not_watched_quote: null,
        passes: true,
        input_tokens: 1700,
        output_tokens: 90,
      }),
    ]);
  });

  it("does not pass when a yes comes with words that are not in it, and the yes is stored as a no", async () => {
    asked.mockResolvedValue({ ...ALL_THREE, answer: { ...ALL_THREE.answer, reaction: { quote: "I loved every minute", present: true } } } as Asked);
    await checkReviewOf(await addLog(1));
    expect(await checks()).toEqual([expect.objectContaining({ status: "checked", reaction: false, reaction_quote: null, passes: false })]);
  });

  it("is asked once more when a yes came with words that are not in it, and the answers with real quotes are the ones stored", async () => {
    // The model tidied the spelling of what it copied the first time, and copied it as written the second.
    const review = "teh trolley ride put me in a trance";
    const answers = (specific: string): Asked => ({
      answered: true,
      answer: { film: { quote: "put me in a trance", present: true }, reaction: { quote: "put me in a trance", present: true }, specific: { quote: specific, present: true }, not_watched: no },
      tokens: { input: 1700, output: 90 },
    });
    asked.mockResolvedValueOnce(answers("the trolley ride")).mockResolvedValueOnce(answers("teh trolley ride"));
    await checkReviewOf(await addLog(1, { review }));
    expect(asked).toHaveBeenCalledTimes(2);
    expect(await checks()).toEqual([expect.objectContaining({ status: "checked", specific: true, specific_quote: "teh trolley ride", passes: true, input_tokens: 3400, output_tokens: 180 })]);
  });

  it("is asked once more at most, and keeps the first answers when the second are no better or do not come", async () => {
    const madeUp = { ...ALL_THREE, answer: { ...ALL_THREE.answer, reaction: { quote: "I loved every minute", present: true } } } as Asked;
    asked.mockResolvedValue(madeUp);
    await checkReviewOf(await addLog(1));
    expect(asked).toHaveBeenCalledTimes(2);
    expect(await checks()).toEqual([expect.objectContaining({ status: "checked", about_film: true, reaction: false, specific: true, passes: false })]);

    asked.mockReset().mockResolvedValueOnce(madeUp).mockResolvedValueOnce({ answered: false, reason: "timeout", tokens: null });
    await checkReviewOf(await addLog(2));
    expect(asked).toHaveBeenCalledTimes(2);
    expect((await checks())[1]).toEqual(expect.objectContaining({ status: "checked", reaction: false, specific: true, passes: false, input_tokens: 1700 }));
  });

  it("is asked once when every quote is in it", async () => {
    await checkReviewOf(await addLog(1));
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("keeps the flag when it says the film was not watched, and changes nothing about the log or its rating", async () => {
    const review = "Turned it off after the trolley ride. Dull.";
    const log = await addLog(1, { review });
    const before = await logsNow();
    asked.mockResolvedValue({
      answered: true,
      answer: { film: { quote: "it", present: true }, reaction: { quote: "Dull", present: true }, specific: { quote: "the trolley ride", present: true }, not_watched: { quote: "Turned it off", present: true } },
      tokens: { input: 1, output: 1 },
    });
    await checkReviewOf(log);
    expect(await checks()).toEqual([expect.objectContaining({ not_watched: true, not_watched_quote: "Turned it off", passes: true })]);
    expect(await logsNow()).toEqual(before);
  });

  it("has the same hash from the server and from the database", async () => {
    const review = "Amélie — “truly”\n電車のシーン 😭";
    await addLog(1, { review });
    const [{ hash }] = await sql<{ hash: string }>("select encode(sha256(convert_to(review, 'UTF8')), 'hex') as hash from logs");
    expect(hashOf(review)).toBe(hash);
  });
});

describe("words nobody else may read", () => {
  it.each([
    ["a log that is only for its writer", { only_me: true }],
    ["a review kept private", { review_private: true }],
    ["a review an admin removed", { review_removed_at: "2026-12-21T10:00:00Z" }],
    ["a log with no review", { review: "" }],
  ])("are never sent: %s", async (_, columns) => {
    expect(await checkReviewOf(await addLog(1, columns))).toBe("no-review");
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([]);
  });

  it("are never sent for a log that does not exist", async () => {
    expect(await checkReviewOf(id(404))).toBe("no-review");
    expect(asked).not.toHaveBeenCalled();
  });

  it("lose what an earlier check stored, quotes included, once the review is made private", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    expect(await checks()).toHaveLength(1);

    await sql("update logs set review_private = true where id = $1", [log]);
    expect(await checkReviewOf(log)).toBe("no-review");
    expect(await checks()).toEqual([]);
    expect(asked).toHaveBeenCalledTimes(1);
  });
});

describe("asking again", () => {
  it("does not happen while the words and the prompt are the same, whatever else about the log changes", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    await sql("update logs set rating = 2, watched_on = '2026-12-22', spoilers = true where id = $1", [log]);
    expect(await checkReviewOf(log)).toBe("unchanged");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("happens when the words change, and the new answers take the place of the old", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    const edited = "Dull.";
    await sql("update logs set review = $2 where id = $1", [log, edited]);
    asked.mockResolvedValue({ answered: true, answer: { film: no, reaction: { quote: "Dull", present: true }, specific: no, not_watched: no }, tokens: { input: 5, output: 5 } });

    expect(await checkReviewOf(log)).toBe("checked");
    expect(asked).toHaveBeenCalledTimes(2);
    expect(asked.mock.calls[1][0].text).toBe(edited);
    expect(await checks()).toEqual([expect.objectContaining({ text_hash: hashOf(edited), passes: false, specific: false, specific_quote: null })]);
  });

  it("happens when the prompt's version is new", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    await sql("update review_checks set prompt_version = '2026-01-01.1'");
    expect(await checkReviewOf(log)).toBe("checked");
    expect(asked).toHaveBeenCalledTimes(2);
    expect(await checks()).toEqual([expect.objectContaining({ prompt_version: REVIEW_CHECK_PROMPT_VERSION })]);
  });

  it("happens when the model is another one", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    await sql("update review_checks set model = 'an-older-model'");
    expect(await checkReviewOf(log)).toBe("checked");
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("happens after a failure that may pass, and not after a refusal or an answer that ran out of room", async () => {
    const log = await addLog(1);
    asked.mockResolvedValue({ answered: false, reason: "timeout", tokens: null });
    expect(await checkReviewOf(log)).toBe("not-checked");
    asked.mockResolvedValue({ answered: false, reason: "refusal", tokens: { input: 9, output: 0 } });
    expect(await checkReviewOf(log)).toBe("not-checked");
    expect(asked).toHaveBeenCalledTimes(2);

    asked.mockResolvedValue(ALL_THREE);
    expect(await checkReviewOf(log)).toBe("unchanged");
    expect(asked).toHaveBeenCalledTimes(2);
    expect(await checks()).toEqual([expect.objectContaining({ status: "not-checked", not_checked_reason: "refusal" })]);
  });
});

describe("a check that gives no answers", () => {
  it.each(["refusal", "max-tokens", "bad-answer", "timeout", "rate-limited", "api-error"] as const)("leaves the review saved and marks it not checked: %s", async (reason) => {
    const log = await addLog(1);
    const before = await logsNow();
    asked.mockResolvedValue({ answered: false, reason, tokens: null });

    expect(await checkReviewOf(log)).toBe("not-checked");
    expect(await logsNow()).toEqual(before);
    expect(await checks()).toEqual([
      expect.objectContaining({ status: "not-checked", not_checked_reason: reason, passes: null, about_film: null, reaction: null, specific: null, not_watched: null, reaction_quote: null }),
    ]);
  });

  it("never throws when the database fails, and never when asking does", async () => {
    const log = await addLog(1);
    asked.mockRejectedValue(new Error("something nobody expected"));
    expect(await checkReviewOf(log)).toBe("failed");
    test.database = null;
    expect(await checkReviewOf(log)).toBe("failed");
  });

  it("stores nothing when the words changed while the model was reading", async () => {
    const log = await addLog(1);
    asked.mockImplementation(async () => {
      await sql("update logs set review = 'Changed my mind.' where id = $1", [log]);
      return ALL_THREE;
    });
    expect(await checkReviewOf(log)).toBe("changed");
    expect(await checks()).toEqual([]);
  });

  it("stores nothing when the review was made private while the model was reading", async () => {
    const log = await addLog(1);
    asked.mockImplementation(async () => {
      await sql("update logs set only_me = true where id = $1", [log]);
      return ALL_THREE;
    });
    expect(await checkReviewOf(log)).toBe("changed");
    expect(await checks()).toEqual([]);
  });
});

describe("the limits", () => {
  it("stop one person's reviews at the limit: the review is not sent, and is marked not checked", async () => {
    await fillLimit(database, "review-check", TESS);
    const log = await addLog(1);
    const before = await logsNow();
    expect(await checkReviewOf(log)).toBe("not-checked");
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([expect.objectContaining({ status: "not-checked", not_checked_reason: "person-limit" })]);
    expect(await logsNow()).toEqual(before);
  });

  it("let the last one under the limit through", async () => {
    await fillLimit(database, "review-check", TESS, 1);
    expect(await checkReviewOf(await addLog(1))).toBe("checked");
    expect(await checkReviewOf(await addLog(2, { review: "Another one." }))).toBe("not-checked");
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("do not count one person's reviews against another", async () => {
    await fillLimit(database, "review-check", TESS);
    expect(await checkReviewOf(await addLog(1, { user_id: MARA }))).toBe("checked");
  });

  it("stop everyone's at the day's cap", async () => {
    await fillLimit(database, "review-check-all", "everyone");
    expect(await checkReviewOf(await addLog(1))).toBe("not-checked");
    expect(await checkReviewOf(await addLog(2, { user_id: MARA }))).toBe("not-checked");
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([expect.objectContaining({ not_checked_reason: "daily-cap" }), expect.objectContaining({ not_checked_reason: "daily-cap" })]);
  });

  it("count a question only when one is about to be asked", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    await checkReviewOf(log);
    await checkReviewOf(await addLog(2, { only_me: true }));
    expect(await sql("select name, count from rate_limits order by name")).toEqual([
      { name: "review-check", count: 1 },
      { name: "review-check-all", count: 1 },
    ]);
  });

  it("ask again once there is room, for a review a limit held back", async () => {
    await fillLimit(database, "review-check", TESS);
    const log = await addLog(1);
    await checkReviewOf(log);
    await sql("delete from rate_limits");
    expect(await checkReviewOf(log)).toBe("checked");
  });

  it("have room for a person writing by hand, and a cap for the day", () => {
    expect(RATE_LIMITS["review-check"].max).toBeGreaterThanOrEqual(10);
    expect(RATE_LIMITS["review-check-all"].seconds).toBe(24 * 60 * 60);
  });
});

describe("a copy of the server where the check is off", () => {
  it("sends nothing and stores nothing without a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const log = await addLog(1);
    expect(await checkReviewOf(log)).toBe("off");
    checkAfterSaving(log);
    expect(test.after).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([]);
  });

  it("sends nothing without a database", async () => {
    test.configured = false;
    expect(await checkReviewOf(id(1))).toBe("off");
    checkAfterSaving(id(1));
    expect(test.after).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("after a save", () => {
  it("the check waits until the answer has gone, and then asks about the person's waiting reviews", async () => {
    await addLog(1);
    await addLog(2, { user_id: MARA });
    checkAfterSaving(TESS);
    expect(asked).not.toHaveBeenCalled();
    expect(test.after).toHaveLength(1);

    await test.after[0]();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toEqual([expect.objectContaining({ log_id: id(1) })]);
  });

  it("what was stored for a review hidden since is deleted, and the review is not sent", async () => {
    const log = await addLog(1);
    await checkReviewOf(log);
    await sql("update logs set review_private = true where id = $1", [log]);
    checkAfterSaving(TESS);
    await test.after[0]();
    expect(await checks()).toEqual([]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("nothing is left to do on a copy of the server with no key", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    checkAfterSaving(TESS);
    checkOnVisit(TESS);
    expect(test.after).toEqual([]);
  });
});

describe("one person's waiting reviews", () => {
  /** Lets everything that is ready to run, run: the other questions of a set start before this one is answered. */
  const aMoment = () => new Promise((done) => setImmediate(done));
  const turns = () => sql("select key from rate_limits where name = 'review-check-turn'");
  const DONE = { checked: 0, notChecked: 0, skipped: 0, stopped: null };

  it("are the public ones with no answers, and never a private one, a removed one or another person's", async () => {
    asked.mockResolvedValue(NOTHING);
    await addLog(1);
    await addLog(2, { review: "Asked about already." });
    await checkReviewOf(id(2));
    await addLog(3, { review: "Only for me.", only_me: true });
    await addLog(4, { review: "Kept private.", review_private: true });
    await addLog(5, { review: "Taken down.", review_removed_at: "2026-12-21T10:00:00Z" });
    await addLog(6, { review: "" });
    await addLog(7, { review: "Mara's own.", user_id: MARA });
    asked.mockClear();

    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 1 });
    expect(asked.mock.calls).toEqual([[{ text: REVIEW, filmTitle: "Stalker", filmYear: 1979 }]]);
    expect((await checks()).map((row) => row.log_id)).toEqual([id(1), id(2)]);
  });

  it("are asked about a few at a time, however many a file brought, and all of them in the end", async () => {
    const many = REVIEW_CHECK_WAITING_AT_ONCE * 4 + 2;
    for (let n = 1; n <= many; n++) await addLog(n, { review: `Review number ${n}.` });
    let atOnce = 0;
    let most = 0;
    asked.mockImplementation(async () => {
      most = Math.max(most, ++atOnce);
      await aMoment();
      atOnce--;
      return NOTHING;
    });

    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: many });
    expect(most).toBe(REVIEW_CHECK_WAITING_AT_ONCE);
    expect(asked).toHaveBeenCalledTimes(many);
    expect(await checks()).toHaveLength(many);
    // And they are done: a second run asks nothing.
    expect(await checkWaitingOf(TESS)).toEqual(DONE);
    expect(asked).toHaveBeenCalledTimes(many);
  });

  it("are asked about by one run at a time: a second run ends at once, and the first asks about what was saved meanwhile", async () => {
    await addLog(1, { review: "The first." });
    let second: unknown;
    asked.mockImplementationOnce(async () => {
      // A second batch of the same import lands while the first run is asking, and starts a run of its own.
      await addLog(2, { review: "The second." });
      second = await checkWaitingOf(TESS, { saved: true });
      return NOTHING;
    });
    asked.mockResolvedValue(NOTHING);

    expect(await checkWaitingOf(TESS, { saved: true })).toEqual({ ...DONE, checked: 2 });
    expect(second).toEqual({ ...DONE, stopped: "busy" });
    expect(asked.mock.calls.map(([review]) => review.text)).toEqual(["The first.", "The second."]);
    expect(await turns()).toEqual([]);
  });

  it("do not wait on another person's run", async () => {
    await addLog(1);
    await addLog(2, { user_id: MARA });
    let mara: unknown;
    asked.mockImplementationOnce(async () => {
      mara = await checkWaitingOf(MARA);
      return ALL_THREE;
    });
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 1 });
    expect(mara).toEqual({ ...DONE, checked: 1 });
  });

  it("are picked up by the next run when the server stopped half-way: the turn it left ends by itself", async () => {
    for (let n = 1; n <= 3; n++) await addLog(n, { review: `Review number ${n}.` });
    asked.mockResolvedValue(NOTHING);
    // A run that asked about the first review and was then stopped, before it could give its turn back.
    await checkReviewOf(id(1));
    await sql(
      "insert into rate_limits (name, key, count, expires_at) select 'review-check-turn', key, 7, now() + make_interval(secs => $1) from rate_limits where name = 'review-check'",
      [REVIEW_CHECK_TURN_SECONDS],
    );

    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, stopped: "busy" });
    expect(asked).toHaveBeenCalledTimes(1);

    await sql("update rate_limits set expires_at = now() - interval '1 second' where name = 'review-check-turn'");
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 2 });
    expect(await checks()).toHaveLength(3);
    expect(await turns()).toEqual([]);
  });

  it("stop being started after a set time, and the rest are asked about by the next run", async () => {
    const many = REVIEW_CHECK_WAITING_AT_ONCE * 2 + 1;
    for (let n = 1; n <= many; n++) await addLog(n, { review: `Review number ${n}.` });
    let clock = 1_800_000_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    // The first set of answers takes as long as a run may go on.
    asked.mockImplementation(async () => {
      clock += REVIEW_CHECK_WAITING_RUN_MS;
      return NOTHING;
    });

    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: REVIEW_CHECK_WAITING_AT_ONCE, stopped: "time" });
    expect(await checks()).toHaveLength(REVIEW_CHECK_WAITING_AT_ONCE);
    expect(await turns()).toEqual([]);

    asked.mockImplementation(async () => NOTHING);
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: many - REVIEW_CHECK_WAITING_AT_ONCE });
    expect(await checks()).toHaveLength(many);
  });

  it("stop at the person's limit for the day, and go on when there is room again", async () => {
    for (let n = 1; n <= 3; n++) await addLog(n, { review: `Review number ${n}.` });
    asked.mockResolvedValue(NOTHING);
    await fillLimit(database, "review-check", TESS, 1);

    expect(await checkWaitingOf(TESS)).toEqual({ checked: 1, notChecked: 2, skipped: 0, stopped: "limit" });
    expect(asked).toHaveBeenCalledTimes(1);

    // The next day, and after the wait for a review that was held back.
    await sql("delete from rate_limits");
    await sql("update review_checks set checked_at = now() - make_interval(mins => $1) where status = 'not-checked'", [REVIEW_CHECK_TRY_AGAIN_MINUTES + 1]);
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 2 });
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it("stop at the day's cap for everyone", async () => {
    await addLog(1);
    await fillLimit(database, "review-check-all", "everyone");
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, notChecked: 1, stopped: "limit" });
    expect(asked).not.toHaveBeenCalled();
  });

  it("have room in a day for a long file's reviews, and never more than a share of everyone's", () => {
    expect(RATE_LIMITS["review-check"]).toEqual({ max: REVIEW_CHECK_PERSON_DAILY_MAX, seconds: 24 * 60 * 60 });
    expect(REVIEW_CHECK_PERSON_DAILY_MAX).toBeGreaterThanOrEqual(500);
    expect(REVIEW_CHECK_PERSON_DAILY_MAX).toBeLessThan(RATE_LIMITS["review-check-all"].max);
    // A turn outlasts the longest one set of questions can take: two asks, each a try and one more, 20 seconds each.
    expect(REVIEW_CHECK_TURN_SECONDS).toBeGreaterThan(80);
  });

  it("are not asked about again at once when the check gave no answers, and are once some time has passed", async () => {
    await addLog(1);
    asked.mockResolvedValue({ answered: false, reason: "timeout", tokens: null });
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, notChecked: 1 });
    expect(await checkWaitingOf(TESS)).toEqual(DONE);
    expect(asked).toHaveBeenCalledTimes(1);

    await sql("update review_checks set checked_at = now() - make_interval(mins => $1)", [REVIEW_CHECK_TRY_AGAIN_MINUTES + 1]);
    asked.mockResolvedValue(ALL_THREE);
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 1 });
    expect(await checks()).toEqual([expect.objectContaining({ status: "checked", passes: true })]);
  });

  it("are asked about at once when the words changed after a check that gave no answers", async () => {
    const log = await addLog(1);
    asked.mockResolvedValue({ answered: false, reason: "timeout", tokens: null });
    await checkWaitingOf(TESS);
    await sql("update logs set review = 'Written again, with the trolley ride in it.' where id = $1", [log]);
    asked.mockResolvedValue(NOTHING);
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 1 });
  });

  it("are asked about with the new words when they changed while the model was reading", async () => {
    const log = await addLog(1);
    asked.mockImplementationOnce(async () => {
      await sql("update logs set review = 'Rewritten while it was read.' where id = $1", [log]);
      return NOTHING;
    });
    asked.mockResolvedValue(NOTHING);
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, checked: 1, skipped: 1 });
    expect(asked.mock.calls.map(([review]) => review.text)).toEqual([REVIEW, "Rewritten while it was read."]);
    expect(await checks()).toEqual([expect.objectContaining({ text_hash: hashOf("Rewritten while it was read.") })]);
  });

  it("are left as they were, and nothing is thrown, when the database fails", async () => {
    await addLog(1);
    test.database = null;
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, stopped: "failed" });
    expect(asked).not.toHaveBeenCalled();
  });

  it("are not looked at on a copy of the server where the check is off", async () => {
    await addLog(1);
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await checkWaitingOf(TESS)).toEqual({ ...DONE, stopped: "off" });
    expect(await checks()).toEqual([]);
  });

  it("are asked about on a visit, once the answer has gone", async () => {
    await addLog(1);
    checkOnVisit(TESS);
    expect(asked).not.toHaveBeenCalled();
    await test.after[0]();
    expect(await checks()).toEqual([expect.objectContaining({ log_id: id(1), status: "checked" })]);
  });
});

describe("the admins' catch-up", () => {
  it("asks about public reviews with no answers, and never about private ones", async () => {
    await addLog(1);
    await addLog(2, { user_id: MARA });
    await addLog(3, { only_me: true });
    await addLog(4, { review_private: true });
    await addLog(5, { review: "" });

    expect(await catchUp()).toEqual({ checked: 2, notChecked: 0, skipped: 0, atCap: false });
    expect(asked).toHaveBeenCalledTimes(2);
    expect((await checks()).map((row) => row.log_id)).toEqual([id(1), id(2)]);
    expect(await catchUp()).toEqual({ checked: 0, notChecked: 0, skipped: 0, atCap: false });
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("asks again about a review answered under an older prompt, one edited since, and one that failed in a way that may pass", async () => {
    asked.mockResolvedValue(NOTHING);
    await addLog(1);
    await addLog(2);
    await addLog(3);
    await addLog(4);
    await catchUp();
    await sql("update review_checks set prompt_version = 'old' where log_id = $1", [id(1)]);
    await sql("update logs set review = 'New words.' where id = $1", [id(2)]);
    await sql("update review_checks set status = 'not-checked', not_checked_reason = 'timeout', about_film = null, about_film_quote = null, reaction = null, reaction_quote = null, specific = null, specific_quote = null, not_watched = null, passes = null where log_id = $1", [id(3)]);
    asked.mockClear();

    expect(await catchUp()).toMatchObject({ checked: 3 });
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it("deletes what was stored for reviews hidden since, by whatever road", async () => {
    await addLog(1);
    await addLog(2);
    await addLog(3);
    await addLog(4);
    await catchUp();
    await sql("update logs set only_me = true where id = $1", [id(1)]);
    await sql("update logs set review_removed_at = now() where id = $1", [id(2)]);
    await sql("update logs set review = '' where id = $1", [id(3)]);
    asked.mockClear();

    await catchUp();
    expect((await checks()).map((row) => row.log_id)).toEqual([id(4)]);
    expect(asked).not.toHaveBeenCalled();
  });

  it("is not held to the writer's own limit, and is held to the day's cap", async () => {
    await fillLimit(database, "review-check", TESS);
    await addLog(1);
    expect(await catchUp()).toEqual({ checked: 1, notChecked: 0, skipped: 0, atCap: false });

    // At the cap it stops, and the review it did not get to is left as it was: no row, so it keeps its place.
    await fillLimit(database, "review-check-all", "everyone");
    await addLog(2);
    expect(await catchUp()).toEqual({ checked: 0, notChecked: 0, skipped: 0, atCap: true });
    expect(asked).toHaveBeenCalledTimes(1);
    expect((await checks()).map((row) => row.log_id)).toEqual([id(1)]);
  });

  it("asks about the oldest first, and when the day's cap runs out it is the newest that wait", async () => {
    asked.mockResolvedValue(NOTHING);
    // Five public reviews that no save checked, as an import leaves them, put in out of order.
    const made = { 1: "2026-03-01", 2: "2026-01-01", 3: "2026-05-01", 4: "2026-02-01", 5: "2026-04-01" };
    for (const [n, day] of Object.entries(made)) await addLog(Number(n), { review: `Review number ${n}.`, created_at: `${day}T12:00:00Z` });
    await addLog(6, { review: "Nobody may read this.", review_private: true, created_at: "2025-01-01T12:00:00Z" });
    const sent = () => asked.mock.calls.map(([review]) => review.text);

    // Room for three more today.
    await fillLimit(database, "review-check-all", "everyone", 3);
    expect(await catchUp()).toEqual({ checked: 3, notChecked: 0, skipped: 0, atCap: true });
    expect(sent().sort()).toEqual(["Review number 1.", "Review number 2.", "Review number 4."]);
    expect((await checks()).map((row) => row.log_id)).toEqual([id(1), id(2), id(4)]);

    // Still at the cap: nothing is asked, and nothing is written for the two that wait.
    expect(await catchUp()).toEqual({ checked: 0, notChecked: 0, skipped: 0, atCap: true });
    expect(asked).toHaveBeenCalledTimes(3);
    expect(await checks()).toHaveLength(3);

    // The next day they are asked about, the older of the two first.
    await endEveryStretch(database);
    asked.mockClear();
    await fillLimit(database, "review-check-all", "everyone", 1);
    expect(await catchUp()).toEqual({ checked: 1, notChecked: 0, skipped: 0, atCap: true });
    expect(sent()).toEqual(["Review number 5."]);
    await endEveryStretch(database);
    expect(await catchUp()).toEqual({ checked: 1, notChecked: 0, skipped: 0, atCap: false });
    expect(sent()).toEqual(["Review number 5.", "Review number 3."]);
    expect(JSON.stringify(asked.mock.calls)).not.toContain("Nobody may read this.");
  });

  it("asks about a set number at most in one go", async () => {
    asked.mockResolvedValue(NOTHING);
    for (let n = 1; n <= REVIEW_CHECK_CATCH_UP_MAX + 3; n += 1) await addLog(n, { review: `Review number ${n}.` });
    await catchUp();
    expect(asked).toHaveBeenCalledTimes(REVIEW_CHECK_CATCH_UP_MAX);
    await catchUp();
    expect(asked).toHaveBeenCalledTimes(REVIEW_CHECK_CATCH_UP_MAX + 3);
  });
});
