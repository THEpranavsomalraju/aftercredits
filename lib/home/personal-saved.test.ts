import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HOME_CAROUSEL_SIZE, HOME_MOST_WATCHED_DAYS, HOME_MOST_WATCHED_MIN_PEOPLE, HOME_REVIEWS_PER_PERSON, HOME_WRITTEN_LATELY_DAYS } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { reviewsByFollowed, reviewsWrittenLately } from "@/lib/reviews/saved";
import { countryLeanedTo, mostWatched, peopleWithEvidence } from "./personal";
import { mostWatchedFilms, readMyLog, savedBillFilms, savedFilmsCreditedTo, savedFilmsOfCountry, savedFilmsOfYears } from "./personal-saved";

// What a person's own home page (#345) reads, against a real Postgres with our real migrations in it.
// Tess is the reader. Every person and film is made up.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({ ...(await original<typeof import("@/lib/db")>()), getDatabase: () => test.database }));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
const THEO = "33333333-3333-4333-8333-333333333333";
const IDA = "44444444-4444-4444-8444-444444444444";
const PEOPLE = [TESS, MARA, THEO, IDA];

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) => (await database.$client.query<Row>(query, values)).rows;

/** A day this many days before the database's own today, as it writes one. */
const daysAgo = async (days: number) => (await sql<{ day: string }>("select (current_date - $1::int)::text as day", [days]))[0].day;

type Log = { rating?: number | null; watchedOn?: string | null; onlyMe?: boolean; didNotFinish?: boolean; review?: string; reviewPrivate?: boolean; importId?: string | null };

