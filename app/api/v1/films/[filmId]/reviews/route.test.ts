import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as oneReview } from "@/app/api/v1/reviews/[id]/route";
import { RATE_LIMITS, REVIEWS_PAGE_SIZE } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { reviewAnswerSchema, reviewsAnswerSchema, type PublicReview } from "@/lib/reviews/wire";
import { GET as filmReviews } from "./route";

// The two routes that read other people's reviews, against a real Postgres with our real migrations in it. Only
// the sign-in is made up. Two people: Tess writes, Mara reads. Whatever Tess keeps private, Mara must get exactly
// what she would get if Tess had never written it.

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
const STALKER = "tmdb-1398";
const NOT_FOUND = { error: "That review wasn’t found." };
const CHECK = { error: "Check what you sent." };

/** A uuid for each number, so a test can name many reviews. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let database: TestDatabase;
/** The rows of the films table, by TMDB id. */
const filmRow: Record<number, string> = {};
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/**
 * Puts a log straight into the table, as `person`: a public review of Stalker unless `columns` says otherwise.
 * The columns go by their names in the table, so a test can set what no route lets a person set.
 */
async function addLog(person: string, n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = {
    id: id(n),
    user_id: person,
    film_id: filmRow[1398],
    watched_on: "2026-12-20",
    rating: 4,
    review: `Review number ${n}.`,
    ...columns,
  };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}

/** Sends a request as one person. Who is asking is read first, so several can be started at once. */
function as<T>(person: string | null, request: () => T): T {
  test.signedInAs = person;
  return request();
}

const list = (filmId: string, after?: string) =>
  filmReviews(new Request(`http://localhost/api/v1/films/${filmId}/reviews${after === undefined ? "" : `?after=${encodeURIComponent(after)}`}`), {
    params: Promise.resolve({ filmId }),
  });
const open = (reviewId: string) => oneReview(new Request(`http://localhost/api/v1/reviews/${reviewId}`), { params: Promise.resolve({ id: reviewId }) });

/** The ids of every review of a film that a person gets, over as many pages as there are. */
async function listedIds(person: string, filmId = STALKER): Promise<string[]> {
  const ids: string[] = [];
  let after: string | undefined;
  do {
    const response = await as(person, () => list(filmId, after));
    expect(response.status).toBe(200);
    const page = reviewsAnswerSchema.parse(await response.json());
    ids.push(...page.reviews.map((review) => review.id));
    after = page.next ?? undefined;
  } while (after !== undefined);
  return ids;
}

/** The status and the exact text of an answer, so two answers can be compared byte for byte. */
async function answerOf(response: Response | Promise<Response>): Promise<{ status: number; body: string }> {
  const answered = await response;
  return { status: answered.status, body: await answered.text() };
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, OLGA]) await addAccount(database, person);
  filmRow[1398] = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
  filmRow[593] = await addFilm(database, 593, { title: "Solaris" });
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: MARA });
  // Deleting a profile takes its logs, imports and blocks with it.
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess Okafor'), ($2, 'mara', 'Mara Lind'), ($3, 'olga', null)", [TESS, MARA, OLGA]);
  // Every test starts with nothing counted toward a rate limit, and with the counts being kept.
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("both routes", () => {
  it("refuse a person who is not signed in", async () => {
    const review = await addLog(TESS, 1);
    for (const response of await Promise.all(as(null, () => [list(STALKER), open(review)]))) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });

  it("give an honest error when the database does not answer, without the reason", async () => {
    const serverLog = vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all([list(STALKER), open(id(1))])) {
      expect(response.status).toBe(503);
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ error: "The site didn’t answer. Nothing was changed. Try again." });
      expect(body).not.toContain("ECONNREFUSED");
    }
    // One line for each of the two, and two for the rate limit, which could not count the first and then stopped trying.
    expect(serverLog).toHaveBeenCalledTimes(2 + 2);
  });

  it("say so on a copy of the site with no database", async () => {
    test.configured = false;
    for (const response of await Promise.all([list(STALKER), open(id(1))])) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Reviews can’t be read on this copy yet." });
    }
  });

  it("tell everything between the server and the reader to keep no copy of an answer", async () => {
    const review = await addLog(TESS, 1);
    for (const response of await Promise.all([list(STALKER), open(review), open(id(404))])) {
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("never ask TMDB, and answer a film we do not have with an empty list", async () => {
    const tmdb = vi.fn();
    vi.stubGlobal("fetch", tmdb);
    vi.stubEnv("TMDB_READ_TOKEN", "test-token");
    const response = await list("tmdb-27205");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reviews: [], next: null });
    await open(await addLog(TESS, 1));
    expect(tmdb).not.toHaveBeenCalled();
  });

  it("refuse an address that is not a film's id or a review's id", async () => {
    for (const filmId of ["orbit", "tmdb-0", "tmdb-1e3", "tmdb-1234567890", filmRow[1398], "tmdb-1398;drop table logs"]) {
      expect(await answerOf(list(filmId))).toEqual({ status: 400, body: JSON.stringify(CHECK) });
    }
    for (const reviewId of ["r0", "1", `${id(1)}'`, "not-a-uuid"]) {
      expect(await answerOf(open(reviewId))).toEqual({ status: 400, body: JSON.stringify(CHECK) });
    }
  });
});

