import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as oneReview } from "@/app/api/v1/reviews/[id]/route";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { saveOutcome } from "@/lib/reviews/check/saved";
import { answered } from "@/lib/reviews/check/test-checks";
import { getSavedFilmReviews, getSavedReview } from "@/lib/reviews/source";
import { reviewAnswerSchema, reviewsAnswerSchema } from "@/lib/reviews/wire";
import { GET as filmReviews } from "./route";

// The two tabs of a film's reviews (#44), against a real Postgres with our real migrations in it. Only the
// sign-in is made up, and no model is asked: each check is stored as the check itself stores it. Tess and Olga
// write, Mara reads.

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
const STALKER = "tmdb-1398";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const words = (n: number) => `Review number ${n}.`;
let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** Puts a log straight into the table: a public review of Stalker by Tess unless `columns` says otherwise. */
async function addLog(n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: TESS, film_id: film, watched_on: "2026-12-20", rating: 4, review: words(n), ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}

/** The ids one tab gives a person, over as many pages as there are. */
async function tab(which: "reviews" | "thoughts" | null, person = MARA): Promise<string[]> {
  test.signedInAs = person;
  const ids: string[] = [];
  let after: string | null = null;
  do {
    const query = new URLSearchParams({ ...(which && { tab: which }), ...(after && { after }) });
    const response = await filmReviews(new Request(`http://localhost/api/v1/films/${STALKER}/reviews?${query}`), { params: Promise.resolve({ filmId: STALKER }) });
    expect(response.status).toBe(200);
    const page = reviewsAnswerSchema.parse(await response.json());
    ids.push(...page.reviews.map((review) => review.id));
    after = page.next;
  } while (after !== null);
  return ids.sort();
}

beforeAll(async () => {
  database = await testDatabase();
  for (const person of [TESS, MARA, OLGA]) await addAccount(database, person);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
});

beforeEach(async () => {
  Object.assign(test, { database, signedInAs: MARA });
  await sql("delete from profiles");
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara'), ($3, 'olga')", [TESS, MARA, OLGA]);
  await sql("delete from rate_limits");
  countAgain();
});

describe("which tab a review sits in", () => {
  it("is Reviews when the check found all three, and Thoughts when it answered and did not", async () => {
    await saveOutcome(await addLog(1), words(1), answered());
    await saveOutcome(await addLog(2), words(2), answered({ specific: null }));
    await saveOutcome(await addLog(3), words(3), answered({ reaction: null }));
    await saveOutcome(await addLog(4), words(4), answered({ film: null, reaction: null, specific: null }));

    expect(await tab("reviews")).toEqual([id(1)]);
    expect(await tab("thoughts")).toEqual([id(2), id(3), id(4)]);
  });

  it("is Reviews for every review with no answers, so none is out of sight while it waits", async () => {
    // Never asked about.
    await addLog(1);
    // The check could not read it.
    await saveOutcome(await addLog(2), words(2), { checked: false, reason: "timeout", tokens: null });
    await saveOutcome(await addLog(3), words(3), { checked: false, reason: "refusal", tokens: null });
    await saveOutcome(await addLog(4), words(4), { checked: false, reason: "daily-cap", tokens: null });
    // Edited since it was asked about: the answers are about other words.
    await saveOutcome(await addLog(5), words(5), answered({ specific: null }));
    await sql("update logs set review = 'New words entirely.' where id = $1", [id(5)]);

    expect(await tab("reviews")).toEqual([id(1), id(2), id(3), id(4), id(5)]);
    expect(await tab("thoughts")).toEqual([]);
  });

  it("stays where it is when the same words were answered under an older prompt or model", async () => {
    await saveOutcome(await addLog(1), words(1), answered({ specific: null }));
    await sql("update review_checks set prompt_version = 'an-older-one', model = 'an-older-model'");
    expect(await tab("thoughts")).toEqual([id(1)]);
  });

  it("is Reviews when the address names no tab", async () => {
    await saveOutcome(await addLog(1), words(1), answered());
    await saveOutcome(await addLog(2), words(2), answered({ specific: null }));
    expect(await tab(null)).toEqual([id(1)]);
  });

  it("refuses a tab that is neither", async () => {
    const response = await filmReviews(new Request(`http://localhost/api/v1/films/${STALKER}/reviews?tab=hidden`), { params: Promise.resolve({ filmId: STALKER }) });
    expect(response.status).toBe(400);
  });
});

