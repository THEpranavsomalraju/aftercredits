import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LATELY_PAGE_SIZE,
  THROUGH_FILM_GROUPS_SHOWN,
  THROUGH_FILM_PEOPLE_SHOWN,
  WRITTEN_THIS_WEEK_DAYS,
  WRITTEN_THIS_WEEK_SHOWN,
} from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { unfollow } from "@/lib/people/follows";
import { latelyFor, WATCH_COLUMNS, writtenThisWeek } from "@/lib/people/lately";
import { PUBLIC_LOG_COLUMNS } from "@/lib/people/profile";
import { latelyAnswerSchema } from "@/lib/people/shown";
import { throughFilmsFor } from "@/lib/people/through-film";
import { GET } from "./route";

// What other people watched, as the People page and the home page read it: GET /people/lately, and the reads
// in lib/people/lately.ts and lib/people/through-film.ts. Against a real Postgres with our real migrations in it.
// Only the sign-in is made up.
//
// Mara keeps a log with everything in it that a person can keep to themselves. Tess follows her. Whatever Tess
// asks, none of it may come back, and nobody she does not follow may be in "Lately" at all.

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
const NOOR = "55555555-5555-4555-8555-555555555555";
const WREN = "66666666-6666-4666-8666-666666666666";
const EVERYONE = [TESS, MARA, THEO, NAMELESS, NOOR, WREN];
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
  "He never left the quarry",
];

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);
const follow = (follower: string, followee: string) => sql("insert into follows (follower_id, followee_id) values ($1, $2)", [follower, followee]);

const lately = (asked = "") => GET(new Request(`http://localhost/api/v1/people/lately${asked}`));
/** The films in one answer, in the order it gives them, each with who watched it. */
async function watched(asked = ""): Promise<string[]> {
  const response = await lately(asked);
  expect(response.status, asked).toBe(200);
  return latelyAnswerSchema.parse(await response.json()).watches.map((watch) => `${watch.by.username}: ${watch.film.title}`);
}

type LogToAdd = { film: string; on?: string | null; rating?: number | null; review?: string; made?: string; extra?: string };

/** Adds a log. `extra` sets more columns, as SQL. */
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

/** A day counted back from the database's own today, as it writes one. */
async function daysAgo(days: number): Promise<string> {
  const [{ day }] = await sql<{ day: string }>("select to_char(current_date - $1::int, 'YYYY-MM-DD') as day", [days]);
  return day;
}

let lake: string;
let harbour: string;
let hidden: string;
let quarry: string;
/** A made-up film with no TMDB id, as the demo's films are. It has no page, so nobody else is shown a log of it. */
let noPage: string;

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
  lake = await addFilm(database, 920001, { title: "Mirror Lake", year: 2019, directors: ["Ana Reyes"], posterPath: "/lake.jpg", accent: "#336699" });
  harbour = await addFilm(database, 920002, { title: "Paper Harbour", year: 1974 });
  hidden = await addFilm(database, 920003, { title: "The Hidden Film", year: 2001 });
  quarry = await addFilm(database, 920004, { title: "Quarry Light", year: 1979 });
  [{ id: noPage }] = await sql<{ id: string }>("insert into films (title, year) values ('No Page At All', 1990) returning id");
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  await sql(
    `insert into profiles (id, username, display_name) values
       ($1, 'tess', 'Tess'), ($2, 'mara_k', 'Mara K'), ($3, 'theo', null), ($4, 'noor', 'Noor Vasquez'), ($5, 'wren', 'Wren Abara')`,
    [TESS, MARA, THEO, NOOR, WREN],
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
    review: "The lake is the only honest character.\nA second paragraph nobody is sent here.",
    extra: "watched_with, tags, place, details_line = 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, with Ingrid'",
  });
  const plain = await addLog(MARA, { film: harbour, on: "2025-03-02", rating: 3, extra: "watched_with, tags = 'Ingrid from work', '{second-date}'" });
  const privateWords = await addLog(MARA, { film: harbour, on: "2026-11-01", rating: 2, review: "Words I kept to myself.", extra: "review_private = true", made: "2026-12-10T10:00:01Z" });
  const spoiler = await addLog(MARA, { film: quarry, on: "2026-10-05", rating: 4, review: "He never left the quarry at all.", extra: "spoilers = true", made: "2026-12-10T10:00:02Z" });
  await addLog(MARA, { film: hidden, on: "2026-12-20", rating: 1, review: "Nobody may know I saw this.", extra: "only_me = true" });
  await addLog(MARA, { film: lake, on: "2024-06-06", rating: 5, review: "Words I kept to myself.", extra: "review_removed_at = now()" });
  await addLog(MARA, { film: noPage, on: "2026-12-21", rating: 5, review: "Nobody may know I saw this." });
  // A log with no watch day cannot be put under a day.
  await addLog(MARA, { film: harbour, on: null, rating: 2 });
  return { open, plain, privateWords, spoiler };
}