describe("GET /films/:filmId/reviews", () => {
  it("gives a film's public reviews with their writers, in the shape the pages draw and nothing more", async () => {
    await addLog(TESS, 1, {
      watched_on: "2026-12-19",
      rating: 4.5,
      review: "The Zone is a room you bring with you.",
      spoilers: true,
      how_watched: "35mm",
      cut: "restoration",
      version_note: "Archive print",
      place: "Prism Cinema",
    });
    await addLog(OLGA, 2, { film_id: filmRow[593] });

    const response = await list(STALKER);
    expect(response.status).toBe(200);
    const answer = await response.json();
    expect(answer).toEqual({
      reviews: [
        {
          id: id(1),
          filmId: STALKER,
          author: { username: "tess", displayName: "Tess Okafor" },
          rating: 4.5,
          text: "The Zone is a room you bring with you.",
          spoilers: true,
          watchedOn: "2026-12-19",
          howWatched: "35mm",
          cut: "restoration",
          versionNote: "Archive print",
          where: "Prism Cinema",
          rewatch: false,
          didNotFinish: false,
        },
      ],
      next: null,
    });
    expect(reviewsAnswerSchema.parse(answer)).toEqual(answer);
    // A writer who gave no name goes by one made from their username, as on their profile.
    const [solaris] = reviewsAnswerSchema.parse(await (await list("tmdb-593")).json()).reviews;
    expect(solaris.author).toEqual({ username: "olga", displayName: "Olga" });
  });

  it("puts the newest watch day first, then the newest made, and a review with no day last", async () => {
    await addLog(TESS, 1, { watched_on: "2026-12-01", created_at: "2026-12-02T10:00:00Z" });
    await addLog(TESS, 2, { watched_on: null, created_at: "2026-12-25T10:00:00Z" });
    await addLog(OLGA, 3, { watched_on: "2026-12-20", created_at: "2026-12-21T10:00:00Z" });
    await addLog(OLGA, 4, { watched_on: "2026-12-20", created_at: "2026-12-22T10:00:00Z" });
    await addLog(TESS, 5, { watched_on: null, created_at: "2026-12-26T10:00:00Z" });
    expect(await listedIds(MARA)).toEqual([id(4), id(3), id(1), id(5), id(2)]);
  });

  it("holds every review once over three pages, with days and moments that are the same", async () => {
    const count = 2 * REVIEWS_PAGE_SIZE + 3;
    for (let n = 1; n <= count; n++) {
      // Three days, some with none, and the same moment for all of them, so only the id tells two apart.
      const day = n % 4 === 0 ? null : `2026-12-${String(10 + (n % 3)).padStart(2, "0")}`;
      await addLog(n % 2 ? TESS : OLGA, n, { watched_on: day, created_at: "2026-12-22T10:00:00.123456Z" });
    }

    const first = reviewsAnswerSchema.parse(await (await list(STALKER)).json());
    expect(first.reviews).toHaveLength(REVIEWS_PAGE_SIZE);
    const second = reviewsAnswerSchema.parse(await (await list(STALKER, first.next!)).json());
    expect(second.reviews).toHaveLength(REVIEWS_PAGE_SIZE);
    const third = reviewsAnswerSchema.parse(await (await list(STALKER, second.next!)).json());
    expect(third.reviews).toHaveLength(3);
    expect(third.next).toBeNull();

    const ids = [...first.reviews, ...second.reviews, ...third.reviews].map((review) => review.id);
    expect(new Set(ids).size).toBe(count);
    expect([...ids].sort()).toEqual(Array.from({ length: count }, (_, n) => id(n + 1)).sort());
  });

  it("gives no next page when the last page is exactly full", async () => {
    for (let n = 1; n <= REVIEWS_PAGE_SIZE; n++) await addLog(TESS, n);
    const page = reviewsAnswerSchema.parse(await (await list(STALKER)).json());
    expect(page.reviews).toHaveLength(REVIEWS_PAGE_SIZE);
    expect(page.next).toBeNull();
  });

  it("refuses a cursor it did not make", async () => {
    await addLog(TESS, 1);
    const real = `2026-12-20~2026-12-22T10:00:00.123456Z~${id(1)}`;
    expect((await list(STALKER, real)).status).toBe(200);
    for (const cursor of [
      "",
      "1",
      id(1),
      `2026-02-30~2026-12-22T10:00:00.123456Z~${id(1)}`,
      `2026-12-20~2026-13-45T10:00:00.123456Z~${id(1)}`,
      `2026-12-20~2026-12-22T25:00:00.123456Z~${id(1)}`,
      `2026-12-20~2026-12-22T10:00:00Z~${id(1)}`,
      `2026-12-20~2026-12-22T10:00:00.123456Z~not-an-id`,
      `2026-12-20~2026-12-22T10:00:00.123456Z~${id(1)}~more`,
      `2026-12-20'~2026-12-22T10:00:00.123456Z~${id(1)}`,
      `0000-01-01~0000-01-01T10:00:00.123456Z~${id(1)}`,
    ]) {
      expect(await answerOf(list(STALKER, cursor)), cursor).toEqual({ status: 400, body: JSON.stringify(CHECK) });
    }
  });

  it("gives the reader's own public review with the rest, and never their private one", async () => {
    await addLog(MARA, 1);
    await addLog(MARA, 2, { review_private: true });
    await addLog(TESS, 3);
    expect(await listedIds(MARA)).toEqual([id(3), id(1)]);
  });

  it("shows a review of a film the writer did not finish, with no rating when they gave none", async () => {
    await addLog(TESS, 1, { did_not_finish: true, rating: null, review: "Left at the hour mark." });
    const [review] = reviewsAnswerSchema.parse(await (await list(STALKER)).json()).reviews;
    expect(review).toMatchObject({ id: id(1), didNotFinish: true, text: "Left at the hour mark." });
    expect(review).not.toHaveProperty("rating");
  });
});

