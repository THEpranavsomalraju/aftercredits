import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as filmReviews } from "@/app/api/v1/films/[filmId]/reviews/route";
import { PATCH as changeMyLog } from "@/app/api/v1/me/logs/[id]/route";
import { GET as myLogs } from "@/app/api/v1/me/logs/route";
import { POST as reportIt } from "@/app/api/v1/reports/route";
import { GET as oneReview } from "@/app/api/v1/reviews/[id]/route";
import { adminIds, isAdminPath } from "@/lib/admin/ids";
import { adminReportsAnswerSchema } from "@/lib/admin/wire";
import { ADMIN_REPORTS_PAGE_SIZE, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { readEveryone } from "@/lib/scores/saved";
import { POST as close } from "./reports/[id]/close/route";
import { GET as reports } from "./reports/route";
import { POST as remove } from "./reviews/[id]/remove/route";

// The admin routes against a real Postgres with our real migrations in it. Only the sign-in is made up.
// Ada is the admin. Tess writes, Mara reports, and neither of them may know these routes are here.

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
// The admin routes wait for a real request before they do anything. A test has none.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const ADA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const STALKER = "tmdb-1398";
const CHECK = { error: "Check what you sent." };
/** A moment after the film's first day, for working out its score. */
const NOW = Date.parse("2026-12-23T12:00:00Z");

/** A uuid for each number, so a test can name many reviews. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Puts a log straight into the table, as `person`: a public review of Stalker unless `columns` says otherwise. */
async function addLog(person: string, n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: person, film_id: film, watched_on: "2026-12-20", rating: 4, review: `Review number ${n}.`, ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}

/** Puts a report straight into the table, by Mara unless `columns` says otherwise. Gives its id. */
async function addReport(columns: Record<string, unknown>): Promise<string> {
  const row: Record<string, unknown> = { reporter_id: MARA, target_type: "review", reason: "Calls people names.", ...columns };
  const names = Object.keys(row);
  const [{ id: made }] = await sql<{ id: string }>(
    `insert into reports (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")}) returning id`,
    Object.values(row),
  );
  return made;
}

const at = (path: string, body?: unknown) =>
  new Request(`http://localhost/api/v1/admin/${path}`, body === undefined ? undefined : { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
const readReports = () => reports();
const closeReport = (reportId: string, body: unknown = { outcome: "no-action" }) =>
  close(at(`reports/${reportId}/close`, body), { params: Promise.resolve({ id: reportId }) });
const removeReview = (reviewId: string) => remove(at(`reviews/${reviewId}/remove`, ""), { params: Promise.resolve({ id: reviewId }) });

/** Every admin route, each asked for something that is really there. */
const everyRoute = (reviewId: string, reportId: string): Record<string, () => Promise<Response>> => ({
  "GET /admin/reports": readReports,
  "POST /admin/reports/:id/close": () => closeReport(reportId),
  "POST /admin/reviews/:id/remove": () => removeReview(reviewId),
});

/** What Next throws for notFound(), which it answers with a 404. */
const NO_SUCH_ROUTE = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const everythingAnAdminCanChange = async () => ({
  reports: await sql("select id, status from reports order by id"),
  removed: await sql("select id, review_removed_at from logs order by id"),
});

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, ADA]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
  await sql("update films set release_date = '1979-05-25' where id = $1", [film]);
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: ADA });
  vi.stubEnv("ADMIN_USER_IDS", ADA);
  countAgain();
  await sql("delete from rate_limits");
  await sql("delete from reports");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess Okafor'), ($2, 'mara', 'Mara Lind'), ($3, 'ada', null)", [TESS, MARA, ADA]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("who is an admin", () => {
  const NOBODY_BUT_AN_ADMIN: Record<string, () => void> = {
    "a signed-in person who is not an admin": () => void (test.signedInAs = MARA),
    "the person a report is about": () => void (test.signedInAs = TESS),
    "a person who is not signed in": () => void (test.signedInAs = null),
    "anyone, the admin too, when ADMIN_USER_IDS is not set": () => vi.stubEnv("ADMIN_USER_IDS", undefined),
    "anyone, the admin too, when ADMIN_USER_IDS is empty": () => vi.stubEnv("ADMIN_USER_IDS", ""),
    "a person whose id is only part of an admin's": () => vi.stubEnv("ADMIN_USER_IDS", `${ADA}0, x${ADA}`),
  };

  // proxy.ts turns these people away first, with the page an address with no route gets (proxy.test.ts). These
  // call the routes themselves, as if the gate were not there: each route still refuses, and does nothing.
  it.each(Object.keys(NOBODY_BUT_AN_ADMIN))("%s gets a 404 from every admin route, and nothing changes", async (who) => {
    const review = await addLog(TESS, 1);
    const report = await addReport({ target_id: review });
    const before = await everythingAnAdminCanChange();
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    NOBODY_BUT_AN_ADMIN[who]();

    for (const [route, ask] of Object.entries(everyRoute(review, report))) {
      await expect(ask(), route).rejects.toMatchObject(NO_SUCH_ROUTE);
    }
    expect(await everythingAnAdminCanChange()).toEqual(before);
    expect(serverLog).not.toHaveBeenCalled();
  });

  it("is decided before anything that was sent is read, so a non-admin learns nothing from a wrong request either", async () => {
    test.signedInAs = MARA;
    await expect(closeReport("not-a-uuid", "not json")).rejects.toMatchObject(NO_SUCH_ROUTE);
    await expect(removeReview("not-a-uuid")).rejects.toMatchObject(NO_SUCH_ROUTE);
    // And with no database, where an admin would be told so.
    test.configured = false;
    await expect(readReports()).rejects.toMatchObject(NO_SUCH_ROUTE);
  });

  it("is checked on every request: a person taken off the list is refused on the next one", async () => {
    expect((await readReports()).status).toBe(200);
    vi.stubEnv("ADMIN_USER_IDS", MARA);
    await expect(readReports()).rejects.toMatchObject(NO_SUCH_ROUTE);
  });

  it("reads the list with commas and spaces between ids, in either case, and leaves out what is not an id", () => {
    expect([...adminIds(` ${ADA.toUpperCase()} ,${MARA},,not-an-id, *`)]).toEqual([ADA, MARA]);
    expect(adminIds(undefined).size).toBe(0);
    expect(adminIds("").size).toBe(0);
  });

  it("knows an admin address from one that only starts like it", () => {
    for (const path of ["/api/v1/admin", "/api/v1/admin/", "/api/v1/admin/reports", "/api/v1/admin/reviews/1/remove", "/admin", "/admin/appeals"]) expect(isAdminPath(path), path).toBe(true);
    for (const path of ["/api/v1/administrators", "/api/v1/reports", "/administrators", "/films/admin", "/api/v1"]) expect(isAdminPath(path), path).toBe(false);
  });
});

