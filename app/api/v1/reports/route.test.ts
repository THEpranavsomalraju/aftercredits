import { readdir, readFile } from "node:fs/promises";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITS, REPORT_REASON_MAX_CHARS, REPORTS_OPEN_MAX } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { idForNobody } from "@/lib/reports/saved";
import { reportAnswerSchema } from "@/lib/reports/wire";
import { POST } from "./route";

// POST /reports against a real Postgres with our real migrations in it. Only the sign-in is made up.
// Mara reports. Tess writes and is reported. Whatever Mara cannot see, a report on it must be answered
// exactly like a report on something she can.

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
const OLGA = "33333333-3333-4333-8333-333333333333";
const NEW = "44444444-4444-4444-8444-444444444444";
const CHECK = { error: "Check what you sent." };
const REASON = "It gives away the ending and calls the director names.";

/** A uuid for each number, so a test can name many reviews. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** Puts a log straight into the table, as `person`: a public review unless `columns` says otherwise. */
async function addLog(person: string, n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: person, film_id: film, rating: 4, review: `Review number ${n}.`, ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}

const send = (body: unknown) =>
  POST(new Request("http://localhost/api/v1/reports", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const report = (target: unknown, reason = REASON) => send({ target, reason });
const aReview = (reviewId: string) => ({ type: "review", id: reviewId });
const aPerson = (username: string) => ({ type: "person", username });

type ReportRow = { id: string; reporter_id: string | null; target_type: string; target_id: string; reason: string; status: string };
const savedReports = () => sql<ReportRow>("select id, reporter_id, target_type, target_id, reason, status from reports order by created_at, id");

/**
 * An answer with the two things that differ between any two reports taken out: the new report's id and the
 * moment it was made. What is left must be the same, byte for byte, whatever was reported.
 */
async function shapeOf(response: Response | Promise<Response>): Promise<{ status: number; body: string; headers: [string, string][] }> {
  const answered = await response;
  const body = (await answered.text())
    .replace(/"id":"[0-9a-f-]{36}"/, '"id":"…"')
    .replace(/"createdAt":"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z"/, '"createdAt":"…"');
  return { status: answered.status, body, headers: [...answered.headers.entries()].sort() };
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, OLGA, NEW]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: MARA });
  countAgain();
  await sql("delete from rate_limits");
  // Deleting a profile takes its logs and blocks with it. Reports stay, so they are deleted by name.
  await sql("delete from reports");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess Okafor'), ($2, 'mara', 'Mara Lind'), ($3, 'olga', null)", [TESS, MARA, OLGA]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("POST /reports", () => {
  it("refuses a person who is not signed in, and saves nothing", async () => {
    test.signedInAs = null;
    const response = await report(aReview(await addLog(TESS, 1)));
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
    expect(await savedReports()).toEqual([]);
  });

  it("saves a report on a review and answers with the saved row, and only what the reporter may see", async () => {
    const review = await addLog(TESS, 1);
    const response = await report(aReview(review), `  ${REASON}\n`);
    expect(response.status).toBe(201);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");

    const answer = await response.json();
    const [saved] = await savedReports();
    expect(saved).toEqual({ id: saved.id, reporter_id: MARA, target_type: "review", target_id: review, reason: REASON, status: "open" });
    expect(answer).toEqual({ report: { id: saved.id, targetType: "review", reason: REASON, status: "open", createdAt: expect.any(String) } });
    expect(reportAnswerSchema.parse(answer)).toEqual(answer);
    expect(new Date(answer.report.createdAt).toISOString()).toBe(answer.report.createdAt);
  });

  it("saves a report on a person under their account's id, and never gives that id out", async () => {
    const response = await report(aPerson(" Tess "));
    expect(response.status).toBe(201);
    const body = await response.text();
    const [saved] = await savedReports();
    expect(saved).toMatchObject({ reporter_id: MARA, target_type: "person", target_id: TESS, status: "open" });
    expect(JSON.parse(body)).toEqual({ report: { id: saved.id, targetType: "person", reason: REASON, status: "open", createdAt: expect.any(String) } });
    expect(body).not.toContain(TESS);
  });

  it("takes who is reporting from the sign-in, never from what was sent", async () => {
    const review = await addLog(TESS, 1);
    for (const extra of [{ reporterId: OLGA }, { reporter_id: OLGA }, { userId: OLGA }, { status: "closed" }, { id: id(7) }]) {
      const response = await send({ target: aReview(review), reason: REASON, ...extra });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await savedReports()).toEqual([]);
  });

  it("makes the profile row of a person who reports before they have opened a page", async () => {
    test.signedInAs = NEW;
    expect((await report(aPerson("tess"))).status).toBe(201);
    expect(await savedReports()).toMatchObject([{ reporter_id: NEW, target_id: TESS }]);
  });

  describe("answers exactly like a report on something that exists", () => {
    /** What Mara gets for reporting a public review by Tess, and then for reporting it a second time. */
    async function real(): Promise<unknown[]> {
      const review = await addLog(TESS, 500);
      const answers = [await shapeOf(report(aReview(review))), await shapeOf(report(aReview(review)))];
      await sql("delete from reports");
      return answers;
    }

    const HIDDEN_REVIEWS: Record<string, () => Promise<string>> = {
      "a review that was never written": async () => id(404),
      "a review on a log marked only me": () => addLog(TESS, 1, { only_me: true }),
      "a review whose words are kept private": () => addLog(TESS, 1, { review_private: true }),
      "a review an admin removed": () => addLog(TESS, 1, { review_removed_at: "2026-12-21T09:00:00Z" }),
      "a log with no words": () => addLog(TESS, 1, { review: "" }),
      "a review by a writer with no username": async () => {
        await sql("update profiles set username = null where id = $1", [TESS]);
        return addLog(TESS, 1);
      },
      "a review by someone who blocked the reporter": async () => {
        await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [TESS, MARA]);
        return addLog(TESS, 1);
      },
      "a review by someone the reporter blocked": async () => {
        await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [MARA, TESS]);
        return addLog(TESS, 1);
      },
    };

    it.each(Object.keys(HIDDEN_REVIEWS))("%s, the first time and the second", async (name) => {
      const expected = await real();
      const review = await HIDDEN_REVIEWS[name]();
      expect([await shapeOf(report(aReview(review))), await shapeOf(report(aReview(review)))]).toEqual(expected);
      // It is saved like any other, once, for an admin to sort out.
      expect(await savedReports()).toMatchObject([{ reporter_id: MARA, target_type: "review", target_id: review, status: "open" }]);
    });

    /** The same for a person: Tess, whom Mara can see. */
    async function realPerson(): Promise<unknown[]> {
      const answers = [await shapeOf(report(aPerson("tess"))), await shapeOf(report(aPerson("tess")))];
      await sql("delete from reports");
      return answers;
    }

    const HIDDEN_PEOPLE: Record<string, () => Promise<{ username: string; savedAs: string }>> = {
      "a username nobody has": async () => ({ username: "nobody_here", savedAs: idForNobody("nobody_here") }),
      "a username nobody can take": async () => ({ username: "admin", savedAs: idForNobody("admin") }),
      "a person who blocked the reporter": async () => {
        await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [OLGA, MARA]);
        return { username: "olga", savedAs: OLGA };
      },
      "a person the reporter blocked": async () => {
        await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [MARA, OLGA]);
        return { username: "olga", savedAs: OLGA };
      },
    };

    it.each(Object.keys(HIDDEN_PEOPLE))("%s, the first time and the second", async (name) => {
      const expected = await realPerson();
      const { username, savedAs } = await HIDDEN_PEOPLE[name]();
      expect([await shapeOf(report(aPerson(username))), await shapeOf(report(aPerson(username)))]).toEqual(expected);
      expect(await savedReports()).toMatchObject([{ reporter_id: MARA, target_type: "person", target_id: savedAs, status: "open" }]);
    });

    it("a report on a username nobody has never points at an account, also after someone takes the name", async () => {
      await report(aPerson("nobody_here"));
      const [{ target_id: kept }] = await savedReports();
      expect(kept).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect([TESS, MARA, OLGA, NEW]).not.toContain(kept);

      await sql("insert into profiles (id, username) values ($1, 'nobody_here')", [NEW]);
      expect((await report(aPerson("nobody_here"))).status).toBe(201);
      expect((await savedReports()).map((row) => row.target_id).sort()).toEqual([kept, NEW].sort());
    });
  });

  describe("the same target twice", () => {
    it("does not make two open reports: the second answer is the first report, unchanged", async () => {
      const review = await addLog(TESS, 1);
      const first = await report(aReview(review), "First reason.");
      const second = await report(aReview(review), "Second reason.");
      expect([first.status, second.status]).toEqual([201, 200]);
      expect(await second.json()).toEqual(await first.json());
      expect(await savedReports()).toMatchObject([{ reason: "First reason." }]);
    });

    it("does not make two open reports of a person, however the username is typed", async () => {
      expect((await report(aPerson("tess"))).status).toBe(201);
      expect((await report(aPerson("TESS"))).status).toBe(200);
      expect(await savedReports()).toHaveLength(1);
    });

    it("does not make two when both arrive at the same moment", async () => {
      const review = await addLog(TESS, 1);
      const statuses = (await Promise.all([report(aReview(review)), report(aReview(review)), report(aReview(review))])).map((one) => one.status);
      expect(statuses.sort()).toEqual([200, 200, 201]);
      expect(await savedReports()).toHaveLength(1);
    });

    it("keeps a report by someone else on the same target apart", async () => {
      const review = await addLog(TESS, 1);
      expect((await report(aReview(review))).status).toBe(201);
      test.signedInAs = OLGA;
      expect((await report(aReview(review))).status).toBe(201);
      expect((await savedReports()).map((row) => row.reporter_id).sort()).toEqual([MARA, OLGA]);
    });

    it("keeps a review and a person with the same id apart", async () => {
      await addLog(TESS, 1, { id: TESS });
      expect((await report(aReview(TESS))).status).toBe(201);
      expect((await report(aPerson("tess"))).status).toBe(201);
      expect(await savedReports()).toHaveLength(2);
    });

    it("saves a new report once the first one is closed", async () => {
      const review = await addLog(TESS, 1);
      await report(aReview(review));
      await sql("update reports set status = 'closed'");
      expect((await report(aReview(review))).status).toBe(201);
      expect((await savedReports()).map((row) => row.status).sort()).toEqual(["closed", "open"]);
    });
  });

  describe("a person cannot report themselves or their own review", () => {
    const OWN = { error: "You can’t report yourself or your own review." };

    it.each([
      ["their own public review", {}],
      ["their own private review", { review_private: true }],
      ["their own log marked only me", { only_me: true }],
      ["their own review an admin removed", { review_removed_at: "2026-12-21T09:00:00Z" }],
    ])("refuses %s", async (_name, columns) => {
      const response = await report(aReview(await addLog(MARA, 1, columns)));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(OWN);
      expect(await savedReports()).toEqual([]);
    });

    it("refuses their own username, however it is typed", async () => {
      for (const username of ["mara", "MARA", " Mara "]) {
        const response = await report(aPerson(username));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual(OWN);
      }
      expect(await savedReports()).toEqual([]);
    });
  });

  describe("the reason", () => {
    it(`is kept at ${REPORT_REASON_MAX_CHARS} characters and refused at one more`, async () => {
      const review = await addLog(TESS, 1);
      const tooLong = await report(aReview(review), "a".repeat(REPORT_REASON_MAX_CHARS + 1));
      expect(tooLong.status).toBe(400);
      expect(await tooLong.json()).toEqual({ error: "Use 1,000 characters or fewer." });
      expect(await savedReports()).toEqual([]);

      expect((await report(aReview(review), "a".repeat(REPORT_REASON_MAX_CHARS))).status).toBe(201);
    });

    it("is needed", async () => {
      const review = await addLog(TESS, 1);
      for (const reason of ["", "   \n\t "]) {
        const response = await report(aReview(review), reason);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "Say what’s wrong." });
      }
      expect(await savedReports()).toEqual([]);
    });

    it("is kept as plain text, exactly as typed, and given back as text", async () => {
      const typed = "<script>alert(1)</script> & <b>bold</b>'; drop table reports; --";
      const response = await report(aReview(await addLog(TESS, 1)), typed);
      expect(response.status).toBe(201);
      expect(response.headers.get("Content-Type")).toContain("application/json");
      expect((await response.json()).report.reason).toBe(typed);
      expect(await savedReports()).toMatchObject([{ reason: typed }]);
    });
  });

  it("refuses anything that is not a report, with one plain line", async () => {
    const review = await addLog(TESS, 1);
    const wrong: unknown[] = [
      "not json",
      null,
      [],
      {},
      { reason: REASON },
      { target: aReview(review) },
      { target: aReview(review), reason: 7 },
      { target: { type: "film", id: review }, reason: REASON },
      { target: { type: "review", id: "not-a-uuid" }, reason: REASON },
      { target: { type: "review", id: `${review}'` }, reason: REASON },
      { target: { type: "review", username: "tess" }, reason: REASON },
      { target: { type: "review", id: review, username: "tess" }, reason: REASON },
      { target: { type: "person", id: TESS }, reason: REASON },
      { target: { type: "person", username: "te" }, reason: REASON },
      { target: { type: "person", username: "tess okafor" }, reason: REASON },
      { target: { type: "person", username: "tess'; drop table reports; --" }, reason: REASON },
      { target: { type: "person", username: "a".repeat(21) }, reason: REASON },
    ];
    for (const body of wrong) {
      const response = await send(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    expect(await savedReports()).toEqual([]);
  });

  describe(`at ${REPORTS_OPEN_MAX} open reports`, () => {
    const FULL = { error: "You have 20 open reports, the most one account can have. This one wasn’t saved." };

    beforeEach(async () => {
      for (let n = 1; n <= REPORTS_OPEN_MAX; n++) expect((await report(aReview(id(n)))).status).toBe(201);
    });

    it("refuses one more, the same whether or not its target exists", async () => {
      const exists = await shapeOf(report(aReview(await addLog(TESS, 900))));
      expect(exists).toMatchObject({ status: 409, body: JSON.stringify(FULL) });
      expect(await shapeOf(report(aReview(id(901))))).toEqual(exists);
      expect(await shapeOf(report(aPerson("tess")))).toEqual(exists);
      expect(await shapeOf(report(aPerson("nobody_here")))).toEqual(exists);
      expect(await savedReports()).toHaveLength(REPORTS_OPEN_MAX);
    });

    it("still answers a report that is already open", async () => {
      expect((await report(aReview(id(1)))).status).toBe(200);
    });

    it("has room again when an admin closes one, and never counts another person's", async () => {
      test.signedInAs = OLGA;
      expect((await report(aReview(id(1)))).status).toBe(201);
      test.signedInAs = MARA;
      await sql("update reports set status = 'closed' where reporter_id = $1 and target_id = $2", [MARA, id(1)]);
      expect((await report(aReview(id(902)))).status).toBe(201);
    });
  });

  it("never tells the person reported: only this route's file and the admins' file read the reports table", async () => {
    const reading: string[] = [];
    for (const folder of ["app", "lib", "components"]) {
      for (const file of await readdir(folder, { recursive: true })) {
        if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
        const source = await readFile(`${folder}/${file}`, "utf8");
        const fromSchema = /import \{([^}]*)\} from "@\/lib\/db\/schema"/.exec(source)?.[1] ?? "";
        if (/\breports\b/.test(fromSchema)) reading.push(`${folder}/${file}`);
      }
    }
    expect(reading.sort()).toEqual(["lib/admin/saved.ts", "lib/reports/saved.ts"]);

    // And the one answer the person reported can get from this route holds nothing of the report on them.
    const review = await addLog(TESS, 1);
    await report(aReview(review));
    test.signedInAs = TESS;
    const own = await report(aReview(review));
    expect(own.status).toBe(400);
    expect(await own.text()).not.toContain(MARA);
  });

  it("keeps the report, without a name, when the person who made it deletes their account", async () => {
    const review = await addLog(TESS, 1);
    await report(aReview(review));
    await sql("delete from profiles where id = $1", [MARA]);
    expect(await savedReports()).toMatchObject([{ reporter_id: null, target_id: review, status: "open" }]);
  });

  it("gives an honest error when the database does not answer, without the reason", async () => {
    const serverLog = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    const response = await report(aReview(id(1)));
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
    expect(body).not.toContain("ECONNREFUSED");
    // Once for the report, and twice for the count that could not be kept (that counting stopped, and the failure).
    expect(serverLog).toHaveBeenCalledTimes(3);
  });

  it("says so on a copy of the site with no database", async () => {
    test.configured = false;
    const response = await report(aReview(id(1)));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Reports can’t be saved on this copy yet." });
  });

  describe("at the limit on reporting", () => {
    const { seconds } = RATE_LIMITS["reports-write"];

    it("refuses the next report and saves nothing, and another person is not held back", async () => {
      const review = await addLog(TESS, 1);
      await fillLimit(database, "reports-write", MARA);
      await expectTooMany(await report(aReview(review)), seconds);
      expect(await savedReports()).toEqual([]);

      test.signedInAs = OLGA;
      expect((await report(aReview(review))).status).toBe(201);
    });

    it("lets through as many as the rule says, and stops the next", async () => {
      await fillLimit(database, "reports-write", MARA, 2);
      expect((await report(aReview(await addLog(TESS, 1)))).status).toBe(201);
      // One that saves nothing new counts too.
      expect((await report(aReview(id(1)))).status).toBe(200);
      await expectTooMany(await report(aReview(await addLog(TESS, 2))), seconds);
    });

    it("answers the same whatever was sent, so the refusal says nothing about what exists", async () => {
      await fillLimit(database, "reports-write", MARA);
      const exists = await shapeOf(report(aReview(await addLog(TESS, 1))));
      expect(exists.status).toBe(429);
      for (const sent of [{ target: aReview(id(901)), reason: REASON }, { target: aPerson("tess"), reason: REASON }, { target: aPerson("nobody_here"), reason: REASON }, "not json"]) {
        expect(await shapeOf(send(sent))).toEqual(exists);
      }
    });

    it("lets more than a full list of open reports through, so the list is what stops a person first", async () => {
      expect(RATE_LIMITS["reports-write"].max).toBeGreaterThan(REPORTS_OPEN_MAX);
    });

    it("still asks a person to sign in first, and counts nothing for them", async () => {
      test.signedInAs = null;
      expect((await report(aReview(id(1)))).status).toBe(401);
      expect(await sql("select name from rate_limits")).toEqual([]);
    });

    it("limits nothing on a copy of the site with no database", async () => {
      await fillLimit(database, "reports-write", MARA);
      test.configured = false;
      expect((await report(aReview(id(1)))).status).toBe(503);
    });
  });
});

/** A 429 that says when to try again, no later than the end of the stretch. */
async function expectTooMany(response: Response, stretchSeconds: number): Promise<void> {
  expect(response.status).toBe(429);
  const wait = Number(response.headers.get("Retry-After"));
  expect(wait).toBeGreaterThan(0);
  expect(wait).toBeLessThanOrEqual(stretchSeconds);
  expect(await response.json()).toEqual({ error: expect.stringMatching(/^That’s too many in a short time\. Try again in \d+ (minutes?|hours?)\.$/) });
}

