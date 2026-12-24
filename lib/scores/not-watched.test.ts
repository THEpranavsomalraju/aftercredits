import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countedRatings } from "@/lib/logs/saved";
import { sayIWatched } from "@/lib/reviews/check/mine";
import { saveOutcome } from "@/lib/reviews/check/saved";
import { answered } from "@/lib/reviews/check/test-checks";
import { readEveryone } from "./saved";

// A rating whose public review says the film was not watched is left out of the Everyone score, as a viewing
// marked "Did not finish" is, until its writer says "I watched it" (#44). Against a real Postgres with our real
// migrations in it. No model is asked: each check is stored as the check itself stores it.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), getDatabase: () => test.database }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const NOW = Date.parse("2026-12-23T12:00:00Z");
const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const SAYS_SO = "Never saw it, one star anyway.";
const QUOTE = "Never saw it";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let database: TestDatabase;
let film = "";
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** Puts a log straight into the table, as Tess: a one-star public review of the film that says she never saw it, unless `columns` says otherwise. */
async function addLog(n: number, columns: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = { id: id(n), user_id: TESS, film_id: film, watched_on: "2026-12-20", rating: 1, review: SAYS_SO, received_at: "2026-06-01T00:00:00Z", ...columns };
  const names = Object.keys(row);
  await sql(`insert into logs (${names.join(", ")}) values (${names.map((_, at) => `$${at + 1}`).join(", ")})`, Object.values(row));
  return id(n);
}
/** Who has a rating in the film's score, and what it is. */
const counted = async () => (await countedRatings(film)).map(({ userId, rating }) => [userId, rating]);

beforeAll(async () => {
  database = test.database = await testDatabase();
  for (const person of [TESS, MARA]) await addAccount(database, person);
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara')", [TESS, MARA]);
  film = await addFilm(database, 1398, { title: "Stalker", year: 1979 });
  await sql("update films set release_date = '1979-05-25', facts = $2 where id = $1", [film, JSON.stringify({ tmdbRating: { average: 7.6, votes: 4000 } })]);
});

beforeEach(async () => void (await sql("truncate logs cascade")));

describe("a rating whose review says the film was not watched", () => {
  it("is left out of the film's counted ratings and its Everyone score, and nobody else's rating is touched", async () => {
    await addLog(1);
    await addLog(2, { user_id: MARA, rating: 4, review: "Saw it twice." });
    expect(await counted()).toEqual([
      [TESS, 1],
      [MARA, 4],
    ]);
    const before = (await readEveryone(1398, NOW))!;
    expect(before.ratings).toBe(2);

    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
    expect(await counted()).toEqual([[MARA, 4]]);
    const after = (await readEveryone(1398, NOW))!;
    expect(after.ratings).toBe(1);
    // A one-star rating left: the score can only have gone up.
    expect(after.score).toBeGreaterThan(before.score);
    // The log and its rating are as they were. Only the score leaves it out.
    expect(await sql("select rating::float8 as rating, did_not_finish from logs where id = $1", [id(1)])).toEqual([{ rating: 1, did_not_finish: false }]);
  });

  it("counts whether or not the text has all three: not watching is not part of that", async () => {
    await addLog(1);
    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE, specific: null }));
    expect(await counted()).toEqual([]);
  });

  it("lets the person's other viewing of the film count in its place, as “Did not finish” does", async () => {
    await addLog(1);
    await addLog(2, { rating: 3.5, review: "", watched_on: "2025-01-01" });
    expect(await counted()).toEqual([[TESS, 1]]);
    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
    expect(await counted()).toEqual([[TESS, 3.5]]);
  });

  it("is counted again at once when its writer says “I watched it”, and a new check of the same words does not undo that", async () => {
    await addLog(1);
    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
    expect(await counted()).toEqual([]);

    await sayIWatched(TESS, id(1));
    expect(await counted()).toEqual([[TESS, 1]]);
    expect((await readEveryone(1398, NOW))!.ratings).toBe(1);

    // The same words, read again under a new prompt, with the same answer.
    await sql("update review_checks set prompt_version = 'an-older-one'");
    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
    expect(await sql("select prompt_version = 'an-older-one' as old from review_checks")).toEqual([{ old: false }]);
    expect(await counted()).toEqual([[TESS, 1]]);
  });

  it("has to be answered again once the words change and still say so", async () => {
    await addLog(1);
    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
    await sayIWatched(TESS, id(1));

    const newWords = "Didn't watch a minute of it.";
    await sql("update logs set review = $2 where id = $1", [id(1), newWords]);
    // Not checked yet: nothing says so about these words, so the rating counts.
    expect(await counted()).toEqual([[TESS, 1]]);
    await saveOutcome(id(1), newWords, answered({ notWatched: "Didn't watch a minute" }));
    expect(await counted()).toEqual([]);
  });

  it("stays out when another person says “I watched it” about it: only the writer's word counts", async () => {
    await addLog(1);
    await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
    expect(await sayIWatched(MARA, id(1))).toBeNull();
    expect(await counted()).toEqual([]);
  });

  it.each([{ review_private: true }, { only_me: true }, { review_removed_at: "2026-12-21T00:00:00Z" }])(
    "is counted once nobody else may read the review, whatever the check stored: %o",
    async (columns) => {
      await addLog(1);
      await saveOutcome(id(1), SAYS_SO, answered({ notWatched: QUOTE }));
      const [column, value] = Object.entries(columns)[0];
      await sql(`update logs set ${column} = $2 where id = $1`, [id(1), value]);
      expect(await counted()).toEqual([[TESS, 1]]);
    },
  );

  it("is counted while the check has not answered, and when it could not read the review", async () => {
    await addLog(1);
    expect(await counted()).toEqual([[TESS, 1]]);
    await saveOutcome(id(1), SAYS_SO, { checked: false, reason: "timeout", tokens: null });
    expect(await counted()).toEqual([[TESS, 1]]);
  });
});