describe("GET /admin/reports", () => {
  it("gives the open reports, oldest first, with who reported and what each is about", async () => {
    const review = await addLog(TESS, 1, { review: "Everyone who likes this is a fool." });
    const onReview = await addReport({ target_id: review, created_at: "2026-12-20T10:00:00Z" });
    const onPerson = await addReport({ target_type: "person", target_id: TESS, reason: "Their about line.", created_at: "2026-12-21T10:00:00Z" });
    await addReport({ target_id: review, status: "closed", created_at: "2026-12-19T10:00:00Z" });

    const response = await readReports();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const answer = await response.json();
    expect(answer).toEqual({
      reports: [
        {
          id: onReview,
          reporter: { id: MARA, username: "mara" },
          reason: "Calls people names.",
          createdAt: "2026-12-20T10:00:00.000Z",
          target: { type: "review", id: review, review: { writer: { id: TESS, username: "tess" }, words: "shown", text: "Everyone who likes this is a fool.", removed: false } },
        },
        {
          id: onPerson,
          reporter: { id: MARA, username: "mara" },
          reason: "Their about line.",
          createdAt: "2026-12-21T10:00:00.000Z",
          target: { type: "person", id: TESS, person: { username: "tess", displayName: "Tess Okafor" } },
        },
      ],
      more: false,
    });
    expect(adminReportsAnswerSchema.parse(answer)).toEqual(answer);
  });

  it("never gives an admin words their writer keeps private, names a log whose words are private or gone, and says nothing only where there is no log", async () => {
    const targets = {
      onlyMe: await addLog(TESS, 1, { only_me: true, review: "Only for me." }),
      kept: await addLog(TESS, 2, { review_private: true, review: "Kept to myself." }),
      noWords: await addLog(TESS, 3, { review: "" }),
      neverWritten: id(404),
      removed: await addLog(TESS, 5, { review: "Taken down.", review_removed_at: "2026-12-21T09:00:00Z" }),
      removedAndKept: await addLog(TESS, 7, { review: "Down and kept.", review_private: true, review_removed_at: "2026-12-21T09:00:00Z" }),
    };
    for (const [n, target] of Object.values(targets).entries()) await addReport({ target_id: target, created_at: `2026-12-2${n}T10:00:00Z` });
    await addReport({ target_type: "person", target_id: id(405), created_at: "2026-12-27T10:00:00Z" });
    // A review and a person with the same id: a report on the person never shows the review.
    await addLog(TESS, 6, { id: MARA });
    await addReport({ reporter_id: TESS, target_type: "person", target_id: MARA, created_at: "2026-12-28T10:00:00Z" });

    const response = await readReports();
    const body = await response.text();
    const tess = { id: TESS, username: "tess" };
    expect(JSON.parse(body).reports.map((report: { target: unknown }) => report.target)).toEqual([
      { type: "review", id: targets.onlyMe, review: { writer: tess, words: "private", text: null, removed: false } },
      { type: "review", id: targets.kept, review: { writer: tess, words: "private", text: null, removed: false } },
      { type: "review", id: targets.noWords, review: { writer: tess, words: "gone", text: null, removed: false } },
      { type: "review", id: targets.neverWritten, review: null },
      { type: "review", id: targets.removed, review: { writer: tess, words: "shown", text: "Taken down.", removed: true } },
      { type: "review", id: targets.removedAndKept, review: { writer: tess, words: "private", text: null, removed: true } },
      { type: "person", id: id(405), person: null },
      { type: "person", id: MARA, person: { username: "mara", displayName: "Mara Lind" } },
    ]);
    for (const kept of ["Only for me.", "Kept to myself.", "Down and kept."]) expect(body).not.toContain(kept);
    expect(adminReportsAnswerSchema.parse(JSON.parse(body))).toEqual(JSON.parse(body));
  });

  it("keeps a report whose maker deleted their account, with no reporter", async () => {
    await addReport({ target_id: await addLog(TESS, 1) });
    await sql("delete from profiles where id = $1", [MARA]);
    const { reports: open } = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(open).toMatchObject([{ reporter: null }]);
  });

  it(`gives ${ADMIN_REPORTS_PAGE_SIZE} at most and says there are more, and closing brings the next ones up`, async () => {
    await sql(
      `insert into reports (reporter_id, target_type, target_id, reason, created_at)
       select $1, 'review', gen_random_uuid(), 'Reason ' || n, timestamptz '2026-12-01T00:00:00Z' + n * interval '1 minute'
       from generate_series(1, $2::int) as n`,
      [MARA, ADMIN_REPORTS_PAGE_SIZE + 1],
    );
    const first = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(first.reports).toHaveLength(ADMIN_REPORTS_PAGE_SIZE);
    expect(first.more).toBe(true);
    expect(first.reports[0].reason).toBe("Reason 1");

    expect((await closeReport(first.reports[0].id)).status).toBe(200);
    const next = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(next.reports).toHaveLength(ADMIN_REPORTS_PAGE_SIZE);
    expect(next.more).toBe(false);
    expect(next.reports.at(-1)?.reason).toBe(`Reason ${ADMIN_REPORTS_PAGE_SIZE + 1}`);
  });

  it("holds a report made through POST /reports", async () => {
    const review = await addLog(TESS, 1);
    test.signedInAs = MARA;
    await reportIt(new Request("http://localhost/api/v1/reports", { method: "POST", body: JSON.stringify({ target: { type: "review", id: review }, reason: "Names." }) }));
    await reportIt(new Request("http://localhost/api/v1/reports", { method: "POST", body: JSON.stringify({ target: { type: "person", username: "tess" }, reason: "Them." }) }));
    test.signedInAs = ADA;
    const { reports: open } = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(open.map((report) => report.target)).toEqual([
      { type: "review", id: review, review: { writer: { id: TESS, username: "tess" }, words: "shown", text: "Review number 1.", removed: false } },
      { type: "person", id: TESS, person: { username: "tess", displayName: "Tess Okafor" } },
    ]);
  });
});

