import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getReviews } from "@/app/api/v1/people/[username]/reviews/route";
import { PERSON_LOGS_PAGE_SIZE, REVIEWS_PAGE_SIZE } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { logYearsOf, PERSON_REVIEW_COLUMNS, personFor, PUBLIC_LOG_COLUMNS } from "@/lib/people/profile";
import { personLogsAnswerSchema, personReviewsAnswerSchema } from "@/lib/people/shown";
import { GET as getLogs } from "./route";

// Another person's logs and reviews, and who they are: GET /people/:username/logs and /reviews, and the reads
// in lib/people/profile.ts that the profile page is drawn from. Against a real Postgres with our real migrations
// in it. Only the sign-in is made up.
//
// Mara keeps a log with everything in it that a person can keep to themselves. Tess reads her. Whatever Tess
// asks, none of it may come back, and a block must look exactly like a person who is not there.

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
const THEO = "33333333-3333-4333-8333-333333333333";
/** Signed in, and never chose a username. */
const NAMELESS = "44444444-4444-4444-8444-444444444444";
const EVERYONE = [TESS, MARA, THEO, NAMELESS];
const PEOPLE = "http://localhost/api/v1/people";
const NOT_FOUND = { error: "That person wasn’t found." };
const CHECK = { error: "Check what you sent." };

/** Everything of Mara's that nobody else may ever be given. Each is searched for in every answer, as text. */
const SECRETS = [
  "Nobody may know I saw this.",
  "Words I kept to myself.",
  "Ingrid from work",
  "second-date",
  "Prism Cinema",
  "At the Prism, with Ingrid",
  "The Hidden Film",
];

const at = (username: string) => ({ params: Promise.resolve({ username }) });
const logs = (username: string, asked = "") => getLogs(new Request(`${PEOPLE}/${encodeURIComponent(username)}/logs${asked}`), at(username));
const reviews = (username: string, asked = "") => getReviews(new Request(`${PEOPLE}/${encodeURIComponent(username)}/reviews${asked}`), at(username));
const bothRoutes = (username: string, asked = "") => [logs(username, asked), reviews(username, asked)];

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

/** What a response says, in full: its status, its body as text, and its headers. */
async function whole(response: Response): Promise<{ status: number; text: string; headers: [string, string][] }> {
  return { status: response.status, text: await response.text(), headers: [...response.headers.entries()].sort() };
}

type LogToAdd = { film: string; on?: string | null; rating?: number | null; review?: string; made?: string; extra?: string };

/** Adds a log of Mara's, or of whoever is named. `extra` sets more columns, as SQL. */
async function addLog(person: string, { film, on = "2026-12-01", rating = 4, review = "", made, extra = "" }: LogToAdd): Promise<string> {
  const columns = extra ? `, ${extra.split("=")[0].trim()}` : "";
  const values = extra ? `, ${extra.split("=").slice(1).join("=").trim()}` : "";
  const [{ id }] = await sql<{ id: string }>(
    `insert into logs (user_id, film_id, watched_on, rating, review, created_at${columns})
     values ($1, $2, $3, $4, $5, coalesce($6::timestamptz, now())${values}) returning id`,
    [person, film, on, rating, review, made ?? null],
  );
  return id;
}