describe("GET /people/lately", () => {
  it("refuses a person who is not signed in", async () => {
    test.signedInAs = null;
    const response = await lately();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Sign in first." });
  });

  it("gives the watches of the people the reader follows, newest watch day first, each with exactly the fields a row draws", async () => {
    const { open, plain, privateWords, spoiler } = await marasLog();
    const theos = await addLog(THEO, { film: lake, on: "2026-12-05", rating: null, extra: "did_not_finish = true" });
    await follow(TESS, MARA);
    await follow(TESS, THEO);

    const response = await lately();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    const mara = { username: "mara_k", displayName: "Mara K" };
    const lakeFilm = { filmId: "tmdb-920001", title: "Mirror Lake", year: 2019, director: "Ana Reyes", poster: expect.stringContaining("/lake.jpg"), accent: "#336699" };
    expect(await response.json()).toEqual({
      watches: [
        { id: open, film: lakeFilm, watchedOn: "2026-12-10", rating: 4.5, didNotFinish: false, rewatch: true, reviewed: true, by: mara, opening: "The lake is the only honest character." },
        { id: theos, film: lakeFilm, watchedOn: "2026-12-05", didNotFinish: true, rewatch: false, reviewed: false, by: { username: "theo", displayName: "Theo" } },
        // Her private words: the log is a log like any other, and nothing says there are words. It is a rewatch
        // because of her log of the film with no watch day, which is earlier than any day.
        { id: privateWords, film: { filmId: "tmdb-920002", title: "Paper Harbour", year: 1974 }, watchedOn: "2026-11-01", rating: 2, didNotFinish: false, rewatch: true, reviewed: false, by: mara },
        // A spoiler: there is a review to open, and none of its words are sent.
        { id: spoiler, film: { filmId: "tmdb-920004", title: "Quarry Light", year: 1979 }, watchedOn: "2026-10-05", rating: 4, didNotFinish: false, rewatch: false, reviewed: true, by: mara },
        { id: plain, film: { filmId: "tmdb-920002", title: "Paper Harbour", year: 1974 }, watchedOn: "2025-03-02", rating: 3, didNotFinish: false, rewatch: true, reviewed: false, by: mara },
        { id: expect.any(String), film: lakeFilm, watchedOn: "2024-06-06", rating: 5, didNotFinish: false, rewatch: false, reviewed: false, by: mara },
      ],
      next: null,
    });
  });

  it("never gives a private log, a private review, who they watched with, their tags, the place or the details line", async () => {
    await marasLog();
    await follow(TESS, MARA);
    for (const response of await Promise.all([lately(), lately("?by=mara_k")])) {
      expect(response.status).toBe(200);
      const text = await response.text();
      for (const secret of SECRETS) expect(text).not.toContain(secret);
      expect(text).not.toContain("A second paragraph");
      // No account id of anyone, and none of the names of what is kept back, even empty.
      for (const id of EVERYONE) expect(text).not.toContain(id);
      expect(text).not.toMatch(/watched_?with|tags|details|only_?me|private|unpublished|import|"where"|place/i);
    }
  });

  it("reads only the columns a profile gives of a log, whose it is and the opening line", () => {
    expect(Object.keys(WATCH_COLUMNS).sort()).toEqual([...Object.keys(PUBLIC_LOG_COLUMNS), "displayName", "opening", "username"].sort());
  });

  it("gives only people the reader follows, and never because someone follows the reader", async () => {
    await marasLog();
    await addLog(THEO, { film: lake, on: "2026-12-05" });
    await addLog(NOOR, { film: lake, on: "2026-12-06" });
    await addLog(TESS, { film: lake, on: "2026-12-07" });
    expect(await watched()).toEqual([]);
    await follow(TESS, THEO);
    // Noor follows Tess, and Mara follows Noor. Neither puts anyone in Tess's stream.
    await follow(NOOR, TESS);
    await follow(MARA, NOOR);
    expect(await watched()).toEqual(["theo: Mirror Lake"]);
    // Nothing sent widens it: a person she does not follow, herself, a username nobody has.
    for (const by of ["mara_k", "noor", "tess", "nobody_has_this"]) expect(await watched(`?by=${by}`), by).toEqual([]);
    expect(await watched("?by=THEO")).toEqual(["theo: Mirror Lake"]);
  });

  it("narrows to one followed person", async () => {
    await marasLog();
    await addLog(THEO, { film: lake, on: "2026-12-05" });
    await follow(TESS, MARA);
    await follow(TESS, THEO);
    expect(await watched("?by=theo")).toEqual(["theo: Mirror Lake"]);
    expect((await watched("?by=mara_k")).every((watch) => watch.startsWith("mara_k: "))).toBe(true);
    expect(await watched("?by=mara_k")).toHaveLength(5);
  });

  it("drops a person from the very next request once they are unfollowed", async () => {
    await marasLog();
    await addLog(THEO, { film: lake, on: "2026-12-05" });
    await follow(TESS, MARA);
    await follow(TESS, THEO);
    expect(await watched()).toHaveLength(6);
    expect(await unfollow(TESS, "mara_k")).toBe("mara_k");
    expect(await watched()).toEqual(["theo: Mirror Lake"]);
    expect(await watched("?by=mara_k")).toEqual([]);
  });

  it("stops at once when a block is made, in either direction, though the follow is still there", async () => {
    await marasLog();
    await addLog(THEO, { film: lake, on: "2026-12-05" });
    await follow(TESS, MARA);
    await follow(TESS, THEO);
    await block(MARA, TESS);
    expect(await watched()).toEqual(["theo: Mirror Lake"]);
    await block(TESS, THEO);
    expect(await watched()).toEqual([]);
    expect(await watched("?by=mara_k")).toEqual([]);
  });

  it("drops a log from the very next request once it is made only theirs, and its words once they are made private", async () => {
    const { open } = await marasLog();
    await follow(TESS, MARA);
    await sql("update logs set review_private = true where id = $1", [open]);
    const first = latelyAnswerSchema.parse(await (await lately()).json()).watches[0];
    expect(first).toMatchObject({ id: open, reviewed: false });
    expect(first.opening).toBeUndefined();
    await sql("update logs set only_me = true where id = $1", [open]);
    expect((await watched()).includes("mara_k: Mirror Lake")).toBe(true);
    expect(latelyAnswerSchema.parse(await (await lately()).json()).watches.map((watch) => watch.id)).not.toContain(open);
  });

  it("gives a long stream a page at a time, every watch once", async () => {
    await follow(TESS, MARA);
    await follow(TESS, THEO);
    const many = LATELY_PAGE_SIZE * 2 + 3;
    const added: string[] = [];
    for (let n = 0; n < many; n++) {
      // Several on each day, and two people, so the order within a day is put to the test.
      const day = `2026-11-${String(1 + (n % 9)).padStart(2, "0")}`;
      added.push(await addLog(n % 2 ? MARA : THEO, { film: n % 3 ? lake : harbour, on: day, made: `2026-12-01T10:00:${String(n % 60).padStart(2, "0")}Z` }));
    }
    const seen: string[] = [];
    let after = "";
    for (let pages = 0; pages < 10; pages++) {
      const answer = latelyAnswerSchema.parse(await (await lately(after)).json());
      expect(answer.watches.length).toBeLessThanOrEqual(LATELY_PAGE_SIZE);
      seen.push(...answer.watches.map((watch) => watch.id));
      if (answer.next === null) break;
      after = `?after=${encodeURIComponent(answer.next)}`;
    }
    expect(seen).toHaveLength(many);
    expect(new Set(seen)).toEqual(new Set(added));
  });

  it("refuses a cursor we did not make, and a person who could never be one, with a 400 before anything is read", async () => {
    test.database = null;
    for (const asked of ["?after=nonsense", "?after=", "?after=2026-13-45~x~y"]) {
      const response = await lately(asked);
      expect(response.status, asked).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
    for (const asked of ["?by=no such person!", "?by=a", "?by="]) expect((await lately(asked)).status, asked).toBe(400);
  });

  it("answers a 429 that says when to try again once the reader is over the limit", async () => {
    await fillLimit(database, "people-read", TESS);
    const response = await lately();
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    test.signedInAs = THEO;
    expect((await lately()).status).toBe(200);
  });

  it("gives an honest error when the database does not answer, and says so on a copy with no database", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    test.database = null;
    expect((await lately()).status).toBe(503);
    test.configured = false;
    expect(await (await lately()).json()).toEqual({ error: "Profiles can’t be read on this copy yet." });
  });

  it("gives the home page a few, when asked for fewer than a page", async () => {
    await marasLog();
    await follow(TESS, MARA);
    const few = await latelyFor(TESS, { atMost: 2 });
    expect(few.watches.map((watch) => watch.watchedOn)).toEqual(["2026-12-10", "2026-11-01"]);
    expect((await latelyFor(TESS, { atMost: LATELY_PAGE_SIZE * 5 })).watches).toHaveLength(5);
  });
});

