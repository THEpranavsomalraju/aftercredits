import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REVIEWS_PAGE_SIZE } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { saveOutcome } from "@/lib/reviews/check/saved";
import { answered } from "@/lib/reviews/check/test-checks";
import { getSavedFilmReviews, getSavedReview } from "@/lib/reviews/source";
import { reviewsAnswerSchema, type ReviewsAnswer } from "@/lib/reviews/wire";
import { GET as filmReviews } from "./route";

// The order of a film's reviews for one reader (#238), against a real Postgres with our real migrations in it.
// Only the sign-in is made up. Tess, Olga and Ines write. Mara reads, and follows whoever a test says.
//
// The order is each reader's own. So every test that has a follow in it also has a reader whose answer must not
// change because of it.

const test = vi.hoisted(() => ({ signedInAs: null as string | null }) as { database: TestDatabase; signedInAs: string | null });

vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), databaseConfigured: () => true, getDatabase: () => test.database }));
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
const OLGA = "33333333-3333-4333-8333-333333333333";
const INES = "44444444-4444-4444-8444-444444444444";
const STALKER = "tmdb-1398";
const CHECK = { error: "Check what you sent." };

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const words = (n: number) => `Review number ${n}.`;
let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** Puts a log straight into the table, as `person`: a public review of Stalker unless `columns` says otherwise. */
async function addLog(person: string, n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: person, film_id: film, watched_on: "2026-12-20", rating: 4, review: words(n), ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}

const follow = (follower: string, followee: string) => sql("insert into follows (follower_id, followee_id) values ($1, $2)", [follower, followee]);
const unfollow = (follower: string, followee: string) => sql("delete from follows where follower_id = $1 and followee_id = $2", [follower, followee]);
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

type Asked = { tab?: "reviews" | "thoughts"; order?: string; after?: string };

/** One request to the route, as one person. */
function ask(person: string | null, asked: Asked = {}): Promise<Response> {
  test.signedInAs = person;
  return filmReviews(new Request(`http://localhost/api/v1/films/${STALKER}/reviews?${new URLSearchParams(asked)}`), { params: Promise.resolve({ filmId: STALKER }) });
}

/** One page, as one person. */
async function page(person: string, asked: Asked = {}): Promise<ReviewsAnswer> {
  const response = await ask(person, asked);
  expect(response.status).toBe(200);
  return reviewsAnswerSchema.parse(await response.json());
}

/** The ids a person gets, in order, over as many pages as there are. */
async function listed(person: string, asked: Asked = {}): Promise<string[]> {
  const ids: string[] = [];
  let after: string | null = null;
  do {
    const one = await page(person, { ...asked, ...(after && { after }) });
    ids.push(...one.reviews.map((review) => review.id));
    after = one.next;
  } while (after !== null);
  return ids;
}

/** The exact text of everything a person gets, over every page, so two readers' answers can be compared byte for byte. */
async function everyByte(person: string, asked: Asked = {}): Promise<string> {
  let text = "";
  let after: string | null = null;
  do {
    const body: string = await (await ask(person, after === null ? asked : { ...asked, after })).text();
    text += body;
    after = reviewsAnswerSchema.parse(JSON.parse(body)).next;
  } while (after !== null);
  return text;
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, OLGA, INES]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, signedInAs: MARA });
  // Deleting a profile takes its logs, follows and blocks with it.
  await sql("delete from profiles");
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara'), ($3, 'olga'), ($4, 'ines')", [TESS, MARA, OLGA, INES]);
  await sql("delete from rate_limits");
  countAgain();
});

/** Five reviews over five days: Olga's are the newest and the oldest, and Tess's and Ines's lie between. */
async function fiveReviews() {
  await addLog(OLGA, 1, { watched_on: "2026-12-25" });
  await addLog(TESS, 2, { watched_on: "2026-12-24" });
  await addLog(INES, 3, { watched_on: "2026-12-23" });
  await addLog(TESS, 4, { watched_on: "2026-12-22" });
  await addLog(OLGA, 5, { watched_on: "2026-12-21" });
}
const NEWEST = [1, 2, 3, 4, 5].map(id);