let lake: string;
let harbour: string;
let hidden: string;
/** A made-up film with no TMDB id, as the demo's films are. It has no page, so nobody else is shown a log of it. */
let noPage: string;

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
  lake = await addFilm(database, 910001, { title: "Mirror Lake", year: 2019, directors: ["Ana Reyes", "Jun Sato"], posterPath: "/lake.jpg", accent: "#336699" });
  harbour = await addFilm(database, 910002, { title: "Paper Harbour", year: 1974 });
  hidden = await addFilm(database, 910003, { title: "The Hidden Film", year: 2001 });
  [{ id: noPage }] = await sql<{ id: string }>("insert into films (title, year) values ('No Page At All', 1990) returning id");
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  await sql(
    `insert into profiles (id, username, display_name, about, pronouns, link) values
       ($1, 'tess', 'Tess', null, null, null),
       ($2, 'mara_k', 'Mara K', 'Projectionist.', 'she/her', 'https://mara.example/writing'),
       ($3, 'theo', null, null, null, null)`,
    [TESS, MARA, THEO],
  );
  await sql("insert into profiles (id) values ($1)", [NAMELESS]);
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Mara's log with one of everything: what others may see, and every kind of thing they may not. */
async function marasLog() {
  const open = await addLog(MARA, {
    film: lake,
    on: "2026-12-10",
    rating: 4.5,
    review: "The lake is the only honest character.",
    extra: "watched_with, tags, place, details_line = 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, with Ingrid'",
  });
  const plain = await addLog(MARA, { film: harbour, on: "2025-03-02", rating: 3, extra: "watched_with, tags = 'Ingrid from work', '{second-date}'" });
  const privateWords = await addLog(MARA, { film: harbour, on: "2026-11-01", rating: 2, review: "Words I kept to myself.", extra: "review_private = true" });
  const onlyMe = await addLog(MARA, { film: hidden, on: "2026-12-20", rating: 1, review: "Nobody may know I saw this.", extra: "only_me = true" });
  const takenDown = await addLog(MARA, { film: lake, on: "2024-06-06", rating: 5, review: "Words I kept to myself.", extra: "review_removed_at = now()" });
  await addLog(MARA, { film: noPage, on: "2026-12-21", rating: 5, review: "Nobody may know I saw this." });
  return { open, plain, privateWords, onlyMe, takenDown };
}

describe("both routes", () => {
  it("refuse a person who is not signed in", async () => {
    await marasLog();
    test.signedInAs = null;
    for (const response of await Promise.all(bothRoutes("mara_k"))) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });

  it("never give a private log, a private review, who they watched with, their tags, the place or the details line", async () => {
    await marasLog();
    for (const response of await Promise.all([...bothRoutes("mara_k"), logs("mara_k", "?year=2026"), logs("mara_k", "?year=2024")])) {
      expect(response.status).toBe(200);
      const text = await response.text();
      for (const secret of SECRETS) expect(text).not.toContain(secret);
      // No account id of anyone, and none of the names of what is kept back, even empty.
      for (const id of EVERYONE) expect(text).not.toContain(id);
      expect(text).not.toMatch(/watched_?with|tags|details|only_?me|private|unpublished|import|"where"|place/i);
    }
  });

  it("answer a username nobody has, a person with no username, text that is no username, and a block either way with the same 404", async () => {
    await marasLog();
    await addLog(THEO, { film: lake, review: "Theo wrote this." });
    await block(TESS, MARA);
    await block(THEO, TESS);

    for (const route of [logs, reviews]) {
      const nobody = await whole(await route("nobody_has_this"));
      expect(nobody.status).toBe(404);
      expect(JSON.parse(nobody.text)).toEqual(NOT_FOUND);
      // Tess blocked Mara, Theo blocked Tess, an account id is not a username, and neither is this text.
      for (const name of ["mara_k", "theo", NAMELESS, "no such person!", "MARA_K", "a"]) {
        expect(await whole(await route(name)), name).toEqual(nobody);
      }
    }
  });

  it("give a person with no username nothing by their account id, even when they ask for themselves", async () => {
    await addLog(NAMELESS, { film: lake, review: "No name yet." });
    for (const reader of [TESS, NAMELESS]) {
      test.signedInAs = reader;
      for (const response of await Promise.all(bothRoutes(NAMELESS))) expect(response.status).toBe(404);
    }
  });

  it("refuse a cursor we did not make with a 400, before anything is read", async () => {
    for (const asked of ["?after=nonsense", "?after=", `?after=2026-12-10~2026-12-10T10:00:00.000000Z~not-an-id`, "?after=2026-13-45~x~y"]) {
      for (const response of await Promise.all(bothRoutes("mara_k", asked))) {
        expect(response.status, asked).toBe(400);
        expect(await response.json()).toEqual(CHECK);
      }
    }
    for (const year of ["?year=20x6", "?year=99999", "?year=", "?year=2026;drop"]) {
      const response = await logs("mara_k", year);
      expect(response.status, year).toBe(400);
    }
  });

  it("are never kept by anything between the server and the reader", async () => {
    for (const response of await Promise.all([...bothRoutes("mara_k"), ...bothRoutes("nobody_has_this")])) {
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("answer a 429 that says when to try again once the reader is over the limit, whoever they asked for", async () => {
    await fillLimit(database, "people-read", TESS);
    for (const response of await Promise.all([...bothRoutes("mara_k"), ...bothRoutes("nobody_has_this")])) {
      expect(response.status).toBe(429);
      expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect((await response.json()).error).toMatch(/^That’s too many in a short time\. Try again in /);
    }
    // Another reader has a count of their own.
    test.signedInAs = THEO;
    expect((await logs("mara_k")).status).toBe(200);
  });

  it("give an honest error when the database does not answer, without the reason", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    for (const response of await Promise.all(bothRoutes("mara_k"))) {
      expect(response.status).toBe(503);
      expect(JSON.stringify(await response.json())).not.toMatch(/ECONNREFUSED|10\.0\.0\.7/);
    }
  });

  it("say so on a copy of the site with no database", async () => {
    test.configured = false;
    for (const response of await Promise.all(bothRoutes("mara_k"))) {
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: "Profiles can’t be read on this copy yet." });
    }
  });
});

