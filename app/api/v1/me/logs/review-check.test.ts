import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { SIGNED_IN_AS_HEADER } from "@/lib/logs/wire";
import { askModel, type Asked } from "@/lib/reviews/check/ask";
import { PATCH } from "./[id]/route";
import { POST as batch } from "./batch/route";
import { GET, POST } from "./route";

// The review check as the routes that save a log start it (#44): after the save, never in its way.
// A real Postgres with our real migrations in it. The sign-in and the model are made up: no test calls the API.

const test = vi.hoisted(() => ({ signedInAs: null as string | null, after: [] as (() => unknown)[] }) as { database: TestDatabase | null; signedInAs: string | null; after: (() => unknown)[] });

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => true,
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
// Work for after the answer is kept here. A test runs it when it wants to, as Next does once the answer has gone.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (work: () => unknown) => void test.after.push(work) }));
// No poster is fetched here.
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => null }));
vi.mock("@/lib/reviews/check/ask", async (original) => ({ ...(await original<typeof import("@/lib/reviews/check/ask")>()), askModel: vi.fn() }));

const TESS = "11111111-1111-4111-8111-111111111111";
const LOGS = "http://localhost/api/v1/me/logs";
const REVIEW = "The trolley ride into the Zone put me in a trance.";
const no = { quote: "", present: false };
const ALL_THREE: Asked = {
  answered: true,
  answer: { film: { quote: "the Zone", present: true }, reaction: { quote: "put me in a trance", present: true }, specific: { quote: "The trolley ride", present: true }, not_watched: no },
  tokens: { input: 1700, output: 90 },
};
const asked = vi.mocked(askModel);

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const log = (n: number, more: Record<string, unknown> = {}) => ({ id: id(n), tmdbId: 1398, watchedOn: "2026-12-20", rating: 4, text: REVIEW, ...more });
const write = (method: string, body: unknown): RequestInit => ({ method, headers: { [SIGNED_IN_AS_HEADER]: TESS }, body: JSON.stringify(body) });
const add = (body: unknown) => POST(new Request(LOGS, write("POST", body)));
const change = (logId: string, body: unknown) => PATCH(new Request(`${LOGS}/${logId}`, write("PATCH", body)), { params: Promise.resolve({ id: logId }) });

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;
const checks = () => sql("select log_id, status, passes, not_checked_reason from review_checks order by log_id");
/** Runs what the routes left for after their answers, as Next does. */
async function afterTheAnswer(): Promise<void> {
  for (const work of test.after.splice(0)) await work();
}