describe("the order of a film's reviews", () => {
  it("is plain newest first for a reader who follows nobody", async () => {
    await fiveReviews();
    expect(await listed(MARA)).toEqual(NEWEST);
    expect(await listed(MARA, { order: "newest" })).toEqual(NEWEST);
  });

  it("puts the writers the reader follows first, each group newest first", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    expect(await listed(MARA)).toEqual([2, 4, 1, 3, 5].map(id));
    await follow(MARA, INES);
    expect(await listed(MARA)).toEqual([2, 3, 4, 1, 5].map(id));
  });

  it("is plain newest first with order=newest, whoever is followed", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    expect(await listed(MARA, { order: "newest" })).toEqual(NEWEST);
  });

  it("puts a followed writer's review with no watch day after their dated ones, and still before everyone else", async () => {
    await addLog(OLGA, 1, { watched_on: "2026-12-25" });
    await addLog(TESS, 2, { watched_on: null, created_at: "2026-12-26T10:00:00Z" });
    await addLog(TESS, 3, { watched_on: "2026-12-01" });
    await addLog(OLGA, 4, { watched_on: null, created_at: "2026-12-27T10:00:00Z" });
    await follow(MARA, TESS);
    expect(await listed(MARA)).toEqual([3, 2, 1, 4].map(id));
  });

  it("changes on the very next read when the reader follows or unfollows", async () => {
    await fiveReviews();
    expect(await listed(MARA)).toEqual(NEWEST);
    await follow(MARA, OLGA);
    expect(await listed(MARA)).toEqual([1, 5, 2, 3, 4].map(id));
    await unfollow(MARA, OLGA);
    expect(await listed(MARA)).toEqual(NEWEST);
  });

  it("leaves Thoughts newest first, whoever is followed", async () => {
    await fiveReviews();
    for (const n of [1, 2, 3, 4, 5]) await saveOutcome(id(n), words(n), answered({ specific: null }));
    await follow(MARA, TESS);
    expect(await listed(MARA, { tab: "thoughts" })).toEqual(NEWEST);
    expect(await listed(MARA)).toEqual([]);
  });

  it("refuses an order that is not one", async () => {
    for (const order of ["", "reader", "oldest", "popular", "Newest"]) {
      const response = await ask(MARA, { order });
      expect(response.status, order).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
  });
});