describe("people reached through a film", () => {
  /** Tess gave Mirror Lake and Quarry Light five stars. */
  async function tessLoves() {
    await addLog(TESS, { film: lake, rating: 5, made: "2026-12-01T10:00:00Z" });
    await addLog(TESS, { film: quarry, rating: 5, made: "2026-12-02T10:00:00Z" });
    await addLog(TESS, { film: harbour, rating: 4.5, made: "2026-12-03T10:00:00Z" });
  }
  const names = async (reader = TESS) => (await throughFilmsFor(reader)).map((group) => [group.film.title, ...group.people.map((person) => person.username)]);

  it("names people who rated a film the reader loved highly too, newest first, with their rating and one line of their review", async () => {
    await tessLoves();
    const maras = await addLog(MARA, { film: lake, rating: 5, review: "The lake is the only honest character.\nMore.", made: "2026-12-04T10:00:00Z" });
    await addLog(THEO, { film: lake, rating: 4.5, made: "2026-12-05T10:00:00Z" });
    // Not high enough, and a film Tess only liked.
    await addLog(NOOR, { film: lake, rating: 4, review: "Fine." });
    await addLog(NOOR, { film: harbour, rating: 5 });

    const groups = await throughFilmsFor(TESS);
    expect(groups).toEqual([
      {
        film: { filmId: "tmdb-920001", title: "Mirror Lake", year: 2019, poster: expect.stringContaining("/lake.jpg"), accent: "#336699" },
        people: [
          // No words, so the rating stands alone.
          { username: "theo", displayName: "Theo", rating: 4.5 },
          { username: "mara_k", displayName: "Mara K", rating: 5, opening: "The lake is the only honest character.", reviewId: maras },
        ],
      },
    ]);
    const text = JSON.stringify(groups);
    for (const id of EVERYONE) expect(text).not.toContain(id);
  });

  it("leaves out people the reader follows, people a block stands between, a person with no username, and the reader", async () => {
    await tessLoves();
    for (const [n, person] of [WREN, MARA, THEO, NOOR, NAMELESS, TESS].entries()) await addLog(person, { film: lake, rating: 5, made: `2026-12-10T10:00:0${n}Z` });
    // The newest three, and never the person with no username or Tess herself, who both logged it after them.
    expect(await names()).toEqual([["Mirror Lake", "noor", "theo", "mara_k"]]);
    expect(JSON.stringify(await throughFilmsFor(TESS))).not.toContain("tess");

    await follow(TESS, MARA);
    await block(TESS, THEO);
    await block(NOOR, TESS);
    expect(await names()).toEqual([["Mirror Lake", "wren"]]);
    // Someone who follows Tess is not left out for that: only her own follows are read.
    await follow(WREN, TESS);
    expect(await names()).toEqual([["Mirror Lake", "wren"]]);
    await follow(TESS, WREN);
    expect(await names()).toEqual([]);
  });

  it("never reads a log that is only theirs, never sends private or spoiler words, and says nothing of them", async () => {
    await tessLoves();
    await addLog(MARA, { film: lake, rating: 5, review: "Nobody may know I saw this.", extra: "only_me = true" });
    await addLog(THEO, { film: lake, rating: 5, review: "Words I kept to myself.", extra: "review_private = true", made: "2026-12-10T10:00:01Z" });
    await addLog(NOOR, { film: lake, rating: 5, review: "He never left the quarry at all.", extra: "spoilers = true", made: "2026-12-10T10:00:02Z" });
    await addLog(WREN, { film: quarry, rating: 5, extra: "watched_with, tags, place, details_line = 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, with Ingrid'" });

    const groups = await throughFilmsFor(TESS);
    const text = JSON.stringify(groups);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(await names()).toEqual([["Quarry Light", "wren"], ["Mirror Lake", "noor", "theo"]]);
    const [noor, theo] = groups[1].people;
    // The spoiler can be opened, and none of its words are here. The private words are not there at all.
    expect(noor).toEqual({ username: "noor", displayName: "Noor Vasquez", rating: 5, reviewId: expect.any(String) });
    expect(theo).toEqual({ username: "theo", displayName: "Theo", rating: 5 });
  });

  it("keeps to its sizes, names a person under one film only, and is empty when there is nothing true to show", async () => {
    expect(await throughFilmsFor(TESS)).toEqual([]);
    await tessLoves();
    expect(await throughFilmsFor(TESS)).toEqual([]);
    const more: string[] = [];
    for (let n = 0; n < 6; n++) {
      const id = `88888888-8888-4888-8888-${String(n).padStart(12, "0")}`;
      await addAccount(database, id).catch(() => {});
      await sql("insert into profiles (id, username) values ($1, $2)", [id, `extra_${n}`]);
      more.push(id);
    }
    const third = await addFilm(database, 920100 + Math.floor(Math.random() * 100000), { title: "A Third Film" });
    await addLog(TESS, { film: third, rating: 5, made: "2026-12-09T10:00:00Z" });
    for (const [n, person] of [MARA, THEO, NOOR, WREN, ...more].entries()) {
      for (const film of [lake, quarry, third]) await addLog(person, { film, rating: 5, made: `2026-12-10T10:00:${String(n).padStart(2, "0")}Z` });
    }
    const groups = await throughFilmsFor(TESS);
    expect(groups).toHaveLength(THROUGH_FILM_GROUPS_SHOWN);
    for (const group of groups) expect(group.people).toHaveLength(THROUGH_FILM_PEOPLE_SHOWN);
    const everyone = groups.flatMap((group) => group.people.map((person) => person.username));
    expect(new Set(everyone).size).toBe(everyone.length);
    // The film she logged last leads.
    expect(groups[0].film.title).toBe("A Third Film");
  });
});

