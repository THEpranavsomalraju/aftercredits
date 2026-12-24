import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CARD_FILL_POSTERS_PER_VIEW, LOG_BATCH_MAX, RATE_LIMITS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { fillCardFilms, fillColoursOfLoggedFilms, type FillSources } from "./fill";
import { readCardRows } from "./saved";

// These run against a real Postgres with our real migrations in it. Tess and Mara each have a log.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
  databaseConfigured: () => true,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** A film as an import saves it: no poster colour, and marked as never asked about. */
async function addQuickFilm(tmdbId: number, more: { posterPath?: string | null; wikidataId?: string } = {}): Promise<string> {
  const id = await addFilm(database, tmdbId, { year: 1960, posterPath: more.posterPath === null ? undefined : (more.posterPath ?? `/poster-${tmdbId}.jpg`) });
  const facts = { ...(more.wikidataId && { wikidataId: more.wikidataId }), incomplete: true, extrasNotAsked: true, tmdbRating: { average: 7, votes: 900 } };
  await sql("update films set facts = $2::jsonb where id = $1", [id, JSON.stringify(facts)]);
  return id;
}

const logFilm = (person: string, filmId: string) => sql("insert into logs (user_id, film_id, rating) values ($1, $2, 4)", [person, filmId]);

const filmRow = async (id: string) => (await sql<{ accent_hex: string | null; facts: Record<string, unknown> }>("select accent_hex, facts from films where id = $1", [id]))[0];

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
  for (const person of [TESS, MARA]) {
    await addAccount(database, person);
    await sql("insert into profiles (id, username, display_name) values ($1, $2, $3)", [person, person === TESS ? "tess" : "mara", person === TESS ? "Tess Ward" : "Mara"]);
  }
});

beforeEach(async () => {
  await sql("delete from logs");
  await sql("delete from people_credits");
  await sql("delete from films");
  await sql("delete from rate_limits");
});