describe("GET /people/:username/logs", () => {
  it("gives the logs others may see, newest watch day first, each with exactly the fields a row draws", async () => {
    const { open, plain, privateWords, takenDown } = await marasLog();
    const answer = personLogsAnswerSchema.parse(await (await logs("mara_k")).json());
    // The log that is only hers, and the one of a film with no page, are not there. The one whose words she kept
    // private is: the log itself is not private. It says nothing of the words.
    expect(answer.logs.map((log) => log.id)).toEqual([open, privateWords, plain, takenDown]);
    expect(answer.next).toBeNull();
    expect(answer.logs[0]).toEqual({
      id: open,
      film: {
        filmId: "tmdb-910001",
        title: "Mirror Lake",
        year: 2019,
        director: "Ana Reyes and Jun Sato",
        poster: expect.stringContaining("/lake.jpg"),
        accent: "#336699",
      },
      watchedOn: "2026-12-10",
      rating: 4.5,
      didNotFinish: false,
      // An earlier log of the same film that others may see makes this one a rewatch.
      rewatch: true,
      reviewed: true,
    });
    expect(answer.logs.map((log) => log.reviewed)).toEqual([true, false, false, false]);
  });

  it("does not call a log a rewatch because of an earlier log that is only hers", async () => {
    await addLog(MARA, { film: hidden, on: "2020-01-01", extra: "only_me = true" });
    await addLog(MARA, { film: hidden, on: "2026-01-01" });
    const answer = personLogsAnswerSchema.parse(await (await logs("mara_k")).json());
    expect(answer.logs).toHaveLength(1);
    expect(answer.logs[0].rewatch).toBe(false);
  });

  it("narrows to the year in the address", async () => {
    const { plain } = await marasLog();
    const answer = personLogsAnswerSchema.parse(await (await logs("mara_k", "?year=2025")).json());
    expect(answer.logs.map((log) => log.id)).toEqual([plain]);
    expect(personLogsAnswerSchema.parse(await (await logs("mara_k", "?year=1999")).json())).toEqual({ logs: [], next: null });
  });

  it("gives a long log a page at a time, every log once, with the logs that have no watch day last", async () => {
    const total = PERSON_LOGS_PAGE_SIZE * 2 + 3;
    await sql(
      `insert into logs (user_id, film_id, watched_on, rating, created_at)
       select $1, $2, case when n % 10 = 0 then null else date '2020-01-01' + (n % 40) end, 4, timestamptz '2026-01-01' + n * interval '1 second'
       from generate_series(1, $3::int) as n`,
      [MARA, lake, total],
    );
    // And one she keeps to herself, in the middle of them.
    await addLog(MARA, { film: hidden, on: "2020-01-15", extra: "only_me = true" });

    const seen: string[] = [];
    const days: (string | undefined)[] = [];
    let after = "";
    let pages = 0;
    do {
      const answer = personLogsAnswerSchema.parse(await (await logs("mara_k", after)).json());
      expect(answer.logs.length).toBeLessThanOrEqual(PERSON_LOGS_PAGE_SIZE);
      seen.push(...answer.logs.map((log) => log.id));
      days.push(...answer.logs.map((log) => log.watchedOn));
      after = answer.next === null ? "" : `?after=${encodeURIComponent(answer.next)}`;
      pages++;
    } while (after !== "");

    expect(pages).toBe(3);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    // Newest day first, and none after the first log with no day.
    const firstWithout = days.indexOf(undefined);
    expect(days.slice(firstWithout).every((day) => day === undefined)).toBe(true);
    const dated = days.slice(0, firstWithout) as string[];
    expect(dated).toEqual([...dated].sort().reverse());
  });

  it("gives a person whose logs are all private the same as a person who logged nothing", async () => {
    await addLog(MARA, { film: hidden, extra: "only_me = true" });
    const hers = await whole(await logs("mara_k"));
    const nothing = await whole(await logs("theo"));
    expect(JSON.parse(hers.text)).toEqual({ logs: [], next: null });
    expect(hers).toEqual(nothing);
  });

  it("gives a person asking for themselves only what others are shown", async () => {
    const { onlyMe } = await marasLog();
    test.signedInAs = MARA;
    const text = await (await logs("mara_k")).text();
    expect(text).not.toContain(onlyMe);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
  });

  it("stops at once when a block is made, in either direction", async () => {
    await marasLog();
    expect((await logs("mara_k")).status).toBe(200);
    await block(MARA, TESS);
    expect((await logs("mara_k")).status).toBe(404);
    await sql("delete from blocks");
    await block(TESS, MARA);
    expect((await logs("mara_k")).status).toBe(404);
  });

  it("reads only the fixed columns, and none that a person keeps to themselves", () => {
    expect(Object.keys(PUBLIC_LOG_COLUMNS).sort()).toEqual(
      ["accentHex", "didNotFinish", "director", "filmYear", "id", "madeAt", "posterPath", "rating", "reviewed", "rewatch", "title", "tmdbId", "watchedOn"].sort(),
    );
  });
});

