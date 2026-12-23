import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { getSavedFilmReviews, getSavedReview, reviewsAreSaved } from "./source";

// What the film page and the review page get of other people's reviews, against a real Postgres with our real
// migrations in it. Only the sign-in is made up.

const test = vi.hoisted(() => ({ configured: true, signedInAs: null as string | null }) as {
  database: TestDatabase;
  configured: boolean;
  signedInAs: string | null;
});

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => test.configured,
  getDatabase: () => test.database,
}));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// Outside a request there is nothing to keep an answer for, so each call asks again.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <Work>(work: Work) => work }));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const PUBLIC = "00000000-0000-4000-8000-000000000001";
const PRIVATE = "00000000-0000-4000-8000-000000000002";
const DID_NOT_FINISH = "00000000-0000-4000-8000-000000000003";

beforeAll(async () => {
  test.database = await testDatabase();
  for (const person of [TESS, MARA]) await addAccount(test.database, person);
  const film = await addFilm(test.database, 1398, { title: "Stalker" });
  const query = (text: string, values: unknown[]) => test.database.$client.query(text, values);
  await query("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara')", [TESS, MARA]);
  await query(
    `insert into logs (id, user_id, film_id, watched_on, rating, review, review_private, did_not_finish, watched_with) values
       ($1, $4, $5, '2026-12-20', 4, 'Quiet and exact.', false, false, 'Ingrid'),
       ($2, $4, $5, '2026-12-01', 2, 'Kept to myself.', true, false, null),
       ($3, $4, $5, '2026-11-01', null, 'Left at the hour mark.', false, true, null)`,
    [PUBLIC, PRIVATE, DID_NOT_FINISH, TESS, film],
  );
});

beforeEach(() => void Object.assign(test, { configured: true, signedInAs: MARA }));

describe("reviewsAreSaved", () => {
  it("is true only for a film TMDB knows, on a copy with a database", () => {
    expect(reviewsAreSaved({ tmdbId: 1398 })).toBe(true);
    // A made-up film has no row, so it keeps the demo's reviews.
    expect(reviewsAreSaved({})).toBe(false);
    test.configured = false;
    expect(reviewsAreSaved({ tmdbId: 1398 })).toBe(false);
  });
});

describe("getSavedFilmReviews", () => {
  it("gives another person the public reviews as the pages draw them, newest first, and no private one", async () => {
    expect(await getSavedFilmReviews({ tmdbId: 1398 })).toEqual({
      reviews: [
        { id: PUBLIC, filmId: "tmdb-1398", author: "tess", rating: 4, text: "Quiet and exact.", watchedOn: "2026-12-20", rewatch: true },
        { id: DID_NOT_FINISH, filmId: "tmdb-1398", author: "tess", text: "Left at the hour mark.", watchedOn: "2026-11-01", didNotFinish: true },
      ],
      next: null,
    });
  });

  it("gives nobody's reviews to a person who is not signed in", async () => {
    test.signedInAs = null;
    expect(await getSavedFilmReviews({ tmdbId: 1398 })).toEqual({ reviews: [], next: null });
  });
});

describe("getSavedReview", () => {
  it("gives another person a public review, with its film and how many reviews the film has for them", async () => {
    expect(await getSavedReview(PUBLIC)).toMatchObject({ tmdbId: 1398, filmReviewCount: 2, review: { id: PUBLIC, author: "tess", text: "Quiet and exact." } });
  });

  it("gives nothing for a private review, one that does not exist, an id that is not one, or a person who is not signed in", async () => {
    expect(await getSavedReview(PRIVATE)).toBeNull();
    expect(await getSavedReview("00000000-0000-4000-8000-000000000404")).toBeNull();
    expect(await getSavedReview("r0")).toBeNull();
    test.signedInAs = null;
    expect(await getSavedReview(PUBLIC)).toBeNull();
  });

  it("gives nothing for the reader's own review, which their own screen draws from their log", async () => {
    test.signedInAs = TESS;
    expect(await getSavedReview(PUBLIC)).toBeNull();
    expect(await getSavedReview(PRIVATE)).toBeNull();
  });
});
