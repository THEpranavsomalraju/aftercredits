import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BURST_WINDOW_HOURS,
  EVERYONE_MIN_RATINGS,
  EVERYONE_FALLBACK_MEAN,
  EVERYONE_START_RATINGS,
  RATER_FULL_WEIGHT_FILMS,
  RATER_MIN_WEIGHT,
  RATER_ONE_EXTREME_WEIGHT,
} from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import type { Film } from "@/lib/films/types";
import { totalRatings } from "./breakdown";
import { readEveryone, readSiteMean, savedEveryone, withSavedScore } from "./saved";
import { getScoreBreakdown } from "./source";

// These run against a real Postgres with our real migrations in it: the queries that read a film's ratings and
// each rater's history. The sums themselves are tested in ./measures.test.ts.

const test = vi.hoisted(() => ({ fails: false }) as { database: TestDatabase; fails: boolean });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => {
    if (test.fails) throw new Error("The database is down.");
    return test.database;
  },
}));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-23T12:00:00Z");
const LONG_AGO = "2026-06-01T00:00:00Z";
/** TMDB's 7.6 out of 10 is 3.8 stars. */
const START = 3.8;

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

let people = 0;
/** A new person with no logs. */
async function person(): Promise<string> {
  people += 1;
  const id = `00000000-0000-4000-8000-${String(people).padStart(12, "0")}`;
  await addAccount(database, id);
  await sql("insert into profiles (id) values ($1)", [id]);
  return id;
}

let filmsMade = 0;
/** A film that opened in 1979, with a TMDB average of 3.8 stars from plenty of votes, unless told otherwise. */
async function film(more: { releaseDate?: string | null; facts?: object } = {}): Promise<{ row: string; tmdbId: number }> {
  filmsMade += 1;
  const tmdbId = 1000 + filmsMade;
  const row = await addFilm(database, tmdbId);
  await sql("update films set release_date = $2, facts = $3 where id = $1", [
    row,
    more.releaseDate === undefined ? "1979-05-25" : more.releaseDate,
    JSON.stringify(more.facts ?? { tmdbRating: { average: 7.6, votes: 4000 } }),
  ]);
  return { row, tmdbId };
}

type Viewing = { rating?: number; receivedAt?: string; didNotFinish?: true; onlyMe?: true; rewatch?: true; watchedOn?: string };
async function log(who: string, filmRow: string, viewing: Viewing = {}): Promise<void> {
  await sql(
    "insert into logs (user_id, film_id, rating, received_at, did_not_finish, only_me, rewatch, watched_on) values ($1, $2, $3, $4, $5, $6, $7, $8)",
    [who, filmRow, viewing.rating ?? null, viewing.receivedAt ?? LONG_AGO, Boolean(viewing.didNotFinish), Boolean(viewing.onlyMe), Boolean(viewing.rewatch), viewing.watchedOn ?? null],
  );
}

/** Other films a person rated, so they have a history. One rating each, in the order given. */
let fillers: string[] = [];
async function history(who: string, ratings: number[]): Promise<void> {
  for (const [index, rating] of ratings.entries()) await log(who, fillers[index], { rating });
}
/** A person who has rated plenty of films along the scale, so their rating counts in full. */
async function seasoned(): Promise<string> {
  const who = await person();
  await history(who, [1, 2, 2.5, 3, 3, 3.5, 4, 4, 4.5, 5]);
  return who;
}

/** The score a list of ratings and weights gives, from the same start as the films here. */
const expected = (weighted: [rating: number, weight: number][], start = START) =>
  (EVERYONE_START_RATINGS * start + weighted.reduce((sum, [rating, weight]) => sum + rating * weight, 0)) /
  (EVERYONE_START_RATINGS + weighted.reduce((sum, [, weight]) => sum + weight, 0));