describe("GET /people/:username/reviews", () => {
  it("gives only the reviews anyone may read, with their words as text and exactly the fields a review draws", async () => {
    const { open } = await marasLog();
    const answer = personReviewsAnswerSchema.parse(await (await reviews("mara_k")).json());
    expect(answer).toEqual({
      reviews: [
        {
          id: open,
          film: { filmId: "tmdb-910001", title: "Mirror Lake", year: 2019, poster: expect.stringContaining("/lake.jpg"), accent: "#336699" },
          rating: 4.5,
          text: "The lake is the only honest character.",
          spoilers: false,
          watchedOn: "2026-12-10",
          rewatch: true,
          didNotFinish: false,
        },
      ],
      next: null,
    });
  });

  it("says when a review is marked as a spoiler, so the page can keep it covered", async () => {
    await addLog(MARA, { film: lake, review: "She was the lake all along.", extra: "spoilers = true" });
    const answer = personReviewsAnswerSchema.parse(await (await reviews("mara_k")).json());
    expect(answer.reviews[0]).toMatchObject({ spoilers: true, text: "She was the lake all along." });
  });

  it("gives many reviews a page at a time, every one once", async () => {
    const total = REVIEWS_PAGE_SIZE + 4;
    await sql(
      `insert into logs (user_id, film_id, watched_on, rating, review, created_at)
       select $1, $2, date '2026-01-01' + (n % 5), 4, 'Review ' || n, timestamptz '2026-01-01' + n * interval '1 second'
       from generate_series(1, $3::int) as n`,
      [MARA, lake, total],
    );
    const first = personReviewsAnswerSchema.parse(await (await reviews("mara_k")).json());
    expect(first.reviews).toHaveLength(REVIEWS_PAGE_SIZE);
    const second = personReviewsAnswerSchema.parse(await (await reviews("mara_k", `?after=${encodeURIComponent(first.next ?? "")}`)).json());
    expect(second.next).toBeNull();
    expect(new Set([...first.reviews, ...second.reviews].map((review) => review.id)).size).toBe(total);
  });

  it("drops a review from the very next request once it is made private, or its log made only hers", async () => {
    const { open } = await marasLog();
    await sql("update logs set review_private = true where id = $1", [open]);
    expect(await (await reviews("mara_k")).json()).toEqual({ reviews: [], next: null });
    await sql("update logs set review_private = false, only_me = true where id = $1", [open]);
    expect(await (await reviews("mara_k")).json()).toEqual({ reviews: [], next: null });
  });

  it("reads only the fixed columns, and none that a person keeps to themselves", () => {
    expect(Object.keys(PERSON_REVIEW_COLUMNS).sort()).toEqual(
      ["accentHex", "didNotFinish", "filmYear", "id", "madeAt", "posterPath", "rating", "review", "rewatch", "spoilers", "title", "tmdbId", "watchedOn"].sort(),
    );
  });
});

