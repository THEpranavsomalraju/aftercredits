import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SHARED_DISAGREE_MIN_STARS, SHARED_DISAGREE_SHOWN, SHARED_LOVED_MIN_RATING, SHARED_MAX_PAGES, SHARED_PAGE_SIZE, SHARED_SHELF_FILMS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { countAgain } from "@/lib/limits";
import { fillLimit } from "@/lib/limits/test-limits";
import { sharedAnswerSchema, sharedPageAnswerSchema, type SharedAnswer, type SharedPageAnswer } from "@/lib/people/shown";
import { GET } from "./route";

// "You and them": GET /people/:username/shared, against a real Postgres with our real migrations in it. Only the
// sign-in is made up.
//
// Tess reads Mara. Theo is a third person: nothing of his may ever be in an answer about Tess and Mara, and
// nothing Tess sends may get her an answer about Mara and Theo. A log either of the two keeps to themselves
// counts for nothing, and a block must look exactly like a person who is not there.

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

const at = (username: string) => ({ params: Promise.resolve({ username }) });
const shared = (username: string, asked = "") => GET(new Request(`${PEOPLE}/${encodeURIComponent(username)}/shared${asked}`), at(username));
const summary = async (username: string) => sharedAnswerSchema.strict().parse(await (await shared(username)).json()) as SharedAnswer;
const pageOf = async (username: string, page = 1) =>
  sharedPageAnswerSchema.strict().parse(await (await shared(username, `?page=${page}`)).json()) as SharedPageAnswer;
const titles = (rows: { film: { title: string } }[]) => rows.map((row) => row.film.title);

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const block = (blocker: string, blocked: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);

async function whole(response: Response): Promise<{ status: number; text: string; headers: [string, string][] }> {
  return { status: response.status, text: await response.text(), headers: [...response.headers.entries()].sort() };
}

type LogToAdd = { on?: string | null; review?: string; extra?: string };

/** Adds a log. `extra` sets more columns, as SQL: "only_me = true". */
async function addLog(person: string, film: string, rating: number | null, { on = "2026-12-01", review = "", extra = "" }: LogToAdd = {}): Promise<string> {
  const columns = extra ? `, ${extra.split("=")[0].trim()}` : "";
  const values = extra ? `, ${extra.split("=").slice(1).join("=").trim()}` : "";
  const [{ id }] = await sql<{ id: string }>(
    `insert into logs (user_id, film_id, watched_on, rating, review${columns}) values ($1, $2, $3, $4, $5${values}) returning id`,
    [person, film, on, rating, review],
  );
  return id;
}

/** Made-up films, by a short name. */
const film: Record<string, string> = {};
const NAMES = ["Quarry Light", "Open Witness", "Seven Rooms North", "Distant Valley", "Lisbon, Blue Shore", "Bridge and Border", "The Hidden Film", "Salt and Telegraph", "Other Room"];
/** A made-up film with no TMDB id, as the demo's films are. It has no page, so it is in nothing anyone else is shown. */
let noPage: string;

beforeAll(async () => {
  database = await testDatabase();
  for (const person of EVERYONE) await addAccount(database, person);
  for (const [at, title] of NAMES.entries()) {
    film[title] = await addFilm(database, 940001 + at, { title, year: 1970 + at, posterPath: at === 0 ? "/quarry.jpg" : undefined, accent: at === 0 ? "#336699" : undefined });
  }
  [{ id: noPage }] = await sql<{ id: string }>("insert into films (title, year) values ('No Page At All', 1990) returning id");
});