beforeAll(async () => {
  database = test.database = await testDatabase();
  fillers = [];
  for (let index = 0; index < 30; index++) fillers.push(await addFilm(database, 100 + index));
});
beforeEach(() => void (test.fails = false));
afterEach(() => vi.unstubAllEnvs());

describe("readEveryone", () => {
  it("is null for a film we have not saved", async () => {
    expect(await readEveryone(999_999, NOW)).toBeNull();
  });

  it("is where the score starts, from no ratings, for a film nobody has rated", async () => {
    const { tmdbId } = await film();
    expect(await readEveryone(tmdbId, NOW)).toMatchObject({ score: START, startsFrom: "tmdb", ratings: 0, didNotFinish: 0, watchedAgain: 0 });
  });

  it("counts one rating for each person, a private one too, and none for a film they did not finish", async () => {
    const { row, tmdbId } = await film();
    const [ana, ben, cai, dee] = [await seasoned(), await seasoned(), await seasoned(), await seasoned()];
    // Ana watched it twice. The later viewing is her rating.
    await log(ana, row, { rating: 2, watchedOn: "2020-01-01" });
    await log(ana, row, { rating: 4, watchedOn: "2024-01-01" });
    await log(ben, row, { rating: 5, onlyMe: true });
    await log(cai, row, { rating: 0.5, didNotFinish: true });
    await log(dee, row, { rating: 3.5, rewatch: true });

    const everyone = (await readEveryone(tmdbId, NOW))!;
    expect(everyone.ratings).toBe(3);
    expect(everyone.spread.filter((one) => one.count > 0)).toEqual([
      { rating: 3.5, count: 1 },
      { rating: 4, count: 1 },
      { rating: 5, count: 1 },
    ]);
    expect(everyone.score).toBeCloseTo(expected([[4, 1], [5, 1], [3.5, 1]]));
    expect(everyone.didNotFinish).toBe(1);
    // Ana logged it twice, and Dee's one log says it was a rewatch.
    expect(everyone.watchedAgain).toBe(2);
  });

  it("weighs each rating by its rater’s own history, and by nobody else’s", async () => {
    const { row, tmdbId } = await film();
    const full = await seasoned();
    // Their first rating ever.
    const brandNew = await person();
    // Halfway to a full rating: this film is their fifth.
    const halfway = await person();
    await history(halfway, [2, 3, 4, 5]);
    // Twenty films, all but this one at half a star.
    const oneNote = await person();
    await history(oneNote, Array.from({ length: 19 }, () => 0.5));
    // Harsh, and along the scale: full weight.
    const tough = await person();
    await history(tough, [0.5, 0.5, 1, 1, 1.5, 1.5, 2, 2, 2.5, 3, 3.5]);

    await log(full, row, { rating: 4 });
    await log(brandNew, row, { rating: 0.5 });
    await log(halfway, row, { rating: 3 });
    await log(oneNote, row, { rating: 0.5 });
    await log(tough, row, { rating: 1.5 });

    const everyone = (await readEveryone(tmdbId, NOW))!;
    expect(everyone.ratings).toBe(5);
    expect(everyone.score).toBeCloseTo(
      expected([
        [4, 1],
        [0.5, RATER_MIN_WEIGHT],
        [3, 5 / RATER_FULL_WEIGHT_FILMS],
        [0.5, RATER_ONE_EXTREME_WEIGHT],
        [1.5, 1],
      ]),
    );
  });

  it("does not count a film twice in a history for being watched twice, or count unfinished films", async () => {
    const { row, tmdbId } = await film();
    const who = await person();
    // Nine viewings of one other film, and nine films they did not finish: still a history of one film beside this one.
    for (let index = 0; index < 9; index++) await log(who, fillers[0], { rating: 3 });
    for (let index = 1; index < 10; index++) await log(who, fillers[index], { rating: 3, didNotFinish: true });
    await log(who, row, { rating: 5 });

    expect((await readEveryone(tmdbId, NOW))!.score).toBeCloseTo(expected([[5, RATER_MIN_WEIGHT]]));
  });

  it("counts no rating before the film’s first day, and all of them from that day", async () => {
    const { row, tmdbId } = await film({ releaseDate: "2027-01-02" });
    for (const rating of [0.5, 0.5, 5]) await log(await seasoned(), row, { rating });

    const before = (await readEveryone(tmdbId, NOW))!;
    expect(before).toMatchObject({ ratings: 0, score: START, waiting: { notScreened: 3, burst: 0 } });
    expect(totalRatings(before.spread)).toBe(0);

    const after = (await readEveryone(tmdbId, Date.parse("2027-01-02T00:00:00Z")))!;
    expect(after).toMatchObject({ ratings: 3, waiting: { notScreened: 0, burst: 0 } });
    // The rows were never touched.
    expect(await sql("select 1 from logs where film_id = $1", [row])).toHaveLength(3);
  });

  it("takes a premiere before the release date as the first day, and counts nothing for a film with no day", async () => {
    const facts = { tmdbRating: { average: 7.6, votes: 4000 }, earliestPremiere: { place: "", date: "2026-09-01" } };
    const festival = await film({ releaseDate: "2027-03-01", facts });
    await log(await seasoned(), festival.row, { rating: 4 });
    expect((await readEveryone(festival.tmdbId, NOW))!.ratings).toBe(1);

    const undated = await film({ releaseDate: null });
    await log(await seasoned(), undated.row, { rating: 4 });
    expect(await readEveryone(undated.tmdbId, NOW)).toMatchObject({ ratings: 0, waiting: { notScreened: 1 } });
  });

  it("holds a burst of new accounts at one end for a day, then lets it in", async () => {
    const { row, tmdbId } = await film();
    const regular = await seasoned();
    await log(regular, row, { rating: 4 });
    for (let index = 0; index < 12; index++) {
      await log(await person(), row, { rating: 0.5, receivedAt: new Date(NOW - index * 60_000).toISOString() });
    }

    const during = (await readEveryone(tmdbId, NOW))!;
    expect(during).toMatchObject({ ratings: 1, waiting: { notScreened: 0, burst: 12 } });
    expect(during.score).toBeCloseTo(expected([[4, 1]]));

    const after = (await readEveryone(tmdbId, NOW + (BURST_WINDOW_HOURS + 1) * HOUR))!;
    expect(after).toMatchObject({ ratings: 13, waiting: { burst: 0 } });
    expect(await sql("select 1 from logs where film_id = $1", [row])).toHaveLength(13);
  });

  it("starts from the site’s average when TMDB has too few votes, and asks for it only then", async () => {
    const siteMean = vi.fn(async () => 3.4);
    const obscure = await film({ facts: { tmdbRating: { average: 9.8, votes: 3 } } });
    expect(await readEveryone(obscure.tmdbId, NOW, siteMean)).toMatchObject({ score: 3.4, startsFrom: "site" });
    expect(siteMean).toHaveBeenCalledTimes(1);

    const known = await film();
    await readEveryone(known.tmdbId, NOW, siteMean);
    expect(siteMean).toHaveBeenCalledTimes(1);
  });
});