async function log(person: string, film: string, more: Log = {}): Promise<string> {
  const [{ id }] = await sql<{ id: string }>(
    `insert into logs (user_id, film_id, rating, watched_on, only_me, did_not_finish, review, review_private, import_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [person, film, more.rating === undefined ? 4 : more.rating, more.watchedOn ?? null, more.onlyMe ?? false, more.didNotFinish ?? false, more.review ?? "", more.reviewPrivate ?? false, more.importId ?? null],
  );
  return id;
}

async function credit(film: string, role: string, personId: number | null, name: string, position = 0) {
  await sql("insert into people_credits (film_id, role, position, name, tmdb_person_id) values ($1, $2, $3, $4, $5)", [film, role, position, name, personId]);
}

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
  for (const person of PEOPLE) await addAccount(database, person);
});

beforeEach(async () => {
  for (const table of ["review_checks", "logs", "imports", "people_credits", "follows", "blocks", "films", "profiles"]) await sql(`delete from ${table}`);
  await sql("insert into profiles (id, username) values ($1, 'tess'), ($2, 'mara_k'), ($3, 'theo'), ($4, 'ida')", PEOPLE);
});

describe("readMyLog", () => {
  it("gives each film once, with the one rating that counts and who directed and shot it", async () => {
    const film = await addFilm(database, 101, { title: "Harbour Lights", year: 1999 });
    await sql("delete from people_credits");
    await credit(film, "director", 7, "Ana Reyes");
    await credit(film, "cinematography", 8, "Jun Sato");
    await credit(film, "editing", 9, "Not Read");
    await credit(film, "cast", null, "An Actor");
    await log(TESS, film, { rating: 3, watchedOn: "2020-01-01" });
    await log(TESS, film, { rating: 5, watchedOn: "2024-01-01" });

    expect(await readMyLog(TESS)).toEqual([
      { key: "tmdb:101", tmdbId: 101, title: "Harbour Lights", year: 1999, language: "", countries: [], animated: false, rating: 5, finished: true, directors: [{ id: 7, name: "Ana Reyes" }], shotBy: [{ id: 8, name: "Jun Sato" }] },
    ]);
  });

  it("reads a log kept “only me”, because the page is drawn for its owner alone, and never anyone else’s log", async () => {
    const mine = await addFilm(database, 102, { title: "Kept Private", year: 2001 });
    const theirs = await addFilm(database, 103, { title: "Not Mine", year: 2002 });
    await credit(mine, "director", 7, "Ana Reyes");
    await credit(theirs, "director", 7, "Ana Reyes");
    await log(TESS, mine, { rating: 5, onlyMe: true });
    await log(MARA, theirs, { rating: 5 });

    const tess = await readMyLog(TESS);
    expect(tess.map((film) => film.title)).toEqual(["Kept Private"]);
    // The private log shapes her own page: it is evidence for a layer.
    expect(peopleWithEvidence(tess, "directors")).toEqual([{ id: 7, name: "Ana Reyes", seeds: [{ key: "tmdb:102", title: "Kept Private", rating: 5 }] }]);
    // Nobody else's page reads it.
    expect((await readMyLog(MARA)).map((film) => film.title)).toEqual(["Not Mine"]);
    expect(await readMyLog(THEO)).toEqual([]);
  });

  it("reads the countries that made a film in the order they are kept, so the first is the one it counts for", async () => {
    const made = async (tmdbId: number, countries: string[]) => {
      const film = await addFilm(database, tmdbId, { year: 2000 });
      await sql("update films set countries = $1 where id = $2", [countries, film]);
      await log(TESS, film, { rating: 3 });
    };
    await made(111, ["Italy", "France"]);
    await made(112, ["Italy"]);
    await made(113, ["Italy", "West Germany"]);
    await made(114, ["France", "United States"]);
    await made(115, []);
    const tess = await readMyLog(TESS);
    expect(tess.find((film) => film.tmdbId === 111)?.countries).toEqual(["Italy", "France"]);
    expect(tess.find((film) => film.tmdbId === 115)?.countries).toEqual([]);
    expect(countryLeanedTo(tess)).toEqual({ name: "Italy", films: 3, of: 5 });
  });

  it("says which of the person’s films our database files under Animation", async () => {
    const drawn = await addFilm(database, 121, { year: 2001 });
    const filmed = await addFilm(database, 122, { year: 2002 });
    await sql("insert into film_genres (film_id, genre, position) values ($1, 'Animation', 0), ($1, 'Fantasy', 1), ($2, 'Drama', 0)", [drawn, filmed]);
    await log(TESS, drawn);
    await log(TESS, filmed);
    const tess = await readMyLog(TESS);
    expect(tess.map((film) => [film.tmdbId, film.animated]).sort()).toEqual([[121, true], [122, false]]);
  });

  it("says when a film was never finished, and gives no rating then", async () => {
    const film = await addFilm(database, 104, { year: 2003 });
    await log(TESS, film, { rating: 4, didNotFinish: true });
    expect(await readMyLog(TESS)).toMatchObject([{ finished: false, rating: null, directors: [], shotBy: [] }]);
  });
});

describe("the films our database stands in with", () => {
  it("gives a person’s films in one job, and not their films in another", async () => {
    const directed = await addFilm(database, 201, { title: "Directed", year: 2001 });
    const shot = await addFilm(database, 202, { title: "Shot", year: 2005 });
    const noYear = await addFilm(database, 203, { title: "No Year" });
    await credit(directed, "director", 7, "Ana Reyes");
    await credit(shot, "cinematography", 7, "Ana Reyes");
    await credit(noYear, "director", 7, "Ana Reyes");
    expect((await savedFilmsCreditedTo(7, "director")).map((film) => film.title)).toEqual(["Directed"]);
    expect((await savedFilmsCreditedTo(7, "cinematography")).map((film) => film.id)).toEqual(["tmdb-202"]);
    expect(await savedFilmsCreditedTo(8, "director")).toEqual([]);
  });

  it("gives the films that count for a country: listed first, a feature, and not one the default country made too", async () => {
    const film = async (tmdbId: number, year: number | null, countries: string[], runtime: number | null = null) => {
      const id = await addFilm(database, tmdbId, year === null ? {} : { year });
      await sql("update films set countries = $1, runtime = $2 where id = $3", [countries, runtime, id]);
    };
    await film(401, 2003, ["South Korea"], 120);
    await film(402, 1999, ["South Korea", "France"]);
    await film(403, 2001, ["France", "South Korea"], 100);
    await film(404, 2002, ["South Korea", "United States"], 100);
    await film(405, 2004, ["South Korea"], 20);
    await film(406, null, ["South Korea"], 100);
    await film(407, 2005, ["United States of America"], 100);
    expect((await savedFilmsOfCountry("South Korea")).map((found) => found.tmdbId)).toEqual([402, 401]);
    // Each says whether it is animated, so the row can hold its share of those.
    await sql("insert into film_genres (film_id, genre, position) select id, 'Animation', 0 from films where tmdb_id = 401");
    expect((await savedFilmsOfCountry("South Korea")).map((found) => [found.tmdbId, found.animated])).toEqual([[402, false], [401, true]]);
    expect((await savedFilmsOfYears(2003, 2003)).map((found) => [found.tmdbId, found.animated])).toEqual([[401, true]]);
    expect((await savedFilmsOfCountry("France")).map((found) => found.tmdbId)).toEqual([403]);
    expect(await savedFilmsOfCountry("Japan")).toEqual([]);
    expect(await savedFilmsOfCountry("United States of America")).toEqual([]);
  });

  it("gives the films of a run of years, in order of year", async () => {
    await addFilm(database, 301, { year: 2003, posterPath: "/c.jpg" });
    await addFilm(database, 302, { year: 2000 });
    await addFilm(database, 303, { year: 1999 });
    await addFilm(database, 304, { year: 2004, posterPath: "/d.jpg" });
    expect((await savedFilmsOfYears(2000, 2003)).map((film) => film.tmdbId)).toEqual([302, 301]);
  });

  it("gives a double bill’s films with their director and runtime", async () => {
    const film = await addFilm(database, 401, { title: "First Half", year: 1960, directors: ["Ana Reyes", "Jun Sato"] });
    await sql("update films set runtime = 94 where id = $1", [film]);
    expect(await savedBillFilms([401, 402])).toEqual(new Map([[401, expect.objectContaining({ id: "tmdb-401", title: "First Half", year: 1960, director: "Ana Reyes and Jun Sato", runtime: 94 })]]));
  });
});

describe("mostWatchedFilms", () => {
  it("counts people and never logs or ratings, most people first", async () => {
    const yesterday = await daysAgo(1);
    const two = await addFilm(database, 501, { title: "Two People", year: 2020, posterPath: "/a.jpg", directors: ["Ana Reyes"] });
    const three = await addFilm(database, 502, { title: "Three People", year: 2021, posterPath: "/b.jpg" });
    // Tess logs one film four times at five stars. She is one person.
    for (let again = 0; again < 4; again++) await log(TESS, two, { rating: 5, watchedOn: yesterday });
    await log(MARA, two, { rating: 0.5, watchedOn: yesterday });
    for (const person of [TESS, MARA, THEO]) await log(person, three, { rating: null, watchedOn: yesterday });

    expect(await mostWatchedFilms()).toEqual([
      { film: expect.objectContaining({ id: "tmdb-502", title: "Three People", director: "" }), people: 3 },
      { film: expect.objectContaining({ id: "tmdb-501", title: "Two People", director: "Ana Reyes" }), people: 2 },
    ]);
  });

  it("leaves out a log kept “only me”, a film not finished, a log with no watch day and one from before the week", async () => {
    const film = await addFilm(database, 503, { year: 2020, posterPath: "/a.jpg" });
    await log(TESS, film, { watchedOn: await daysAgo(1), onlyMe: true });
    await log(MARA, film, { watchedOn: await daysAgo(1), didNotFinish: true, rating: null });
    await log(THEO, film, { watchedOn: null });
    await log(IDA, film, { watchedOn: await daysAgo(HOME_MOST_WATCHED_DAYS + 1) });
    expect(await mostWatchedFilms()).toEqual([]);

    await log(IDA, film, { watchedOn: await daysAgo(HOME_MOST_WATCHED_DAYS) });
    expect(await mostWatchedFilms()).toMatchObject([{ people: 1 }]);
  });

  it("is not a carousel until enough films were each watched by enough people", async () => {
    const yesterday = await daysAgo(1);
    const watchers = PEOPLE.slice(0, HOME_MOST_WATCHED_MIN_PEOPLE);
    for (let at = 0; at < HOME_CAROUSEL_SIZE; at++) {
      const film = await addFilm(database, 600 + at, { year: 2020, posterPath: `/${at}.jpg` });
      // The last film is one person short.
      for (const person of at === HOME_CAROUSEL_SIZE - 1 ? watchers.slice(1) : watchers) await log(person, film, { watchedOn: yesterday });
    }
    expect(await mostWatchedFilms()).toHaveLength(HOME_CAROUSEL_SIZE);
    expect(mostWatched(await mostWatchedFilms())).toBeNull();

    await log(watchers[0], (await sql<{ id: string }>("select id from films where tmdb_id = $1", [600 + HOME_CAROUSEL_SIZE - 1]))[0].id, { watchedOn: yesterday });
    expect(mostWatched(await mostWatchedFilms())).toHaveLength(HOME_CAROUSEL_SIZE);
  });
});

describe("the reviews on the home page", () => {
  const follow = (who: string, whom: string) => sql("insert into follows (follower_id, followee_id) values ($1, $2)", [who, whom]);
  const block = (who: string, whom: string) => sql("insert into blocks (blocker_id, blocked_id) values ($1, $2)", [who, whom]);

  it("gives what the people a reader follows wrote, newest first, a few from each, and nothing they keep private", async () => {
    const film = await addFilm(database, 701, { title: "Reviewed", year: 2010 });
    await follow(TESS, MARA);
    const old = await log(MARA, film, { watchedOn: "2020-01-01", review: "An old one." });
    const newer = await log(MARA, film, { watchedOn: "2024-01-01", review: "A newer one." });
    const newest = await log(MARA, film, { watchedOn: "2025-01-01", review: "The newest one." });
    await log(MARA, film, { watchedOn: "2026-01-01", review: "Kept private.", reviewPrivate: true });
    await log(MARA, film, { watchedOn: "2026-01-02", review: "Only me.", onlyMe: true });
    await log(THEO, film, { watchedOn: "2026-01-03", review: "Not followed." });

    const reviews = await reviewsByFollowed(TESS);
    expect(HOME_REVIEWS_PER_PERSON).toBe(2);
    expect(reviews.map(({ review }) => review.id)).toEqual([newest, newer]);
    expect(reviews.map(({ review }) => review.id)).not.toContain(old);
    expect(reviews[0]).toMatchObject({ review: { text: "The newest one.", author: { username: "mara_k" } }, film: { title: "Reviewed", year: 2010 } });
    expect(await reviewsByFollowed(THEO)).toEqual([]);
  });

  it("gives nothing by a person a block stands between, either way", async () => {
    const film = await addFilm(database, 702, { year: 2010 });
    await follow(TESS, MARA);
    await log(MARA, film, { watchedOn: await daysAgo(1), review: "Blocked." });
    await block(MARA, TESS);
    expect(await reviewsByFollowed(TESS)).toEqual([]);
    expect(await reviewsWrittenLately(TESS)).toEqual([]);
    await sql("delete from blocks");
    await block(TESS, MARA);
    expect(await reviewsByFollowed(TESS)).toEqual([]);
    expect(await reviewsWrittenLately(TESS)).toEqual([]);
  });

  it("gives what was written lately across the site: one a writer, never the reader’s own, nothing private and nothing the page already shows", async () => {
    const film = await addFilm(database, 703, { year: 2010 });
    const yesterday = await daysAgo(1);
    await log(TESS, film, { watchedOn: yesterday, review: "My own." });
    const maras = await log(MARA, film, { watchedOn: yesterday, review: "Mara’s newest." });
    await log(MARA, film, { watchedOn: await daysAgo(2), review: "Mara’s other." });
    const theos = await log(THEO, film, { watchedOn: await daysAgo(3), review: "Theo’s." });
    await log(IDA, film, { watchedOn: yesterday, review: "Ida’s, private.", reviewPrivate: true });

    expect((await reviewsWrittenLately(TESS)).map(({ review }) => review.id)).toEqual([maras, theos]);
    expect((await reviewsWrittenLately(TESS, [maras])).map(({ review }) => review.text)).toEqual(["Mara’s other.", "Theo’s."]);
  });

  it("goes by the watch day, or the day a log was made on the site, and never counts a review a file brought with no day", async () => {
    const film = await addFilm(database, 704, { year: 2010 });
    await log(MARA, film, { watchedOn: await daysAgo(HOME_WRITTEN_LATELY_DAYS + 1), review: "Too long ago." });
    expect(await reviewsWrittenLately(TESS)).toEqual([]);

    // Written on "Seen any of these?", which gives a log no watch day: the day it was made stands.
    const madeHere = await log(THEO, film, { watchedOn: null, review: "Made on the site today." });
    const [{ id: importId }] = await sql<{ id: string }>("insert into imports (user_id) values ($1) returning id", [IDA]);
    await log(IDA, film, { watchedOn: null, review: "From a file, with no day.", importId });
    expect((await reviewsWrittenLately(TESS)).map(({ review }) => review.id)).toEqual([madeHere]);
  });

  it("leaves out what sits in Thoughts", async () => {
    const film = await addFilm(database, 705, { year: 2010 });
    const thought = await log(MARA, film, { watchedOn: await daysAgo(1), review: "lol" });
    await sql(
      `insert into review_checks (log_id, prompt_version, model, text_hash, status, about_film, reaction, specific, not_watched, passes)
       select id, 'made-up', 'made-up', encode(sha256(convert_to(review, 'UTF8')), 'hex'), 'checked', false, false, false, false, false from logs where id = $1`,
      [thought],
    );
    expect(await reviewsWrittenLately(TESS)).toEqual([]);
    // The people a reader follows are theirs to read whole: "What they wrote" keeps it.
    await follow(TESS, MARA);
    expect((await reviewsByFollowed(TESS)).map(({ review }) => review.id)).toEqual([thought]);
  });
});