describe("GET /reviews/:id", () => {
  it("gives a public review to another person, and says it is not theirs", async () => {
    const review = await addLog(TESS, 1, { review: "Quiet and exact." });
    const response = await as(MARA, () => open(review));
    expect(response.status).toBe(200);
    const answer = reviewAnswerSchema.parse(await response.json());
    expect(answer).toMatchObject({ mine: false, review: { id: review, filmId: STALKER, text: "Quiet and exact.", author: { username: "tess" } } });
  });

  it("gives a person their own review, and says it is theirs", async () => {
    const review = await addLog(TESS, 1);
    const answer = reviewAnswerSchema.parse(await (await as(TESS, () => open(review))).json());
    expect(answer).toMatchObject({ mine: true, review: { id: review } });
  });

  it("finds a review whatever case its id is written in", async () => {
    await addLog(TESS, 1, { id: "abcdefab-cdef-4abc-8def-abcdefabcdef" });
    expect((await open("ABCDEFAB-CDEF-4ABC-8DEF-ABCDEFABCDEF")).status).toBe(200);
  });
});

// Every privacy test of section 6 of issue #21. Each one has a public review beside the private one, so a list
// that came back empty for another reason cannot pass for a list that kept the private one out.
describe("privacy", () => {
  const WORDS = "Nobody else may read this sentence.";

  /** What makes a review of Tess's one that Mara may not read, by name. Each sets it up for the log with id(1). */
  const notForMara: Record<string, () => Promise<unknown>> = {
    "a log that is only me": () => addLog(TESS, 1, { review: WORDS, only_me: true }),
    "a review kept private": () => addLog(TESS, 1, { review: WORDS, review_private: true }),
    "a review an admin removed": () => addLog(TESS, 1, { review: WORDS, review_removed_at: "2026-12-21T09:00:00Z" }),
    "a log with no words": () => addLog(TESS, 1, { review: "" }),
    "a writer with no username": async () => {
      await addLog(TESS, 1, { review: WORDS });
      await sql("update profiles set username = null where id = $1", [TESS]);
    },
    "a writer the reader blocked": async () => {
      await addLog(TESS, 1, { review: WORDS });
      await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [MARA, TESS]);
    },
    "a writer who blocked the reader": async () => {
      await addLog(TESS, 1, { review: WORDS });
      await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [TESS, MARA]);
    },
  };

  describe.each(Object.entries(notForMara))("%s", (_name, setUp) => {
    beforeEach(async () => {
      await setUp();
      // Olga's review of the same film is public, and nobody blocked her.
      await addLog(OLGA, 2, { review: "Anyone may read this one." });
    });

    it("is absent from the film's reviews for another person", async () => {
      const response = await as(MARA, () => list(STALKER));
      const body = await response.text();
      expect(reviewsAnswerSchema.parse(JSON.parse(body)).reviews.map((review) => review.id)).toEqual([id(2)]);
      expect(body).not.toContain(WORDS);
      expect(body).not.toContain(id(1));
    });

    it("answers another person by its id exactly as a review that does not exist", async () => {
      const kept = await answerOf(as(MARA, () => open(id(1))));
      const never = await answerOf(as(MARA, () => open(id(999))));
      expect(kept).toEqual({ status: 404, body: JSON.stringify(NOT_FOUND) });
      expect(kept).toEqual(never);
    });

    it("is there for its writer by its id", async () => {
      const response = await as(TESS, () => open(id(1)));
      expect(response.status).toBe(200);
      expect(reviewAnswerSchema.parse(await response.json())).toMatchObject({ mine: true, review: { id: id(1) } });
    });
  });

  it("lets a third person read what two others blocked each other from", async () => {
    await addLog(TESS, 1);
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2), ($2, $1)", [MARA, TESS]);
    expect(await listedIds(MARA)).toEqual([]);
    expect(await listedIds(OLGA)).toEqual([id(1)]);
    expect((await as(OLGA, () => open(id(1)))).status).toBe(200);
  });

  it("gives who they watched with, their tags, the import and the privacy switches to nobody, not even in a public review", async () => {
    const importId = id(77);
    await sql("insert into imports (id, user_id, status) values ($1, $2, 'done')", [importId, TESS]);
    await addLog(TESS, 1, {
      review: "The best night at the pictures this year.",
      watched_with: "Ingrid from work",
      tags: "{secret-tag,date-night}",
      import_id: importId,
      place: "Prism Cinema",
    });

    const answers = [
      await answerOf(as(MARA, () => list(STALKER))),
      await answerOf(as(MARA, () => open(id(1)))),
      // Not to the writer either, from these two routes. Their own log, with all of it, comes from /me/logs.
      await answerOf(as(TESS, () => list(STALKER))),
      await answerOf(as(TESS, () => open(id(1)))),
    ];
    for (const { status, body } of answers) {
      expect(status).toBe(200);
      expect(body).toContain("The best night at the pictures this year.");
      for (const secret of ["Ingrid", "secret-tag", "date-night", importId, TESS, filmRow[1398]]) expect(body).not.toContain(secret);
      // No key that could carry one of them, under any of the names the code uses.
      expect(body).not.toMatch(/watched_?with|tags|import|only_?me|private|unpublished|removed|user_?id|email/i);
    }
  });

  it("gives exactly the keys of a public review, and nothing the table has besides", async () => {
    await addLog(TESS, 1, { how_watched: "cinema", cut: "directors", version_note: "New print", place: "Prism Cinema", watched_with: "Ingrid" });
    const allowed = ["author", "cut", "didNotFinish", "filmId", "howWatched", "id", "rating", "rewatch", "spoilers", "text", "versionNote", "watchedOn", "where"];
    const listed = (await (await list(STALKER)).json()) as { reviews: PublicReview[] };
    const opened = (await (await open(id(1))).json()) as { review: PublicReview; mine: boolean };
    expect(Object.keys(listed.reviews[0]).sort()).toEqual(allowed);
    expect(Object.keys(opened.review).sort()).toEqual(allowed);
    // `tab` is where the review sits on its film's page (#44), which the page shows everyone who may read it.
    expect(Object.keys(opened).sort()).toEqual(["mine", "review", "tab"]);
    expect(Object.keys(opened.review.author).sort()).toEqual(["displayName", "username"]);
  });

  it("does not say rewatch because of an earlier log that is private", async () => {
    await addLog(TESS, 1, { watched_on: "2026-01-05", only_me: true, review: "" });
    await addLog(TESS, 2, { watched_on: "2026-12-20" });
    for (const person of [MARA, TESS]) {
      const [review] = reviewsAnswerSchema.parse(await (await as(person, () => list(STALKER))).json()).reviews;
      expect(review).toMatchObject({ id: id(2), rewatch: false });
      expect(reviewAnswerSchema.parse(await (await as(person, () => open(id(2)))).json()).review.rewatch).toBe(false);
    }
  });

  it("says rewatch for an earlier log anyone may know of, and for the mark a file gave", async () => {
    // An earlier log with no words, of a film they logged in the open. One with no day is earlier than any day.
    await addLog(TESS, 1, { watched_on: null, review: "" });
    await addLog(TESS, 2, { watched_on: "2026-12-20" });
    await addLog(OLGA, 3, { watched_on: "2026-12-19", rewatch: true });
    // The same day is not a rewatch, and another film's log is not an earlier one.
    await addLog(MARA, 4, { watched_on: "2026-12-18" });
    await addLog(MARA, 5, { watched_on: "2026-12-18", review: "" });
    await addLog(MARA, 6, { watched_on: "2020-01-01", film_id: filmRow[593] });

    const reviews = reviewsAnswerSchema.parse(await (await as(OLGA, () => list(STALKER))).json()).reviews;
    expect(reviews.map((review) => [review.id, review.rewatch])).toEqual([
      [id(2), true],
      [id(3), true],
      [id(4), false],
    ]);
  });

  it("stops giving a review on the very next request after it is made private, removed or blocked", async () => {
    const changes = [
      "update logs set review_private = true where id = $1",
      "update logs set only_me = true where id = $1",
      "update logs set review_removed_at = now() where id = $1",
      "update logs set review = '', spoilers = false where id = $1",
      `insert into blocks (blocker_id, blocked_id) select user_id, '${MARA}' from logs where id = $1`,
    ];
    for (const [at, change] of changes.entries()) {
      const review = await addLog(TESS, 10 + at);
      expect(await listedIds(MARA)).toEqual([review]);
      expect((await as(MARA, () => open(review))).status).toBe(200);

      await sql(change, [review]);
      expect(await listedIds(MARA)).toEqual([]);
      expect(await answerOf(as(MARA, () => open(review)))).toEqual({ status: 404, body: JSON.stringify(NOT_FOUND) });
      await sql("delete from logs where id = $1", [review]);
      await sql("delete from blocks");
    }
  });

  it("gives a review's words as the text they are", async () => {
    const words = '<script>alert("x")</script> & <b>bold</b>';
    await addLog(TESS, 1, { review: words });
    expect(reviewsAnswerSchema.parse(await (await list(STALKER)).json()).reviews[0].text).toBe(words);
  });
});