beforeEach(async () => {
  Object.assign(test, { database, configured: true, signedInAs: TESS });
  await sql("delete from profiles");
  await sql("delete from logs");
  await sql("delete from blocks");
  await sql(
    `insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess'), ($2, 'mara_k', 'Mara K'), ($3, 'theo', null)`,
    [TESS, MARA, THEO],
  );
  await sql("insert into profiles (id) values ($1)", [NAMELESS]);
  await sql("delete from rate_limits");
  countAgain();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two logs that put a film in common, so a test about something else has a section to look in. */
async function oneInCommon() {
  await addLog(TESS, film["Quarry Light"], 5);
  await addLog(MARA, film["Quarry Light"], 4.5);
}

describe("GET /people/:username/shared", () => {
  it("refuses a person who is not signed in, before anything is read", async () => {
    await oneInCommon();
    test.signedInAs = null;
    for (const asked of ["", "?page=1"]) {
      const response = await shared("mara_k", asked);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Sign in first." });
    }
  });

  it("sorts what both rated into both loved, new to you and disagree, by the numbers in lib/config.ts", async () => {
    // Both at the threshold exactly: loved. One of the two a half star under it: not.
    await addLog(TESS, film["Quarry Light"], SHARED_LOVED_MIN_RATING);
    await addLog(MARA, film["Quarry Light"], 5);
    await addLog(TESS, film["Open Witness"], SHARED_LOVED_MIN_RATING - 0.5);
    await addLog(MARA, film["Open Witness"], 5);
    // Apart by the threshold exactly: a disagreement. A half star less: not.
    await addLog(TESS, film["Seven Rooms North"], 4.5);
    await addLog(MARA, film["Seven Rooms North"], 4.5 - SHARED_DISAGREE_MIN_STARS, { review: "It never leaves the hallway." });
    await addLog(TESS, film["Distant Valley"], 2);
    await addLog(MARA, film["Distant Valley"], 2 + SHARED_DISAGREE_MIN_STARS - 0.5);
    // Mara loved these and Tess never logged them. The one a half star under the threshold is not "loved".
    await addLog(MARA, film["Lisbon, Blue Shore"], 5);
    await addLog(MARA, film["Bridge and Border"], SHARED_LOVED_MIN_RATING);
    await addLog(MARA, film["Salt and Telegraph"], SHARED_LOVED_MIN_RATING - 0.5);

    const answer = await summary("mara_k");
    expect(answer.total).toBe(4);
    expect(titles(answer.bothLoved)).toEqual(["Quarry Light"]);
    expect(answer.bothLovedTotal).toBe(1);
    expect(answer.bothLoved[0]).toEqual({
      film: { filmId: "tmdb-940001", tmdbId: 940001, title: "Quarry Light", year: 1970, poster: expect.stringContaining("/quarry.jpg"), accent: "#336699" },
      yours: SHARED_LOVED_MIN_RATING,
      theirs: 5,
    });
    expect(titles(answer.disagree)).toEqual(["Seven Rooms North"]);
    expect(answer.disagreeTotal).toBe(1);
    expect(answer.disagree[0]).toMatchObject({ yours: 4.5, theirs: 4.5 - SHARED_DISAGREE_MIN_STARS, reviewId: expect.any(String) });
    // Highest rated first.
    expect(titles(answer.newToYou)).toEqual(["Lisbon, Blue Shore", "Bridge and Border"]);
    expect(answer.newToYou[0]).toEqual({ film: { filmId: "tmdb-940005", tmdbId: 940005, title: "Lisbon, Blue Shore", year: 1974 }, theirs: 5 });

    // From Mara's side it is the same films with the two ratings the other way round.
    test.signedInAs = MARA;
    const hers = await summary("tess");
    expect(hers.total).toBe(4);
    expect(hers.bothLoved[0]).toMatchObject({ yours: 5, theirs: SHARED_LOVED_MIN_RATING });
    expect(titles(hers.disagree)).toEqual(["Seven Rooms North"]);
    // Tess wrote nothing, so there is no review of hers to read.
    expect(hers.disagree[0].reviewId).toBeUndefined();
  });

  it("never counts a log either person keeps to themselves, a film with no page, an unrated log or one not finished", async () => {
    await oneInCommon();
    // Mara's private log of a film Tess rated, and Tess's private log of a film Mara rated: neither is in common.
    await addLog(TESS, film["The Hidden Film"], 5);
    await addLog(MARA, film["The Hidden Film"], 1, { review: "Nobody may know I saw this.", extra: "only_me = true" });
    await addLog(TESS, film["Open Witness"], 1, { extra: "only_me = true" });
    await addLog(MARA, film["Open Witness"], 5);
    // A film with no page, an unrated log and one she did not finish.
    await addLog(TESS, noPage, 5);
    await addLog(MARA, noPage, 5);
    await addLog(TESS, film["Distant Valley"], 5);
    await addLog(MARA, film["Distant Valley"], null);
    await addLog(TESS, film["Other Room"], 5);
    await addLog(MARA, film["Other Room"], 1, { extra: "did_not_finish = true" });
    // Mara's private five stars for a film Tess has not seen is not something she "loved" where Tess can see.
    await addLog(MARA, film["Lisbon, Blue Shore"], 5, { extra: "only_me = true" });

    for (const [reader, name] of [[TESS, "mara_k"], [MARA, "tess"]] as const) {
      test.signedInAs = reader;
      const answer = await summary(name);
      expect(answer.total, name).toBe(1);
      expect(titles(answer.bothLoved)).toEqual(["Quarry Light"]);
      expect(answer.disagree).toEqual([]);
      const all = await pageOf(name);
      expect(titles(all.films)).toEqual(["Quarry Light"]);
      const text = JSON.stringify([answer, all]);
      expect(text).not.toContain("The Hidden Film");
      expect(text).not.toContain("No Page At All");
      expect(text).not.toContain("Nobody may know");
    }
    // Tess logged Open Witness privately. It is not in common, and it is not new to her either.
    test.signedInAs = TESS;
    expect(titles((await summary("mara_k")).newToYou)).toEqual([]);
    // Mara logged The Hidden Film herself, privately, so it is not new to her. A film she never logged is.
    await addLog(TESS, film["Bridge and Border"], 5);
    test.signedInAs = MARA;
    expect(titles((await summary("tess")).newToYou)).toEqual(["Bridge and Border"]);
  });

  it("takes a public rating when the newer log of the film is private, and never the private one", async () => {
    await addLog(TESS, film["Quarry Light"], 5);
    await addLog(MARA, film["Quarry Light"], 4, { on: "2024-01-01" });
    await addLog(MARA, film["Quarry Light"], 0.5, { on: "2026-12-20", extra: "only_me = true" });
    const answer = await summary("mara_k");
    expect(answer.bothLoved[0]).toMatchObject({ yours: 5, theirs: 4 });
    expect(answer.disagree).toEqual([]);
  });

  it("links a review only when the reader may read it", async () => {
    await addLog(TESS, film["Quarry Light"], 5);
    await addLog(MARA, film["Quarry Light"], 5, { review: "Words I kept to myself.", extra: "review_private = true" });
    await addLog(TESS, film["Open Witness"], 5);
    await addLog(MARA, film["Open Witness"], 5, { review: "Taken down.", extra: "review_removed_at = now()" });
    await addLog(TESS, film["Other Room"], 5);
    const open = await addLog(MARA, film["Other Room"], 5, { review: "The other room is the film." });

    const answer = await summary("mara_k");
    expect(Object.fromEntries(answer.bothLoved.map((row) => [row.film.title, row.reviewId]))).toEqual({
      "Quarry Light": undefined,
      "Open Witness": undefined,
      "Other Room": open,
    });
    expect(JSON.stringify(answer)).not.toMatch(/Words I kept|Taken down|The other room is/);
  });

  it("is only ever between the asker and the person named: a third person's logs are in nothing, and nothing sent names a second person", async () => {
    await oneInCommon();
    // Theo and Mara share a film Tess never logged, and Theo loved one neither of them has.
    await addLog(THEO, film["Seven Rooms North"], 5);
    await addLog(MARA, film["Seven Rooms North"], 3);
    await addLog(THEO, film["Distant Valley"], 5);

    const plain = await whole(await shared("mara_k"));
    // Whatever Tess adds to the address, she is the one compared, and the answer is the same.
    for (const asked of ["?with=theo", "?reader=theo", `?reader=${THEO}`, "?username=theo", `?user_id=${THEO}`, "?as=theo&and=theo"]) {
      expect(await whole(await shared("mara_k", asked)), asked).toEqual(plain);
    }
    const answer = JSON.parse(plain.text) as SharedAnswer;
    expect(answer.total).toBe(1);
    expect(titles(answer.bothLoved)).toEqual(["Quarry Light"]);
    expect(answer.bothLoved[0].yours).toBe(5);
    expect(plain.text).not.toContain("Distant Valley");
    // Seven Rooms North is Mara's three stars and nothing of Theo's: not loved, so not "new to you" either.
    expect(plain.text).not.toContain("Seven Rooms North");
    for (const id of EVERYONE) expect(plain.text).not.toContain(id);

    // A header that claims to be someone else changes nothing: who asks comes from the sign-in alone.
    const claimed = await GET(new Request(`${PEOPLE}/mara_k/shared`, { headers: { "x-user-id": THEO, "x-signed-in-as": THEO } }), at("mara_k"));
    expect(await claimed.json()).toEqual(answer);
  });

  it("answers a username nobody has, no username, text that is no username, the asker themself and a block either way with the same 404", async () => {
    await oneInCommon();
    await addLog(THEO, film["Quarry Light"], 5);
    await block(TESS, MARA);
    await block(THEO, TESS);

    for (const asked of ["", "?page=1"]) {
      const nobody = await whole(await shared("nobody_has_this", asked));
      expect(nobody.status).toBe(404);
      expect(JSON.parse(nobody.text)).toEqual(NOT_FOUND);
      for (const name of ["mara_k", "theo", "tess", NAMELESS, "no such person!", "MARA_K", "a"]) {
        expect(await whole(await shared(name, asked)), name).toEqual(nobody);
      }
    }
    // And from the other side of each block.
    test.signedInAs = MARA;
    expect((await shared("tess")).status).toBe(404);
  });

  it("is empty, new to you too, when either person has rated nothing that counts", async () => {
    await addLog(MARA, film["Lisbon, Blue Shore"], 5);
    await addLog(TESS, film["Quarry Light"], null);
    const empty = { total: 0, bothLoved: [], bothLovedTotal: 0, newToYou: [], disagree: [], disagreeTotal: 0 };
    expect(await summary("mara_k")).toEqual(empty);
    test.signedInAs = MARA;
    expect(await summary("tess")).toEqual(empty);

    // Once Tess has rated one film, what Mara loved is new to her, with nothing in common yet.
    test.signedInAs = TESS;
    await addLog(TESS, film["Open Witness"], 3);
    expect(await summary("mara_k")).toEqual({ ...empty, newToYou: [expect.objectContaining({ theirs: 5 })] });
  });

  it("caps each group and pages everything both rated in alphabetical order", async () => {
    const many = SHARED_PAGE_SIZE + 3;
    const ids = await sql<{ id: string }>(
      `insert into films (tmdb_id, title, year) select 950000 + n, 'Shared ' || lpad(n::text, 3, '0'), 2000 from generate_series(1, $1::int) as n returning id`,
      [many],
    );
    for (const person of [TESS, MARA]) {
      await sql(`insert into logs (user_id, film_id, watched_on, rating) select $1, id, '2026-01-01', $2 from films where tmdb_id > 950000`, [person, person === TESS ? 5 : 2.5]);
    }
    expect(ids).toHaveLength(many);

    const answer = await summary("mara_k");
    expect(answer.total).toBe(many);
    expect(answer.disagreeTotal).toBe(many);
    expect(answer.disagree).toHaveLength(SHARED_DISAGREE_SHOWN);
    expect(answer.bothLoved).toEqual([]);

    await sql("update logs set rating = 5 where user_id = $1", [MARA]);
    const loved = await summary("mara_k");
    expect(loved.bothLovedTotal).toBe(many);
    expect(loved.bothLoved).toHaveLength(SHARED_SHELF_FILMS);

    const first = await pageOf("mara_k", 1);
    expect(first).toMatchObject({ total: many, page: 1, pages: 2 });
    expect(first.films).toHaveLength(SHARED_PAGE_SIZE);
    expect(first.films[0].film.title).toBe("Shared 001");
    const second = await pageOf("mara_k", 2);
    expect(titles(second.films)).toEqual(["Shared 049", "Shared 050", "Shared 051"].slice(0, 3));
    expect((await pageOf("mara_k", 3)).films).toEqual([]);
    await sql("delete from logs");
    await sql("delete from films where tmdb_id > 950000");
  });

  it("refuses a page that is not a whole number from 1 with a 400", async () => {
    await oneInCommon();
    for (const asked of ["?page=0", "?page=-1", "?page=x", "?page=1.5", "?page=", "?page=1;drop", `?page=${SHARED_MAX_PAGES + 1}`, "?page=99999999999"]) {
      const response = await shared("mara_k", asked);
      expect(response.status, asked).toBe(400);
      expect(await response.json()).toEqual({ error: "Check what you sent." });
    }
  });

  it("never gives who they watched with, their tags, the place or the details line, and nothing between may keep the answer", async () => {
    await addLog(TESS, film["Quarry Light"], 5);
    await addLog(MARA, film["Quarry Light"], 2, {
      review: "A public review.",
      extra: "watched_with, tags, place, details_line = 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, with Ingrid'",
    });
    for (const asked of ["", "?page=1"]) {
      const response = await shared("mara_k", asked);
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("private, no-store");
      const text = await response.text();
      expect(text).not.toMatch(/Ingrid|second-date|Prism|A public review/);
      expect(text).not.toMatch(/watched_?with|tags|details|only_?me|private|import|place|percent|match|score/i);
    }
  });

  it("has a limit of its own: over it is a 429, and reading other people does not use it up", async () => {
    await oneInCommon();
    await fillLimit(database, "people-read", TESS);
    expect((await shared("mara_k")).status).toBe(200);
    await fillLimit(database, "people-shared", TESS);
    for (const name of ["mara_k", "nobody_has_this"]) {
      const response = await shared(name);
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toMatch(/^\d+$/);
    }
    // Mara's own count is untouched.
    test.signedInAs = MARA;
    expect((await shared("tess")).status).toBe(200);
  });

  it("says so on a copy with no database", async () => {
    test.configured = false;
    const response = await shared("mara_k");
    expect(response.status).toBe(503);
  });
});