describe("nothing is hidden, and nothing private is shown", () => {
  it("holds every review a reader may read in exactly one of the two tabs", async () => {
    for (let n = 1; n <= 9; n += 1) {
      await addLog(n, { user_id: n % 2 ? TESS : OLGA });
      if (n % 3 === 0) await saveOutcome(id(n), words(n), answered({ reaction: null }));
      if (n % 3 === 1) await saveOutcome(id(n), words(n), answered());
    }
    const [reviews, thoughts] = [await tab("reviews"), await tab("thoughts")];
    expect(thoughts).toEqual([id(3), id(6), id(9)]);
    expect([...reviews, ...thoughts].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(id));
  });

  it("puts a private or removed text in neither tab, whatever a check stored about it", async () => {
    await saveOutcome(await addLog(1), words(1), answered({ specific: null }));
    await saveOutcome(await addLog(2), words(2), answered({ specific: null }));
    await saveOutcome(await addLog(3), words(3), answered({ specific: null }));
    await saveOutcome(await addLog(4), words(4), answered());
    await saveOutcome(await addLog(5), words(5), answered({ specific: null }));
    // Hidden after the check, by each road. The rows the check stored are still there.
    await sql("update logs set review_private = true where id = $1", [id(1)]);
    await sql("update logs set only_me = true where id = $1", [id(2)]);
    await sql("update logs set review_removed_at = now() where id = $1", [id(3)]);
    await sql("update logs set review_private = true where id = $1", [id(4)]);
    expect(await sql("select 1 from review_checks")).toHaveLength(5);

    expect(await tab("reviews")).toEqual([]);
    expect(await tab("thoughts")).toEqual([id(5)]);
    // Not to their writer either, from this route.
    expect(await tab("thoughts", TESS)).toEqual([id(5)]);
    expect(await getSavedFilmReviews({ tmdbId: 1398 })).toMatchObject({ thoughts: { counts: { reviews: 0, thoughts: 1 } } });
  });

  it("keeps a writer across a block out of both tabs and both counts", async () => {
    await saveOutcome(await addLog(1), words(1), answered({ specific: null }));
    await saveOutcome(await addLog(2, { user_id: OLGA }), words(2), answered({ specific: null }));
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [TESS, MARA]);
    expect(await tab("thoughts")).toEqual([id(2)]);
    expect((await getSavedFilmReviews({ tmdbId: 1398 })).thoughts?.counts).toEqual({ reviews: 0, thoughts: 1 });
    await sql("delete from blocks");
  });
});

describe("what the film page is given", () => {
  it("has no Thoughts at all for a film with none, so no empty tab is drawn", async () => {
    await saveOutcome(await addLog(1), words(1), answered());
    await addLog(2);
    const page = await getSavedFilmReviews({ tmdbId: 1398 });
    expect(page.thoughts).toBeUndefined();
    expect(page.reviews.reviews.map((review) => review.id).sort()).toEqual([id(1), id(2)]);
  });

  it("has the first page of each tab, how many each holds, and which of the reader's own sit in Thoughts", async () => {
    await saveOutcome(await addLog(1), words(1), answered());
    await saveOutcome(await addLog(2), words(2), answered({ specific: null }));
    await saveOutcome(await addLog(3, { user_id: MARA }), words(3), answered({ reaction: null }));
    await saveOutcome(await addLog(4, { user_id: MARA }), words(4), answered());

    const page = await getSavedFilmReviews({ tmdbId: 1398 });
    expect(page.reviews.reviews.map((review) => review.id).sort()).toEqual([id(1), id(4)]);
    expect(page.thoughts?.reviews.map((review) => review.id).sort()).toEqual([id(2), id(3)]);
    expect(page.thoughts?.counts).toEqual({ reviews: 2, thoughts: 2 });
    // Mara's own, and never Tess's.
    expect(page.thoughts?.mine).toEqual([id(3)]);
  });

  it("says which tab one review sits in, and counts its neighbours from that tab only", async () => {
    await saveOutcome(await addLog(1), words(1), answered());
    await saveOutcome(await addLog(2), words(2), answered({ specific: null }));
    await saveOutcome(await addLog(3, { user_id: OLGA }), words(3), answered({ specific: null }));

    const inThoughts = await getSavedReview(id(2));
    expect(inThoughts).toMatchObject({ tab: "thoughts", filmReviewCount: 2 });
    expect(inThoughts?.filmReviews.map((review) => review.id).sort()).toEqual([id(2), id(3)]);
    expect(await getSavedReview(id(1))).toMatchObject({ tab: "reviews", filmReviewCount: 1 });

    const opened = await oneReview(new Request(`http://localhost/api/v1/reviews/${id(2)}`), { params: Promise.resolve({ id: id(2) }) });
    expect(reviewAnswerSchema.parse(await opened.json())).toMatchObject({ tab: "thoughts", mine: false });
  });
});