describe("over several pages", () => {
  const count = 2 * REVIEWS_PAGE_SIZE + 3;
  /** Followed writers' reviews are the odd ones: more than a page of them, so the line between the groups falls inside page two. */
  const followedOnes = Array.from({ length: count }, (_, at) => at + 1).filter((n) => n % 2 === 1);
  const others = Array.from({ length: count }, (_, at) => at + 1).filter((n) => n % 2 === 0);

  /** Three days, some with none, and the same moment for all of them, so only the id tells two apart. */
  async function manyReviews() {
    for (let n = 1; n <= count; n++) {
      const day = n % 4 === 0 ? null : `2026-12-${String(10 + (n % 3)).padStart(2, "0")}`;
      await addLog(n % 2 ? TESS : n % 4 ? OLGA : INES, n, { watched_on: day, created_at: "2026-12-22T10:00:00.123456Z" });
    }
  }

  it("holds every review once over three pages, across the line between the two groups", async () => {
    await manyReviews();
    await follow(MARA, TESS);

    const first = await page(MARA);
    const second = await page(MARA, { after: first.next! });
    const third = await page(MARA, { after: second.next! });
    expect([first, second, third].map((one) => one.reviews.length)).toEqual([REVIEWS_PAGE_SIZE, REVIEWS_PAGE_SIZE, 3]);
    expect(third.next).toBeNull();

    const ids = [...first.reviews, ...second.reviews, ...third.reviews].map((review) => review.id);
    expect(new Set(ids).size).toBe(count);
    // Every followed review comes before every other one, and the line falls inside the second page.
    expect([...ids.slice(0, followedOnes.length)].sort()).toEqual(followedOnes.map(id).sort());
    expect([...ids.slice(followedOnes.length)].sort()).toEqual(others.map(id).sort());
    expect(followedOnes.length).toBeGreaterThan(REVIEWS_PAGE_SIZE);
    expect(followedOnes.length).toBeLessThan(2 * REVIEWS_PAGE_SIZE);
    // Inside each group the order is the newest-first order.
    const newest = await listed(MARA, { order: "newest" });
    expect(newest).toHaveLength(count);
    expect(ids.slice(0, followedOnes.length)).toEqual(newest.filter((one) => followedOnes.map(id).includes(one)));
    expect(ids.slice(followedOnes.length)).toEqual(newest.filter((one) => others.map(id).includes(one)));
  });

  it("keeps the order a cursor was made in, whatever else the next request says", async () => {
    await manyReviews();
    await follow(MARA, TESS);
    const [forReader, newest] = [await page(MARA), await page(MARA, { order: "newest" })];
    expect(forReader.next).not.toBe(newest.next);

    // A newest-first cursor with no order named goes on newest first.
    const all = await listed(MARA, { order: "newest" });
    expect((await page(MARA, { after: newest.next! })).reviews.map((review) => review.id)).toEqual(all.slice(REVIEWS_PAGE_SIZE, 2 * REVIEWS_PAGE_SIZE));
    // A cursor of the reader's order is refused where it contradicts the rest.
    for (const asked of [{ order: "newest" }, { tab: "thoughts" as const }]) {
      const response = await ask(MARA, { ...asked, after: forReader.next! });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
  });

  it("refuses a cursor of the reader's order that it did not make", async () => {
    await addLog(TESS, 1);
    const place = `2026-12-20~2026-12-22T10:00:00.123456Z~${id(1)}`;
    for (const real of [`f~${place}`, `e~${place}`, place]) expect((await ask(MARA, { after: real })).status, real).toBe(200);
    for (const cursor of [`x~${place}`, `F~${place}`, `~${place}`, `f~f~${place}`, `true~${place}`, `f~${place}~e`, `f'~${place}`, `f~2026-02-30~2026-12-22T10:00:00.123456Z~${id(1)}`]) {
      const response = await ask(MARA, { after: cursor });
      expect(response.status, cursor).toBe(400);
      expect(await response.json()).toEqual(CHECK);
    }
  });

  // WHAT HAPPENS WHEN A FOLLOW CHANGES BETWEEN TWO PAGES (see publicReviewsOf): the next page is what comes after
  // the cursor in the order as it now stands. It never fails. A review whose writer changed group may come twice
  // or not at all until the film is read from the top again, and no other review is repeated or lost.
  describe("when a follow changes between two pages", () => {
    beforeEach(manyReviews);

    /** Reads page one, lets `change` happen, then reads on to the end with the cursors it is given. */
    async function readAcross(change: () => Promise<unknown>): Promise<string[]> {
      const first = await page(MARA);
      await change();
      const ids = first.reviews.map((review) => review.id);
      let after = first.next;
      while (after !== null) {
        const next = await page(MARA, { after });
        ids.push(...next.reviews.map((review) => review.id));
        after = next.next;
      }
      return ids;
    }
    const idsOf = (person: string) => sql<{ id: string }>("select id from logs where user_id = $1", [person]).then((rows) => rows.map((row) => row.id));

    it("gives the unfollowed writer's reviews again among everyone else, and every other review exactly once", async () => {
      await follow(MARA, TESS);
      const ids = await readAcross(() => unfollow(MARA, TESS));
      const tess = await idsOf(TESS);

      // Page one was all Tess's. They come again, in their newest-first places, with her reviews not yet shown.
      const seenTwice = ids.filter((one, at) => ids.indexOf(one) !== at);
      expect(seenTwice.sort()).toEqual(ids.slice(0, REVIEWS_PAGE_SIZE).sort());
      expect(seenTwice.every((one) => tess.includes(one))).toBe(true);
      // Nothing is lost: every review is there, and after page one the order is plain newest first.
      expect(new Set(ids).size).toBe(count);
      expect(ids.slice(REVIEWS_PAGE_SIZE)).toEqual(await listed(MARA, { order: "newest" }));
    });

    it("leaves out the newly followed writer's reviews once the followed are passed, and repeats nothing", async () => {
      // Nobody is followed, so page one ends after the followed, among everyone.
      const ids = await readAcross(() => follow(MARA, OLGA));
      const olga = await idsOf(OLGA);

      expect(new Set(ids).size).toBe(ids.length);
      const missed = Array.from({ length: count }, (_, at) => id(at + 1)).filter((one) => !ids.includes(one));
      expect(missed.length).toBeGreaterThan(0);
      expect(missed.every((one) => olga.includes(one))).toBe(true);
      // Olga's that page one already showed stay shown once, and the rest of hers are the only ones missing.
      expect([...ids, ...missed].sort()).toEqual(Array.from({ length: count }, (_, at) => id(at + 1)).sort());
      // Read from the top again, every review is there once, hers first.
      const again = await listed(MARA);
      expect(new Set(again).size).toBe(count);
      expect(again.slice(0, olga.length).sort()).toEqual([...olga].sort());
    });

    it("brings a newly followed writer's reviews forward while the followed are still being read", async () => {
      await follow(MARA, TESS);
      const ids = await readAcross(() => follow(MARA, INES));
      const ines = await idsOf(INES);

      // Nothing comes twice. Ines's that are older than where page one ended come next, among the followed.
      expect(new Set(ids).size).toBe(ids.length);
      const missed = Array.from({ length: count }, (_, at) => id(at + 1)).filter((one) => !ids.includes(one));
      expect(missed.every((one) => ines.includes(one))).toBe(true);
      const firstOfOlga = ids.findIndex((one) => !followedOnes.map(id).includes(one) && !ines.includes(one));
      expect(ids.slice(firstOfOlga).some((one) => ines.includes(one))).toBe(false);
    });
  });
});

describe("what a follow never does", () => {
  it("never changes another reader's order, or anything else they are sent", async () => {
    await fiveReviews();
    const before = { olga: await everyByte(OLGA), ines: await everyByte(INES), tess: await everyByte(TESS) };

    // Mara follows Tess, and Tess follows Mara back and follows Ines.
    await follow(MARA, TESS);
    await follow(TESS, MARA);
    await follow(TESS, INES);
    expect(await listed(MARA)).not.toEqual(NEWEST);

    // Olga and Ines follow nobody. That others follow or are followed changes not one byte of what they get.
    expect(await everyByte(OLGA)).toBe(before.olga);
    expect(await everyByte(INES)).toBe(before.ines);
    // Tess is followed by Mara and is not told: her order moves only for whom she follows herself.
    expect(await listed(TESS)).toEqual([3, 1, 2, 4, 5].map(id));
    expect(before.tess).not.toContain("followed");
  });

  it("marks a review as by a followed writer for the reader who follows them, and for nobody else", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    // Being followed by a writer is not following them.
    await follow(OLGA, MARA);

    const marked = (answer: ReviewsAnswer) => answer.reviews.filter((review) => review.followed).map((review) => review.id);
    expect(marked(await page(MARA))).toEqual([2, 4].map(id));
    expect(marked(await page(MARA, { order: "newest" }))).toEqual([2, 4].map(id));
    for (const other of [OLGA, INES, TESS]) {
      const body = await (await ask(other)).text();
      expect(body, other).not.toContain("followed");
    }
    // Nothing but true or nothing: a review by anyone else has no such field at all.
    const [, , third] = (await page(MARA)).reviews;
    expect(third).not.toHaveProperty("followed");
  });

  it("never shows a review a block hides, whoever follows whom", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    await follow(MARA, INES);
    // The follows were made before the blocks, and are still there.
    await block(MARA, TESS);
    await block(INES, MARA);

    expect(await listed(MARA)).toEqual([1, 5].map(id));
    expect(await listed(MARA, { order: "newest" })).toEqual([1, 5].map(id));
    const body = await everyByte(MARA);
    for (const hidden of [2, 3, 4]) expect(body).not.toContain(id(hidden));
    expect(body).not.toContain("followed");
    // A third person reads them as ever.
    expect(await listed(OLGA)).toEqual(NEWEST);
  });

  it("never shows a followed writer's private, only-me or removed review, or one with no words", async () => {
    const WORDS = "Nobody else may read this sentence.";
    await addLog(TESS, 1, { review: WORDS, review_private: true });
    await addLog(TESS, 2, { review: WORDS, only_me: true });
    await addLog(TESS, 3, { review: WORDS, review_removed_at: "2026-12-21T09:00:00Z" });
    await addLog(TESS, 4, { review: "" });
    await addLog(TESS, 5, { watched_on: "2026-12-01" });
    await addLog(OLGA, 6);
    await follow(MARA, TESS);

    for (const asked of [{}, { order: "newest" }, { tab: "thoughts" as const }]) {
      const body = await everyByte(MARA, asked);
      expect(body).not.toContain(WORDS);
      for (const hidden of [1, 2, 3, 4]) expect(body).not.toContain(id(hidden));
    }
    expect(await listed(MARA)).toEqual([5, 6].map(id));
  });

  it("never shows a followed writer who has no username", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    await sql("update profiles set username = null where id = $1", [TESS]);
    expect(await listed(MARA)).toEqual([1, 3, 5].map(id));
  });

  it("tells everything between the server and the reader to keep no copy, in either order", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    for (const asked of [{}, { order: "newest" }, { tab: "thoughts" as const }]) {
      expect((await ask(MARA, asked)).headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("refuses a visitor who is not signed in, in either order", async () => {
    await fiveReviews();
    for (const asked of [{}, { order: "newest" }]) {
      const response = await ask(null, asked);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });
});

describe("what the film page and the review page are given", () => {
  const ids = (reviews: { id: string }[]) => reviews.map((review) => review.id);

  it("gives the film page the reader's order, and newest first beside it only when that is another order", async () => {
    await fiveReviews();
    test.signedInAs = MARA;
    const plain = await getSavedFilmReviews({ tmdbId: 1398 });
    expect(ids(plain.reviews.reviews)).toEqual(NEWEST);
    expect(plain).not.toHaveProperty("newest");

    await follow(MARA, TESS);
    const ordered = await getSavedFilmReviews({ tmdbId: 1398 });
    expect(ids(ordered.reviews.reviews)).toEqual([2, 4, 1, 3, 5].map(id));
    expect(ordered.reviews.reviews.map((review) => review.followed ?? false)).toEqual([true, true, false, false, false]);
    expect(ids(ordered.newest!.reviews)).toEqual(NEWEST);

    // Another reader's page is as it was.
    test.signedInAs = OLGA;
    expect(await getSavedFilmReviews({ tmdbId: 1398 })).toEqual(JSON.parse(JSON.stringify(await getSavedFilmReviews({ tmdbId: 1398 }))));
    expect(ids((await getSavedFilmReviews({ tmdbId: 1398 })).reviews.reviews)).toEqual(NEWEST);
    expect(JSON.stringify(await getSavedFilmReviews({ tmdbId: 1398 }))).not.toContain("followed");
  });

  it("gives no second order when the followed writer's reviews are the newest anyway", async () => {
    await fiveReviews();
    await follow(MARA, OLGA);
    await sql("delete from logs where id = $1", [id(5)]);
    test.signedInAs = MARA;
    const saved = await getSavedFilmReviews({ tmdbId: 1398 });
    expect(ids(saved.reviews.reviews)).toEqual([1, 2, 3, 4].map(id));
    expect(saved).not.toHaveProperty("newest");
  });

  it("gives the review page its previous and next in the order the film page starts in", async () => {
    await fiveReviews();
    await follow(MARA, TESS);
    test.signedInAs = MARA;
    expect(ids((await getSavedReview(id(1)))!.filmReviews)).toEqual([2, 4, 1, 3, 5].map(id));
  });
});