describe("reading what a card is printed from", () => {
  it("gives a person their own viewings and films, and nobody else's", async () => {
    const stalker = await addFilm(database, 1398, { title: "Stalker", year: 1979, directors: ["Andrei Tarkovsky"], accent: "#e6ddb7" });
    const solaris = await addFilm(database, 593, { title: "Solaris", year: 1972 });
    await sql("update films set countries = '{Soviet Union}', facts = '{\"colour\": \"Colour and black and white\"}' where id = $1", [stalker]);
    await sql("insert into people_credits (film_id, role, position, name) values ($1, 'cinematography', 0, 'Alexander Knyazhinsky')", [stalker]);
    await sql("insert into logs (user_id, film_id, rating, watched_on, only_me, watched_with, place) values ($1, $2, 4.5, '2026-02-03', true, 'Maya', 'Prism Cinema')", [TESS, stalker]);
    await logFilm(MARA, solaris);

    const rows = await readCardRows(TESS);
    expect(rows.displayName).toBe("Tess Ward");
    expect(rows.films).toEqual([
      {
        id: stalker,
        title: "Stalker",
        year: 1979,
        accent: "#e6ddb7",
        posterPath: null,
        colour: "Colour and black and white",
        countries: ["Soviet Union"],
        directors: ["Andrei Tarkovsky"],
        cinematographers: ["Alexander Knyazhinsky"],
      },
    ]);
    expect(rows.logs).toHaveLength(1);
    expect(rows.logs[0]).toMatchObject({ filmId: stalker, rating: 4.5, watchedOn: "2026-02-03", onlyMe: true, rewatch: false, didNotFinish: false });
    expect(rows.logs[0].loggedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    // Who it was seen with, and where, are never read.
    expect(JSON.stringify(rows)).not.toMatch(/Maya|Prism/);
  });
});

describe("completing the films of a log", () => {
  const sources = (): FillSources & { posters: string[]; asked: string[][] } => {
    const posters: string[] = [];
    const asked: string[][] = [];
    return {
      posters,
      asked,
      posterColour: async (path) => {
        posters.push(path);
        return path.includes("fails") ? null : "#3a984b";
      },
      filmFacts: async (ids) => {
        asked.push(ids);
        return new Map(ids.filter((id) => id !== "Q404").map((id) => [id, { aspectRatio: "1.37:1", colour: "Black and white", wikipediaTitle: "A Film" }]));
      },
    };
  };

  it("gives a person's films a poster colour and Wikidata's facts, in the columns a film page saves them in", async () => {
    const film = await addQuickFilm(101, { wikidataId: "Q101" });
    await logFilm(TESS, film);
    const from = sources();
    await fillCardFilms(TESS, from);

    expect(from.posters).toEqual(["/poster-101.jpg"]);
    expect(from.asked).toEqual([["Q101"]]);
    const saved = await filmRow(film);
    expect(saved.accent_hex).toBe("#3a984b");
    // What TMDB gave stays. The two marks go, because there is nothing left to ask.
    expect(saved.facts).toEqual({ wikidataId: "Q101", tmdbRating: { average: 7, votes: 900 }, aspectRatio: "1.37:1", colour: "Black and white", wikipediaTitle: "A Film" });
  });

  it("touches only films the person logged", async () => {
    const theirs = await addQuickFilm(201, { wikidataId: "Q201" });
    const notLogged = await addQuickFilm(202, { wikidataId: "Q202" });
    await logFilm(MARA, theirs);
    const before = await filmRow(notLogged);
    await fillCardFilms(TESS, sources());
    expect(await filmRow(theirs)).toMatchObject({ accent_hex: null });
    expect(await filmRow(notLogged)).toEqual(before);
  });

  it("keeps a film marked incomplete while its poster could not be read, and never asks Wikidata twice", async () => {
    const film = await addQuickFilm(301, { posterPath: "/fails.jpg", wikidataId: "Q301" });
    const unknown = await addQuickFilm(302, { wikidataId: "Q404" });
    const noPage = await addQuickFilm(303, { posterPath: null });
    for (const id of [film, unknown, noPage]) await logFilm(TESS, id);
    const from = sources();
    await fillCardFilms(TESS, from);

    expect((await filmRow(film)).facts).toMatchObject({ incomplete: true, colour: "Black and white" });
    expect((await filmRow(film)).facts).not.toHaveProperty("extrasNotAsked");
    // A film Wikidata does not have, and one with no page there, have been asked about all the same.
    expect((await filmRow(unknown)).facts).toEqual({ wikidataId: "Q404", tmdbRating: { average: 7, votes: 900 } });
    expect((await filmRow(noPage)).facts).toEqual({ tmdbRating: { average: 7, votes: 900 } });

    await fillCardFilms(TESS, from);
    expect(from.asked).toHaveLength(1);
  });

  it("leaves the films as they are when Wikidata does not answer", async () => {
    const film = await addQuickFilm(401, { wikidataId: "Q401" });
    await logFilm(TESS, film);
    await fillCardFilms(TESS, { ...sources(), filmFacts: async () => null });
    expect((await filmRow(film)).facts).toMatchObject({ extrasNotAsked: true, incomplete: true });
    expect((await filmRow(film)).accent_hex).toBe("#3a984b");
  });

  it("reads no more posters in one view than the limit, and stops when the views are used up", async () => {
    for (let n = 0; n < CARD_FILL_POSTERS_PER_VIEW + 5; n++) await logFilm(TESS, await addQuickFilm(1000 + n));
    const from = sources();
    await fillCardFilms(TESS, from);
    expect(from.posters).toHaveLength(CARD_FILL_POSTERS_PER_VIEW);

    for (let view = 0; view < RATE_LIMITS["card-fill"].max; view++) await fillCardFilms(TESS, from);
    const read = from.posters.length;
    await fillCardFilms(TESS, from);
    expect(from.posters).toHaveLength(read);
  });

  it("reads the posters of the films a batch of logs named, before anybody opens a profile", async () => {
    const named = await addQuickFilm(501, { wikidataId: "Q501" });
    const coloured = await addFilm(database, 502, { posterPath: "/poster-502.jpg", accent: "#a1b2c3" });
    const notNamed = await addQuickFilm(503);
    const from = sources();
    await fillColoursOfLoggedFilms([501, 502, 501], from);

    expect(from.posters).toEqual(["/poster-501.jpg"]);
    expect((await filmRow(named)).accent_hex).toBe("#3a984b");
    expect((await filmRow(coloured)).accent_hex).toBe("#a1b2c3");
    expect((await filmRow(notNamed)).accent_hex).toBeNull();
    // Wikidata is left for a view of the profile, and so is the count of those views.
    expect(from.asked).toEqual([]);
    expect((await filmRow(named)).facts).toMatchObject({ extrasNotAsked: true });
    expect(await sql("select 1 from rate_limits")).toEqual([]);
  });

  it("reads no more posters for a batch than a batch can name, and never throws", async () => {
    const ids = Array.from({ length: LOG_BATCH_MAX + 5 }, (_, n) => 2000 + n);
    for (const id of ids) await addQuickFilm(id);
    const from = sources();
    await fillColoursOfLoggedFilms(ids, from);
    expect(from.posters).toHaveLength(LOG_BATCH_MAX);

    const failing = { posterColour: async () => Promise.reject(new Error("The image server is down.")) };
    await expect(fillColoursOfLoggedFilms(ids, failing)).resolves.toBeUndefined();
  });
});
