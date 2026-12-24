import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_MIN_FILMS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { personKey } from "@/lib/limits/who";
import { cardOf, fillVisitorCardFilms, readVisitorCardRows } from "./visitor";

// Another person's card, as a visitor is given it. Against a real Postgres with our real migrations in it.
// Tess opens Mara's card. Nothing Mara keeps to herself may be in it, counted by it, or change it.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
  databaseConfigured: () => true,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const NAMELESS = "44444444-4444-4444-8444-444444444444";

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** Everything of Mara's that nobody else may be given. Each is searched for in the whole card, as text. */
const SECRETS = ["The Hidden Film", "Only Hers Too", "Ingrid from work", "second-date", "Prism Cinema", "At the Prism", "35mm", "Secret Director", "Nobody may know"];

let films: string[];
let hidden: string;

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
  for (const person of [TESS, MARA, NAMELESS]) await addAccount(database, person);
  films = [];
  for (let n = 0; n < CARD_MIN_FILMS + 2; n++) {
    // Every public film is by Ana Reyes, from the 1970s.
    const id = await addFilm(database, 960001 + n, { title: `Public Film ${n + 1}`, year: 1970 + (n % 10), directors: ["Ana Reyes"] });
    await sql("update films set countries = '{France}' where id = $1", [id]);
    films.push(id);
  }
  hidden = await addFilm(database, 969001, { title: "The Hidden Film", year: 1931, directors: ["Secret Director"] });
});

beforeEach(async () => {
  await sql("delete from logs");
  await sql("delete from blocks");
  await sql("delete from profiles");
  await sql("insert into profiles (id, username, display_name) values ($1, 'tess', 'Tess'), ($2, 'mara_k', 'Mara Lindqvist')", [TESS, MARA]);
  await sql("insert into profiles (id) values ($1)", [NAMELESS]);
});

/** Mara logs her first `count` public films, with everything on each log that nobody else is shown. */
async function logPublic(count: number) {
  for (const film of films.slice(0, count)) {
    await sql(
      `insert into logs (user_id, film_id, rating, watched_on, review, watched_with, tags, place, details_line, how_watched, version_note)
       values ($1, $2, 4, '2026-03-01', 'Nobody may know what I wrote.', 'Ingrid from work', '{second-date}', 'Prism Cinema', 'At the Prism, on 35mm', 'cinema', '35mm print')`,
      [MARA, film],
    );
  }
}