describe("personFor", () => {
  it("gives who the person is, without their account id, and whether the reader follows them", async () => {
    await marasLog();
    const found = await personFor(TESS, "mara_k");
    expect(found).toEqual({
      yours: false,
      following: false,
      person: {
        username: "mara_k",
        displayName: "Mara K",
        pronouns: "she/her",
        about: "Projectionist.",
        link: "https://mara.example/writing",
        // Mirror Lake and Paper Harbour. The film that is only hers, and the one with no page, are not counted.
        filmsLogged: 2,
      },
    });
    expect(JSON.stringify(found)).not.toContain(MARA);

    await sql("insert into follows (follower_id, followee_id) values ($1, $2)", [TESS, MARA]);
    expect(await personFor(TESS, "Mara_K")).toMatchObject({ following: true });
    // Mara is not told, and is not following Tess because Tess follows her.
    expect(await personFor(MARA, "tess")).toMatchObject({ following: false });
  });

  it("never reads the count of a person who turned “Show my counts” off, there or in their years", async () => {
    await marasLog();
    await sql("update profiles set show_counts = false where id = $1", [MARA]);
    expect((await personFor(TESS, "mara_k"))?.person.filmsLogged).toBeNull();
    // The years still lead into the log, with no number on any of them.
    expect(await logYearsOf(TESS, "mara_k")).toEqual([
      { year: 2026, films: null },
      { year: 2025, films: null },
      { year: 2024, films: null },
    ]);
  });

  it("counts each year's films from the logs others may see", async () => {
    await marasLog();
    expect(await logYearsOf(TESS, "mara_k")).toEqual([
      // Mirror Lake and Paper Harbour in 2026. The hidden film and the film with no page are not counted.
      { year: 2026, films: 2 },
      { year: 2025, films: 1 },
      { year: 2024, films: 1 },
    ]);
  });

  it("says when the username is the reader's own", async () => {
    expect(await personFor(MARA, "mara_k")).toMatchObject({ yours: true });
  });

  it("makes a name from the username for a person who gave none", async () => {
    expect((await personFor(TESS, "theo"))?.person).toMatchObject({ username: "theo", displayName: expect.stringMatching(/\S/), about: null, pronouns: null, link: null, filmsLogged: 0 });
  });

  it("is null alike for a username nobody has, a person with no username, and a block in either direction", async () => {
    await block(TESS, MARA);
    await block(THEO, TESS);
    for (const name of ["nobody_has_this", NAMELESS, "mara_k", "theo", ""]) {
      expect(await personFor(TESS, name), name).toBeNull();
      expect(await logYearsOf(TESS, name), name).toBeNull();
    }
    // The block is between Tess and each of them, and nobody else.
    expect(await personFor(MARA, "theo")).not.toBeNull();
  });
});