describe("readSiteMean", () => {
  it("is the fallback while the site has too few ratings for its own average to mean much", async () => {
    expect(await readSiteMean()).toBe(EVERYONE_FALLBACK_MEAN);
  });

  it("is the average of every finished rating once there are enough", async () => {
    const before = await sql<{ sum: number; ratings: number }>(
      "select sum(rating)::float8 as sum, count(*)::int as ratings from logs where rating is not null and not did_not_finish",
    );
    const who = await person();
    await sql("insert into logs (user_id, film_id, rating) select $1, $2, 2 from generate_series(1, 600)", [who, fillers[0]]);
    await sql("insert into logs (user_id, film_id, rating, did_not_finish) select $1, $2, 5, true from generate_series(1, 50)", [who, fillers[0]]);
    expect(await readSiteMean()).toBeCloseTo((before[0].sum + 1200) / (before[0].ratings + 600));
  });
});

describe("savedEveryone, withSavedScore and getScoreBreakdown", () => {
  const shown = (tmdbId?: number): Film => ({
    id: "a-film",
    title: "A film",
    director: "",
    year: 1979,
    runtime: 100,
    genre: "",
    synopsis: "",
    accent: "#ffffff",
    everyoneScore: 0,
    ratingCount: 0,
    ...(tmdbId !== undefined && { tmdbId }),
  });

  it("leave a film as it was where there is no database", async () => {
    const { row, tmdbId } = await film();
    await log(await seasoned(), row, { rating: 4 });
    expect(await savedEveryone(tmdbId)).toBeNull();
    expect(await withSavedScore(shown(tmdbId))).toEqual(shown(tmdbId));
    // Without a database the panel has only the demo's numbers, and this film has none.
    expect(await getScoreBreakdown(shown(tmdbId))).toBeNull();
  });

  it("give a saved film its score, its number of ratings and its chart", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://test");
    const { row, tmdbId } = await film();
    // Exactly the minimum, all fours, and under the number that would be trimmed.
    for (let index = 0; index < EVERYONE_MIN_RATINGS; index++) await log(await seasoned(), row, { rating: 4 });
    await log(await seasoned(), row, { didNotFinish: true });

    const scored = await withSavedScore(shown(tmdbId));
    expect(scored.ratingCount).toBe(EVERYONE_MIN_RATINGS);
    expect(scored.everyoneScore).toBeCloseTo(expected([[4, EVERYONE_MIN_RATINGS]]));

    const breakdown = (await getScoreBreakdown(scored))!;
    expect(totalRatings(breakdown.ratings)).toBe(scored.ratingCount);
    expect(breakdown).toMatchObject({ didNotFinish: 1, watchedAgain: 0, following: [], startsFrom: "tmdb" });
    // The viewer's own rating is marked by the browser, from their own log.
    expect(breakdown.yours).toBeUndefined();
  });

  it("answer on the live site too, with real ratings and never the demo’s", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://test");
    vi.stubEnv("VERCEL_ENV", "production");
    const { row, tmdbId } = await film();
    for (let index = 0; index < EVERYONE_MIN_RATINGS; index++) await log(await seasoned(), row, { rating: 2 });
    expect(totalRatings((await getScoreBreakdown(shown(tmdbId)))!.ratings)).toBe(EVERYONE_MIN_RATINGS);
  });

  it("send nothing about a film’s ratings one under the minimum, where a chart would give away a private rating", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://test");
    const { row, tmdbId } = await film();
    for (let index = 0; index < EVERYONE_MIN_RATINGS - 1; index++) await log(await seasoned(), row, { rating: 4, ...(index === 0 && { onlyMe: true as const }) });

    // The count is on the film, so the page knows to show TMDB's average. The ratings themselves stay on the server.
    expect((await withSavedScore(shown(tmdbId))).ratingCount).toBe(EVERYONE_MIN_RATINGS - 1);
    expect(await getScoreBreakdown(shown(tmdbId))).toBeNull();
  });

  it("leave alone a film we have not saved, a film with no TMDB id, and a film nobody has rated", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://test");
    expect(await withSavedScore(shown(999_998))).toEqual(shown(999_998));
    expect(await withSavedScore(shown())).toEqual(shown());
    const { tmdbId } = await film();
    expect(await getScoreBreakdown(shown(tmdbId))).toBeNull();
  });

  it("show the film without a score when the database does not answer", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://test");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { tmdbId } = await film();
    test.fails = true;
    expect(await savedEveryone(tmdbId)).toBeNull();
    expect(await withSavedScore(shown(tmdbId))).toEqual(shown(tmdbId));
    expect(await getScoreBreakdown(shown(tmdbId))).toBeNull();
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
});