describe("another person's card", () => {
  it("is printed from their public logs only: a private log is not in it, in its count, or in anything it says", async () => {
    await logPublic(CARD_MIN_FILMS);
    // A private log of a film she logged nowhere else, and private rewatches of a public one, with five stars.
    await sql("insert into logs (user_id, film_id, rating, watched_on, only_me) values ($1, $2, 5, '2020-01-01', true)", [MARA, hidden]);
    for (const day of ["2026-04-01", "2026-05-01", "2026-06-01"]) {
      await sql("insert into logs (user_id, film_id, rating, watched_on, only_me, rewatch) values ($1, $2, 0.5, $3, true, true)", [MARA, films[0], day]);
    }

    const card = await cardOf(TESS, "mara_k");
    expect(card).not.toBeNull();
    expect(card!.name).toBe("Mara on film");
    expect(card!.made).toBe(`A print struck from ${CARD_MIN_FILMS} films.`);
    expect(card!.films).toHaveLength(CARD_MIN_FILMS);
    // Her private half stars and private rewatches changed nothing about the public film.
    expect(card!.films.find((film) => film.title === "Public Film 1")).toMatchObject({ rating: 4, views: 1 });
    // The span of her log starts with her first public watch, not the private one from 2020.
    expect(card!.about).toBe("Mara Lindqvist, logged 1 March 2026.");
    expect(card!.fields.find((field) => field.name === "Logged")?.value).toBe("2026");

    const text = JSON.stringify(card);
    for (const secret of SECRETS) expect(text, secret).not.toContain(secret);
    expect(text).not.toMatch(/seen again/i);
    // No film carries a poster for a reveal: a visitor gets none.
    expect(card!.films.every((film) => film.poster === undefined)).toBe(true);
  });

  it("says only what the films and public ratings show: director, decade, countries and ratings, and never how or where it was watched", async () => {
    await logPublic(CARD_MIN_FILMS + 2);
    const card = await cardOf(TESS, "mara_k");
    const facts = card!.report.map((row) => row.fact);
    expect(facts[0]).toMatch(/^Ana Reyes: /);
    for (const fact of facts) expect(fact).toMatch(/^(Ana Reyes: |The 1970s: |\d+ countr|Ratings, |Seen again|\d+% in black and white)/);
    expect(JSON.stringify(card)).not.toMatch(/cinema|35mm|Prism|Ingrid|second-date/i);
  });

  it("reads no column of a log that others are not shown", async () => {
    await logPublic(CARD_MIN_FILMS);
    const rows = await readVisitorCardRows(TESS, "mara_k");
    expect(Object.keys(rows!.logs[0]).sort()).toEqual(["changedAt", "didNotFinish", "filmId", "loggedAt", "onlyMe", "rating", "rewatch", "watchedOn"]);
    expect(rows!.logs.every((log) => log.onlyMe === false)).toBe(true);
  });

  it("does not move its Printed day when a log is changed, which could be a change to something only she sees", async () => {
    await logPublic(CARD_MIN_FILMS);
    await sql("update logs set created_at = '2026-03-02T10:00:00Z', updated_at = '2026-03-02T10:00:00Z'");
    const before = await cardOf(TESS, "mara_k");
    await sql("update logs set watched_with = 'Someone else', updated_at = '2026-11-11T10:00:00Z'");
    expect(await cardOf(TESS, "mara_k")).toEqual(before);
    expect(JSON.stringify(before)).not.toContain("11 Nov");
  });

  it("is not there under the minimum, and private logs never make up the number", async () => {
    await logPublic(CARD_MIN_FILMS - 1);
    await sql("insert into logs (user_id, film_id, rating, only_me) values ($1, $2, 5, true), ($1, $3, 5, true)", [MARA, films[CARD_MIN_FILMS], hidden]);
    expect(await cardOf(TESS, "mara_k")).toBeNull();
    // One more public film, and there is a card.
    await sql("insert into logs (user_id, film_id, rating) values ($1, $2, 4)", [MARA, films[CARD_MIN_FILMS + 1]]);
    expect((await cardOf(TESS, "mara_k"))?.films).toHaveLength(CARD_MIN_FILMS);
  });

  it("is not there for a person who does not show their counts, because the card counts their films", async () => {
    await logPublic(CARD_MIN_FILMS);
    await sql("update profiles set show_counts = false where id = $1", [MARA]);
    expect(await cardOf(TESS, "mara_k")).toBeNull();
  });

  it("is not there across a block in either direction, for a username nobody has, or for a person with no username", async () => {
    await logPublic(CARD_MIN_FILMS);
    await sql("insert into logs (user_id, film_id, rating) select $1, id, 4 from films where tmdb_id between 960001 and 960020", [NAMELESS]);
    expect(await cardOf(TESS, "nobody_has_this")).toBeNull();
    expect(await cardOf(TESS, NAMELESS)).toBeNull();
    for (const [blocker, blocked] of [[TESS, MARA], [MARA, TESS]]) {
      await sql("delete from blocks");
      await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [blocker, blocked]);
      expect(await cardOf(TESS, "mara_k")).toBeNull();
    }
  });

  it("gets its colours as the owner's does: a visit completes the films of her public logs, on the film's own row, and never a film she only logged privately", async () => {
    await logPublic(CARD_MIN_FILMS);
    await sql("insert into logs (user_id, film_id, rating, only_me) values ($1, $2, 5, true)", [MARA, hidden]);
    await sql("update films set poster_path = '/poster-' || tmdb_id || '.jpg', accent_hex = null");
    await sql("delete from rate_limits");
    const read: string[] = [];
    const sources = { posterColour: async (path: string) => (read.push(path), "#336699"), filmFacts: async () => new Map() };

    const before = await cardOf(TESS, "mara_k");
    expect(before!.unread).toBe(CARD_MIN_FILMS);
    await fillVisitorCardFilms(TESS, "mara_k", sources);
    // Her ten public films and nothing else: not the private one, and not the two films nobody logged.
    expect(read.sort()).toEqual(films.slice(0, CARD_MIN_FILMS).map((_, n) => `/poster-${960001 + n}.jpg`).sort());
    expect(await sql("select accent_hex from films where id = $1", [hidden])).toEqual([{ accent_hex: null }]);

    const after = await cardOf(TESS, "mara_k");
    expect(after!.unread).toBe(0);
    expect(after!.films.every((film) => film.pass !== 0)).toBe(true);
    expect(after!.swatches.length).toBeGreaterThan(0);
    // It is counted toward the reader who asked, and not toward her.
    expect(await sql("select key, count from rate_limits where name = 'card-fill'")).toEqual([{ key: personKey(TESS), count: 1 }]);
  });

  it("completes nothing for a person the reader may not be shown, or who does not show their counts", async () => {
    await logPublic(CARD_MIN_FILMS);
    await sql("update films set poster_path = '/poster-' || tmdb_id || '.jpg', accent_hex = null");
    const read: string[] = [];
    const sources = { posterColour: async (path: string) => (read.push(path), "#336699"), filmFacts: async () => new Map() };
    await sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [MARA, TESS]);
    await fillVisitorCardFilms(TESS, "mara_k", sources);
    await sql("delete from blocks");
    await sql("update profiles set show_counts = false where id = $1", [MARA]);
    await fillVisitorCardFilms(TESS, "mara_k", sources);
    await fillVisitorCardFilms(TESS, "nobody_has_this", sources);
    expect(read).toEqual([]);
  });
});