describe("POST /admin/reviews/:id/remove", () => {
  const list = async (reader: string) => {
    test.signedInAs = reader;
    const response = await filmReviews(new Request(`http://localhost/api/v1/films/${STALKER}/reviews`), { params: Promise.resolve({ filmId: STALKER }) });
    test.signedInAs = ADA;
    return ((await response.json()) as { reviews: { id: string }[] }).reviews.map((review) => review.id);
  };
  const open_ = async (reader: string, reviewId: string) => {
    test.signedInAs = reader;
    const response = await oneReview(new Request(`http://localhost/api/v1/reviews/${reviewId}`), { params: Promise.resolve({ id: reviewId }) });
    test.signedInAs = ADA;
    return response.status;
  };

  it("takes the words down for everyone but their writer, from the very next request, and answers with the saved row", async () => {
    const review = await addLog(TESS, 1);
    const other = await addLog(MARA, 2);
    expect(await list(MARA)).toEqual([other, review]);

    const response = await removeReview(review);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const [saved] = await sql<{ removed: string }>(
      `select to_char(review_removed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as removed from logs where id = $1`,
      [review],
    );
    expect(await response.json()).toEqual({ review: { id: review, removedAt: saved.removed } });

    expect(await list(MARA)).toEqual([other]);
    expect(await open_(MARA, review)).toBe(404);
    // The writer still has their own words.
    expect(await open_(TESS, review)).toBe(200);
    test.signedInAs = TESS;
    const mine = (await (await myLogs(new Request("http://localhost/api/v1/me/logs"))).json()) as { logs: { id: string; text: string }[] };
    expect(mine.logs).toMatchObject([{ id: review, text: "Review number 1.", rating: 4 }]);
  });

  it("removes only that review: the same writer's other reviews and other people's stay", async () => {
    const [removed, sameWriter, otherWriter] = [await addLog(TESS, 1), await addLog(TESS, 2, { watched_on: "2026-12-21" }), await addLog(MARA, 3)];
    await removeReview(removed);
    expect(await sql("select id from logs where review_removed_at is not null")).toEqual([{ id: removed }]);
    expect((await list(ADA)).sort()).toEqual([sameWriter, otherWriter].sort());
  });

  it("leaves the film's Everyone score exactly as it was: only the words are removed, and the rating still counts", async () => {
    const review = await addLog(TESS, 1, { rating: 0.5 });
    await addLog(MARA, 2, { rating: 4.5 });
    const before = await readEveryone(1398, NOW);
    expect(before).toMatchObject({ ratings: 2 });
    expect(before?.spread.filter((one) => one.count > 0)).toEqual([{ rating: 0.5, count: 1 }, { rating: 4.5, count: 1 }]);

    expect((await removeReview(review)).status).toBe(200);

    // Worked out again from the table, with no cache in between.
    expect(await readEveryone(1398, NOW)).toEqual(before);
    // The log is whole but for its place among the public reviews.
    expect(await sql("select rating::float8 as rating, review, only_me, review_private from logs where id = $1", [review])).toEqual([
      { rating: 0.5, review: "Review number 1.", only_me: false, review_private: false },
    ]);
  });

  it("removes words their writer made private, so they cannot wait a report out and publish again", async () => {
    const review = await addLog(TESS, 1, { review_private: true });
    expect((await removeReview(review)).status).toBe(200);
    await sql("update logs set review_private = false where id = $1", [review]);
    expect(await open_(MARA, review)).toBe(404);
  });

  it("changes nothing the second time, and keeps the moment it was first removed", async () => {
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    const review = await addLog(TESS, 1);
    const first = await removeReview(review);
    const second = await removeReview(review);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(serverLog).toHaveBeenCalledTimes(1);
  });

  it("stays down when the writer clears the words, the admin removes the log, and the writer writes them back", async () => {
    const review = await addLog(TESS, 1, { review: "Everyone who likes this is a fool." });
    const report = await addReport({ target_id: review });
    const asTess = async (change: object) => {
      test.signedInAs = TESS;
      const response = await changeMyLog(
        new Request(`http://localhost/api/v1/me/logs/${review}`, { method: "PATCH", headers: { "X-Signed-In-As": TESS }, body: JSON.stringify(change) }),
        { params: Promise.resolve({ id: review }) },
      );
      test.signedInAs = ADA;
      expect(response.status).toBe(200);
    };

    // The writer clears the words. The report still names the log and its writer, and says the words are gone.
    await asTess({ text: "" });
    const { reports: open } = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(open).toMatchObject([{ id: report, target: { type: "review", id: review, review: { writer: { id: TESS, username: "tess" }, words: "gone", text: null, removed: false } } }]);

    // The admin removes it all the same, and may then close the report as removed.
    const removed = await removeReview(review);
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ review: { id: review, removedAt: expect.any(String) } });
    expect((await closeReport(report, { outcome: "review-removed" })).status).toBe(200);

    // The writer writes the words back, publicly, with everything else a writer can change.
    await asTess({ text: "Everyone who likes this is a fool.", unpublished: false, onlyMe: false, spoilers: false, rating: 5 });
    expect(await sql("select review, review_removed_at is not null as removed from logs where id = $1", [review])).toEqual([
      { review: "Everyone who likes this is a fool.", removed: true },
    ]);

    // No read gives them to anyone else: not the film's list, not the review by its id, to a reader or to the admin.
    for (const reader of [MARA, ADA]) {
      expect(await list(reader)).toEqual([]);
      expect(await open_(reader, review)).toBe(404);
    }
    expect(await open_(TESS, review)).toBe(200);
  });

  it("answers a review that was never written with a 404, and changes nothing", async () => {
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    await addLog(TESS, 1);
    const response = await removeReview(id(404));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "That review wasn’t found." });
    expect(await sql("select id from logs where review_removed_at is not null")).toEqual([]);
    expect(serverLog).not.toHaveBeenCalled();
  });

  it("refuses an address that is not a review's id", async () => {
    for (const reviewId of ["1", "not-a-uuid", `${id(1)}'`, `${id(1)}; drop table logs`]) {
      const response = await removeReview(reviewId);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
  });

  it("leaves the reports on it open, for the admin to close with what was decided", async () => {
    const review = await addLog(TESS, 1);
    const report = await addReport({ target_id: review });
    await removeReview(review);
    const { reports: open } = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(open).toMatchObject([{ id: report, target: { review: { removed: true } } }]);
  });
});