beforeAll(async () => {
  database = await testDatabase();
  await addAccount(database, TESS);
  await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, signedInAs: TESS, after: [] });
  countAgain();
  vi.stubEnv("ANTHROPIC_API_KEY", "a-made-up-key");
  asked.mockReset().mockResolvedValue(ALL_THREE);
  await sql("delete from profiles");
  await sql("delete from rate_limits");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("publishing a review", () => {
  it("answers with the saved log before the model is asked anything, and the check runs afterwards", async () => {
    const answer = await add(log(1));
    expect(answer.status).toBe(201);
    expect((await answer.json()).log.text).toBe(REVIEW);
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([]);

    await afterTheAnswer();
    expect(asked.mock.calls).toEqual([[{ text: REVIEW, filmTitle: "Stalker", filmYear: 1979 }]]);
    expect(await checks()).toEqual([{ log_id: id(1), status: "checked", passes: true, not_checked_reason: null }]);
  });

  it("answers the same whatever the check found: nothing about it is in the answer", async () => {
    const passed = await (await add(log(1))).json();
    await afterTheAnswer();
    asked.mockResolvedValue({ answered: true, answer: { film: no, reaction: no, specific: no, not_watched: no }, tokens: { input: 1, output: 1 } });
    const failed = await (await add(log(2))).json();
    await afterTheAnswer();
    expect(await checks()).toEqual([expect.objectContaining({ passes: true }), expect.objectContaining({ passes: false })]);
    expect(Object.keys(failed.log)).toEqual(Object.keys(passed.log));
    expect(JSON.stringify([passed, failed])).not.toMatch(/passes|check|trolley ride"|quote/i);
  });

  it("saves the review when the model never answers", async () => {
    asked.mockReturnValue(new Promise(() => {}));
    const answer = await add(log(1));
    expect(answer.status).toBe(201);
    // The check is left running, as it would be on a server. The log is in the database either way.
    void test.after[0]();
    expect(await sql("select review from logs")).toEqual([{ review: REVIEW }]);
  });

  it.each(["timeout", "api-error", "refusal", "max-tokens"] as const)("saves the review and marks it not checked when the check gives no answers: %s", async (reason) => {
    asked.mockResolvedValue({ answered: false, reason, tokens: null });
    expect((await add(log(1))).status).toBe(201);
    await afterTheAnswer();
    expect(await sql("select review from logs")).toEqual([{ review: REVIEW }]);
    expect(await checks()).toEqual([{ log_id: id(1), status: "not-checked", passes: null, not_checked_reason: reason }]);
  });

  it("saves the review when the check itself breaks", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    asked.mockRejectedValue(new Error("something nobody expected"));
    expect((await add(log(1))).status).toBe(201);
    await expect(afterTheAnswer()).resolves.toBeUndefined();
    expect(await sql("select review from logs")).toEqual([{ review: REVIEW }]);
  });

  it.each([
    ["a log that is only for its writer", { onlyMe: true }],
    ["a review kept private", { unpublished: true }],
    ["a log with no review", { text: "" }],
  ])("never sends %s", async (_, more) => {
    expect((await add(log(1, more))).status).toBe(201);
    await afterTheAnswer();
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([]);
  });

  it("starts no check for a log that was not saved", async () => {
    expect((await add(log(1, { rating: 99 }))).status).toBe(400);
    expect((await add(log(1, { tmdbId: 999_999 }))).status).not.toBe(201);
    expect(test.after).toEqual([]);
  });

  it("starts no check on a copy of the server with no key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect((await add(log(1))).status).toBe(201);
    expect(test.after).toEqual([]);
  });
});

describe("editing a review", () => {
  it("asks again when the words change, and not when only something else does", async () => {
    await add(log(1));
    await afterTheAnswer();

    expect((await change(id(1), { rating: 2 })).status).toBe(200);
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);

    // "Dull." holds none of the quotes the first answer gave, and such an answer would be asked a second time.
    asked.mockResolvedValue({ answered: true, answer: { film: no, reaction: no, specific: no, not_watched: no }, tokens: { input: 1, output: 1 } });
    expect((await change(id(1), { text: "Dull." })).status).toBe(200);
    expect(asked).toHaveBeenCalledTimes(1);
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(2);
    expect(asked.mock.calls[1][0]).toEqual({ text: "Dull.", filmTitle: "Stalker", filmYear: 1979 });
  });

  it("leaves nothing to do after a change of rating, date or details, or of words to the same words", async () => {
    await add(log(1));
    await afterTheAnswer();

    for (const body of [{ rating: 2 }, { watchedOn: "2026-12-19" }, { detailsLine: "at home" }, { didNotFinish: true }, { spoilers: true }, { text: REVIEW }, { text: `  ${REVIEW}  `, rating: 3 }]) {
      expect((await change(id(1), body)).status).toBe(200);
      // Not even a look at the database is left for after the answer.
      expect(test.after).toEqual([]);
    }
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toEqual([{ log_id: id(1), status: "checked", passes: true, not_checked_reason: null }]);
  });

  it("holds a rewritten review to the check as a new one: the old answers stand for nothing until the new ones land", async () => {
    // The first words fail, so they sit in Thoughts.
    asked.mockResolvedValue({ answered: true, answer: { film: no, reaction: no, specific: no, not_watched: no }, tokens: { input: 1, output: 1 } });
    await add(log(1, { text: "Dull." }));
    await afterTheAnswer();
    const stands = () => sql("select passes, text_hash = encode(sha256(convert_to(review, 'UTF8')), 'hex') as about_these_words from review_checks join logs on logs.id = log_id");
    expect(await stands()).toEqual([{ passes: false, about_these_words: true }]);

    asked.mockResolvedValue(ALL_THREE);
    expect((await change(id(1), { text: REVIEW, rating: 5 })).status).toBe(200);
    // Saved, and not yet read: the old answers are about other words, which is where a review just published sits.
    expect(await stands()).toEqual([{ passes: false, about_these_words: false }]);
    await afterTheAnswer();
    expect(asked).toHaveBeenLastCalledWith({ text: REVIEW, filmTitle: "Stalker", filmYear: 1979 });
    expect(await stands()).toEqual([{ passes: true, about_these_words: true }]);
  });

  it("deletes what the check stored when the words are taken off the log", async () => {
    await add(log(1));
    await afterTheAnswer();
    expect((await change(id(1), { text: "" })).status).toBe(200);
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toEqual([]);
  });

  it("sends nothing once the review is made private, and deletes what the earlier check stored", async () => {
    await add(log(1));
    await afterTheAnswer();
    expect(await checks()).toHaveLength(1);

    expect((await change(id(1), { unpublished: true })).status).toBe(200);
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toEqual([]);
  });

  it("checks a private review when it is published", async () => {
    await add(log(1, { unpublished: true }));
    await afterTheAnswer();
    expect(asked).not.toHaveBeenCalled();

    await change(id(1), { unpublished: false });
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toHaveLength(1);
  });

  it("starts no check for a change that was refused", async () => {
    await add(log(1));
    test.after = [];
    expect((await change(id(2), { text: "Not my log." })).status).toBe(404);
    expect(test.after).toEqual([]);
  });
});