describe("the rate limit on reading reviews", () => {
  it("stops both routes at one limit with a 429 that says when to try again, and leaves another reader alone", async () => {
    const review = await addLog(TESS, 1);
    await fillLimit(database, "reviews-read", MARA, 1);
    expect((await as(MARA, () => list(STALKER))).status).toBe(200);

    for (const response of [await as(MARA, () => list(STALKER)), await as(MARA, () => open(review))]) {
      expect(response.status).toBe(429);
      const wait = Number(response.headers.get("Retry-After"));
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(RATE_LIMITS["reviews-read"].seconds);
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ error: expect.stringMatching(/^That’s too many in a short time\. Try again in \d+ (second|minute)s?\.$/) });
      // The refusal says nothing of the review that was asked for.
      expect(body).not.toContain("Review number");
    }
    expect((await as(OLGA, () => open(review))).status).toBe(200);
  });

  it("is not the limit on reading your own log", async () => {
    await fillLimit(database, "me-read", MARA);
    expect((await as(MARA, () => list(STALKER))).status).toBe(200);
  });

  it("limits nothing on a copy of the site with no database", async () => {
    await fillLimit(database, "reviews-read", MARA);
    test.configured = false;
    for (const response of [await list(STALKER), await open(id(1))]) expect(response.status).toBe(503);
  });
});