describe("POST /admin/reports/:id/close", () => {
  it("closes an open report and answers with the saved row", async () => {
    const report = await addReport({ target_id: id(1) });
    const other = await addReport({ target_id: id(2) });
    const response = await closeReport(report, { outcome: "no-action" });
    expect(response.status).toBe(200);
    const [saved] = await sql("select id, status from reports where id = $1", [report]);
    expect(await response.json()).toEqual({ report: saved });
    expect(saved).toEqual({ id: report, status: "closed" });
    expect(await sql("select id, status from reports order by status")).toEqual([
      { id: report, status: "closed" },
      { id: other, status: "open" },
    ]);
    const { reports: open } = adminReportsAnswerSchema.parse(await (await readReports()).json());
    expect(open.map((one) => one.id)).toEqual([other]);
  });

  describe("as review-removed", () => {
    const NOT_REMOVED = { error: "That review hasn’t been removed. Remove it first." };

    const STILL_UP: Record<string, () => Promise<Record<string, unknown>>> = {
      "a review that is still up": async () => ({ target_id: await addLog(TESS, 1) }),
      "a review whose words were made private, not removed": async () => ({ target_id: await addLog(TESS, 1, { review_private: true }) }),
      "a log whose words were cleared, not removed": async () => ({ target_id: await addLog(TESS, 1, { review: "" }) }),
      "a review that was never written": async () => ({ target_id: id(404) }),
      "a report on a person": async () => ({ target_type: "person", target_id: TESS }),
      "a report on a person whose id is also a removed review's": async () => {
        await addLog(MARA, 1, { id: TESS, review_removed_at: "2026-12-21T09:00:00Z" });
        return { target_type: "person", target_id: TESS };
      },
    };

    it.each(Object.keys(STILL_UP))("is refused for %s, and the report stays open", async (name) => {
      const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
      const report = await addReport(await STILL_UP[name]());
      const response = await closeReport(report, { outcome: "review-removed" });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(NOT_REMOVED);
      expect(await sql("select status from reports where id = $1", [report])).toEqual([{ status: "open" }]);
      expect(serverLog).not.toHaveBeenCalled();
      // The same report can still be closed with nothing done.
      expect((await closeReport(report, { outcome: "no-action" })).status).toBe(200);
    });

    it("closes once the review has been removed", async () => {
      const review = await addLog(TESS, 1);
      const report = await addReport({ target_id: review });
      expect((await removeReview(review)).status).toBe(200);
      const response = await closeReport(report, { outcome: "review-removed" });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ report: { id: report, status: "closed" } });
    });

    it("answers a report that is closed already as closed, whatever the outcome sent", async () => {
      const report = await addReport({ target_id: id(1), status: "closed" });
      const response = await closeReport(report, { outcome: "review-removed" });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ report: { id: report, status: "closed" } });
    });
  });

  it("changes nothing the second time", async () => {
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    const report = await addReport({ target_id: id(1) });
    const first = await closeReport(report);
    const second = await closeReport(report);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(await first.json());
    expect(serverLog).toHaveBeenCalledTimes(1);
  });

  it("answers a report that does not exist with a 404", async () => {
    const response = await closeReport(id(404));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "That report wasn’t found." });
  });

  it("needs an outcome it knows, and refuses anything else", async () => {
    const report = await addReport({ target_id: id(1) });
    for (const body of ["not json", null, {}, { outcome: "banned" }, { outcome: "no-action", status: "open" }, { outcome: ["no-action"] }]) {
      const response = await closeReport(report, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect((await closeReport("not-a-uuid")).status).toBe(400);
    expect(await sql("select status from reports")).toEqual([{ status: "open" }]);
  });
});