describe("logs that come in a batch", () => {
  const sendBatch = (body: unknown) => batch(new Request(`${LOGS}/batch`, write("POST", body)));
  const NOTHING: Asked = { answered: true, answer: { film: no, reaction: no, specific: no, not_watched: no }, tokens: { input: 1, output: 1 } };

  it("are saved before the model is asked anything, and the public ones are checked afterwards: never one kept private", async () => {
    const add = [
      { id: id(1), tmdbId: 1398, rating: 4, text: REVIEW },
      { id: id(2), tmdbId: 1398, rating: 3, text: "The Zone again. I slept through the trolley ride." },
      { id: id(3), tmdbId: 1398, rating: 5, text: "Kept to myself.", unpublished: true },
      { id: id(4), tmdbId: 1398, rating: 5, text: "For me alone.", onlyMe: true },
      { id: id(5), tmdbId: 1398, rating: 2, text: "" },
    ];
    // Each of these is asked once: an answer whose quotes are not in the review would be asked a second time.
    asked.mockResolvedValue(NOTHING);
    const answer = await sendBatch({ add });
    expect(answer.status).toBe(200);
    expect(await sql("select count(*)::int as logs from logs")).toEqual([{ logs: 5 }]);
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([]);

    await afterTheAnswer();
    expect(asked.mock.calls.map(([review]) => review).sort((a, b) => a.text.localeCompare(b.text))).toEqual(
      [add[0], add[1]].map(({ text }) => ({ text, filmTitle: "Stalker", filmYear: 1979 })).sort((a, b) => a.text.localeCompare(b.text)),
    );
    expect((await checks()).map((row) => row.log_id)).toEqual([id(1), id(2)]);
  });

  it("are checked when a private review is published, as the review screen and Your log publish them", async () => {
    await sendBatch({ add: [{ id: id(1), tmdbId: 1398, text: REVIEW, unpublished: true }, { id: id(2), tmdbId: 1398, text: "Mine for now.", unpublished: true }] });
    await afterTheAnswer();
    expect(asked).not.toHaveBeenCalled();

    expect((await sendBatch({ change: [{ id: id(1), unpublished: false }] })).status).toBe(200);
    await afterTheAnswer();
    expect(asked.mock.calls).toEqual([[{ text: REVIEW, filmTitle: "Stalker", filmYear: 1979 }]]);
    expect(await checks()).toEqual([{ log_id: id(1), status: "checked", passes: true, not_checked_reason: null }]);
  });

  it("are checked when a log that was only the person's is shown to everyone", async () => {
    await sendBatch({ add: [{ id: id(1), tmdbId: 1398, text: REVIEW, onlyMe: true }] });
    await afterTheAnswer();
    await sendBatch({ change: [{ id: id(1), onlyMe: false }] });
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toHaveLength(1);
  });

  it("lose what the check stored once a batch makes the review private, and nothing more is sent", async () => {
    await sendBatch({ add: [{ id: id(1), tmdbId: 1398, text: REVIEW }] });
    await afterTheAnswer();
    expect(await checks()).toHaveLength(1);

    await sendBatch({ change: [{ id: id(1), unpublished: true }] });
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);
    expect(await checks()).toEqual([]);
  });

  it("are not asked about twice when the same file is sent again", async () => {
    const add = [{ id: id(1), tmdbId: 1398, text: REVIEW }];
    await sendBatch({ add });
    await afterTheAnswer();
    await sendBatch({ add });
    await afterTheAnswer();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("start no check on a copy of the server with no key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await sendBatch({ add: [{ id: id(1), tmdbId: 1398, text: REVIEW }] });
    await afterTheAnswer();
    expect(asked).not.toHaveBeenCalled();
    expect(await checks()).toEqual([]);
  });
});