describe("written this week", () => {
  it("gives public reviews of films watched in the last days, newest first, one a person, and never the reader's own", async () => {
    const [today, yesterday, old] = [await daysAgo(0), await daysAgo(1), await daysAgo(WRITTEN_THIS_WEEK_DAYS + 1)];
    await addLog(MARA, { film: lake, on: yesterday, rating: 5, review: "The lake is the only honest character." });
    await addLog(MARA, { film: quarry, on: today, rating: 4, review: "Her newest." });
    await addLog(THEO, { film: lake, on: yesterday, rating: 3, review: "Theo wrote this.", made: "2026-01-01T00:00:00Z" });
    await addLog(NOOR, { film: lake, on: old, rating: 3, review: "Too long ago." });
    await addLog(WREN, { film: lake, on: today, rating: 3 });
    await addLog(TESS, { film: lake, on: today, rating: 3, review: "Her own." });
    await addLog(NAMELESS, { film: lake, on: today, rating: 3, review: "No name yet." });

    const written = await writtenThisWeek(TESS);
    expect(written.map((watch) => [watch.by.username, watch.opening])).toEqual([
      ["mara_k", "Her newest."],
      ["theo", "Theo wrote this."],
    ]);
    expect(written.length).toBeLessThanOrEqual(WRITTEN_THIS_WEEK_SHOWN);
    for (const watch of written) expect(Object.keys(watch).sort()).toEqual(["by", "didNotFinish", "film", "id", "opening", "rating", "reviewed", "rewatch", "watchedOn"]);
  });

  it("never gives a private review, a log that is only theirs, or anyone a block stands between", async () => {
    const today = await daysAgo(0);
    await addLog(MARA, { film: lake, on: today, review: "Words I kept to myself.", extra: "review_private = true", made: "2026-12-10T10:00:01Z" });
    await addLog(MARA, { film: hidden, on: today, review: "Nobody may know I saw this.", extra: "only_me = true" });
    await addLog(MARA, { film: noPage, on: today, review: "Nobody may know I saw this." });
    await addLog(THEO, { film: lake, on: today, review: "Theo wrote this." });
    await addLog(NOOR, { film: lake, on: today, review: "Noor wrote this.", extra: "watched_with, tags = 'Ingrid from work', '{second-date}'" });
    await block(THEO, TESS);
    const written = await writtenThisWeek(TESS);
    expect(written.map((watch) => watch.by.username)).toEqual(["noor"]);
    for (const secret of SECRETS) expect(JSON.stringify(written)).not.toContain(secret);
    await block(TESS, NOOR);
    expect(await writtenThisWeek(TESS)).toEqual([]);
  });
});