describe("every admin action", () => {
  it("is written down once it is saved: who, what, which row, the outcome and when, and never anyone's words", async () => {
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    const review = await addLog(TESS, 1, { review: "Everyone who likes this is a fool." });
    const report = await addReport({ target_id: review, reason: "Calls people names." });

    await removeReview(review);
    await closeReport(report, { outcome: "review-removed" });

    const lines = serverLog.mock.calls.map(([label, line]) => [label, JSON.parse(line as string)]);
    expect(lines).toEqual([
      ["Admin action:", { at: expect.any(String), admin: ADA, action: "remove-review", review }],
      ["Admin action:", { at: expect.any(String), admin: ADA, action: "close-report", report, outcome: "review-removed" }],
    ]);
    for (const [, line] of lines) expect(new Date(line.at).toISOString()).toBe(line.at);
    const written = JSON.stringify(serverLog.mock.calls);
    expect(written).not.toContain("fool");
    expect(written).not.toContain("names");
  });

  it("is not written down when nothing was saved", async () => {
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    await removeReview(id(404));
    await closeReport(id(404));
    await closeReport(await addReport({ target_id: id(1) }), { outcome: "banned" });
    test.database = null;
    expect((await removeReview(id(1))).status).toBe(503);
    expect(serverLog).not.toHaveBeenCalled();
  });
});