describe("every way a review becomes public", () => {
  const sendBatch = (body: unknown) => batch(new Request(`${LOGS}/batch`, write("POST", body)));
  const read = () => GET(new Request(LOGS, { headers: { [SIGNED_IN_AS_HEADER]: TESS } }));
  const hidden = { id: id(1), tmdbId: 1398, text: REVIEW };

  // lib/reviews/check/paths.test.ts keeps this list whole: it fails when a route saves a log and is not here.
  it.each<[string, () => Promise<Response>, () => Promise<Response>]>([
    ["a new log from the log window", async () => new Response(), () => add(log(1))],
    ["a review written on a log that had none", () => add(log(1, { text: "" })), () => change(id(1), { text: REVIEW })],
    ["an edit of a private review that publishes it", () => add(log(1, { unpublished: true })), () => change(id(1), { unpublished: false })],
    ["taking “Only you can see this” off in the log window", () => add(log(1, { onlyMe: true })), () => change(id(1), { onlyMe: false })],
    ["an import, “import more” or a restore from a download", async () => new Response(), () => sendBatch({ add: [hidden] })],
    ["“Publish this review” and “Publish N reviews”", () => sendBatch({ add: [{ ...hidden, unpublished: true }] }), () => sendBatch({ change: [{ id: id(1), unpublished: false }] })],
    ["a batch that shows a log that was only the person’s", () => sendBatch({ add: [{ ...hidden, onlyMe: true }] }), () => sendBatch({ change: [{ id: id(1), onlyMe: false }] })],
    ["an undo that puts back the words a public review had", () => sendBatch({ add: [{ ...hidden, text: "" }] }), () => sendBatch({ change: [{ id: id(1), text: REVIEW }] })],
    ["a visit, for a review whose check never ran", () => sql("insert into logs (id, user_id, film_id, review) select $1, $2, id, $3 from films", [id(1), TESS, REVIEW]).then(() => new Response()), read],
  ])("starts the check, and sends the words, the title and the year: %s", async (_, before, becomesPublic) => {
    await sql("insert into profiles (id, username) values ($1, 'tess')", [TESS]);
    expect((await before()).status).toBeLessThan(300);
    await afterTheAnswer();
    // Nothing private has been sent.
    expect(asked).not.toHaveBeenCalled();

    expect((await becomesPublic()).status).toBeLessThan(300);
    expect(asked).not.toHaveBeenCalled();
    await afterTheAnswer();
    expect(asked.mock.calls).toEqual([[{ text: REVIEW, filmTitle: "Stalker", filmYear: 1979 }]]);
    expect(await checks()).toEqual([{ log_id: id(1), status: "checked", passes: true, not_checked_reason: null }]);
  });
});