describe("every admin route", () => {
  it("gives an honest error when the database does not answer, without the reason", async () => {
    const serverLog = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const ask of Object.values(everyRoute(id(1), id(2)))) {
      const response = await ask();
      expect(response.status).toBe(503);
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(body).not.toContain("ECONNREFUSED");
    }
    // Once for each route, and twice for the first count that could not be kept (that counting stopped, and the failure).
    expect(serverLog).toHaveBeenCalledTimes(5);
  });

  it("says so on a copy of the site with no database", async () => {
    test.configured = false;
    for (const ask of Object.values(everyRoute(id(1), id(2)))) {
      const response = await ask();
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Admin work needs the database, and this copy has none." });
    }
  });
});

describe("the limit on admin requests", () => {
  const { seconds } = RATE_LIMITS.admin;
  const counts = () => sql<{ name: string; count: number }>("select name, count from rate_limits order by name");

  it("is one count for an admin across every admin route, and at it nothing changes", async () => {
    const review = await addLog(TESS, 1);
    const report = await addReport({ target_id: review });
    const routes = Object.values(everyRoute(review, report));
    await fillLimit(database, "admin", ADA, routes.length);
    // The first of each goes through, and together they use the count up.
    for (const ask of routes) expect((await ask()).status).toBe(200);

    const second = await addReport({ target_id: await addLog(TESS, 2) });
    const before = await everythingAnAdminCanChange();
    const serverLog = vi.spyOn(console, "info").mockImplementation(() => {});
    for (const ask of Object.values(everyRoute(id(2), second))) await expectTooMany(await ask(), seconds);
    expect(await everythingAnAdminCanChange()).toEqual(before);
    expect(serverLog).not.toHaveBeenCalled();
  });

  it("is each admin's own", async () => {
    vi.stubEnv("ADMIN_USER_IDS", `${ADA},${MARA}`);
    await fillLimit(database, "admin", ADA);
    await expectTooMany(await readReports(), seconds);
    test.signedInAs = MARA;
    expect((await readReports()).status).toBe(200);
  });

  it("is never asked about a person who is not an admin: the same 404, and nothing counted, even when their count would be full", async () => {
    const review = await addLog(TESS, 1);
    const report = await addReport({ target_id: review });
    await fillLimit(database, "admin", MARA);
    const before = await counts();
    for (const who of [MARA, TESS, null]) {
      test.signedInAs = who;
      for (const [route, ask] of Object.entries(everyRoute(review, report))) {
        await expect(ask(), route).rejects.toMatchObject(NO_SUCH_ROUTE);
      }
    }
    expect(await counts()).toEqual(before);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    await fillLimit(database, "admin", ADA);
    test.configured = false;
    expect((await readReports()).status).toBe(503);
  });
});

/** A 429 that says when to try again, no later than the end of the stretch. */
async function expectTooMany(response: Response, stretchSeconds: number): Promise<void> {
  expect(response.status).toBe(429);
  const wait = Number(response.headers.get("Retry-After"));
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThanOrEqual(stretchSeconds);
  expect(await response.json()).toEqual({ error: expect.stringMatching(/^That’s too many in a short time\. Try again in \d+ minutes?\.$/) });
}

