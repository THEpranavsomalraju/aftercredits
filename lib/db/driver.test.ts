import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DATABASE_RECONNECT_SECONDS,
  DOUBLE_BILLS_MAX,
  EVERYONE_FALLBACK_MEAN,
  EVERYONE_START_RATINGS,
  FAVOURITES_MAX,
  FILMS_FOR_LOGS_BUDGET_MS,
  FILM_REFRESH_AFTER_DAYS,
  FOLLOWS_MAX,
  LOG_BATCH_MAX,
  LOG_STORED_TEXT_MAX_CHARS,
  LISTS_MAX,
  LOGS_MAX,
  LOGS_TOTAL_CHARS_MAX,
  MORE_FROM_WRITER_COUNT,
  RATE_LIMITS,
  RECORD_MAX,
  REPORTS_OPEN_MAX,
  REVIEWS_PAGE_SIZE,
  RATER_MIN_WEIGHT,
  SAVED_FILMS_MAX,
} from "@/lib/config";
import { closeReport, openReports, removeReview } from "@/lib/admin/saved";
import { deleteAccount } from "@/lib/auth/delete-account";
import { listRecord, saveRecordBatch } from "@/lib/calls/database";
import { recordBatchSchema } from "@/lib/calls/wire";
import { listBills, setBills } from "@/lib/double-bills/database";
import { billsToKeepSchema } from "@/lib/double-bills/wire";
import { listFavourites, setFavourites } from "@/lib/favourites/database";
import { openFilm } from "@/lib/films/database";
import { countAgain, overLimit, sweepEnded } from "@/lib/limits";
import { myLogSchema } from "@/lib/logs/mine";
import { addLog, countedRatings, listLogs, saveBatch } from "@/lib/logs/saved";
import { addList, listLists, setListFilms } from "@/lib/lists/database";
import { listFilmsSchema, newListSchema } from "@/lib/lists/wire";
import { logBatchSchema, newLogSchema, type NewLog } from "@/lib/logs/wire";
import { follow, listFollowing, unfollow } from "@/lib/people/follows";
import { myPicture, pictureFor, pictureForVisitors, removePicture, savePicture } from "@/lib/profile/picture-saved";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { idForNobody, saveReport } from "@/lib/reports/saved";
import { newReportSchema } from "@/lib/reports/wire";
import { openAppeals, overturnedCases, ruleOnAppeal } from "@/lib/reviews/check/appeals";
import { appealMyReview, myReviewCheck, sayIWatched } from "@/lib/reviews/check/mine";
import { saveOutcome } from "@/lib/reviews/check/saved";
import { answered } from "@/lib/reviews/check/test-checks";
import { countPublicReviews, moreReviewsBy, myThoughtsOf, publicReviewsOf, reviewFor } from "@/lib/reviews/saved";
import { cursorSchema, reviewsRequestSchema } from "@/lib/reviews/wire";
import { addSavedFilm, listSavedFilms, removeSavedFilm, saveSavedBatch } from "@/lib/saved/database";
import { savedFilmSchema } from "@/lib/saved/model";
import { savedBatchSchema } from "@/lib/saved/wire";
import { readEveryone, readSiteMean } from "@/lib/scores/saved";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { getDatabase, isAlreadyTaken } from "./index";
import { filmGenres, films, peopleCredits, profiles } from "./schema";

// The other tests use a small Postgres inside Node, through another driver. These use the driver the live site uses,
// because the errors it gives and the way it reconnects are its own. "npm run db:test" starts a full, temporary
// Postgres for them and sets TEST_DATABASE_URL. Without it, as in "npm run check", they are skipped.
const address = process.env.TEST_DATABASE_URL;

// What opening a film needs around it. Nothing here reaches TMDB.
const page = vi.hoisted(() => ({ later: [] as (() => Promise<void>)[], accent: () => null as string | null }));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
  after: (work: () => Promise<void>) => void page.later.push(work),
}));
vi.mock("@/lib/auth/session", () => ({ isSignedIn: async () => true }));
vi.mock("@/lib/tmdb/poster-color", () => ({ posterAccent: async () => page.accent() }));

const mara = { username: "mara", displayName: "Mara", about: "", link: "https://mara.example/", pronouns: "she / her", showCounts: false };

describe.skipIf(!address)("the driver the live site uses", () => {
  // Stands between the driver and Postgres, so a test can cut the connection and bring it back.
  let door: Server;
  let port = 0;
  const open = new Set<Socket>();
  const openDoor = () => new Promise<void>((resolve) => door.listen(port, "127.0.0.1", resolve));

  beforeAll(async () => {
    const url = new URL(address!);
    const postgresPort = Number(url.port);
    door = createServer((from) => {
      const to = connect(postgresPort, "127.0.0.1");
      from.pipe(to).pipe(from);
      for (const socket of [from, to]) {
        open.add(socket);
        socket.on("error", () => {}).on("close", () => (from.destroy(), to.destroy()));
      }
    });
    await openDoor();
    port = (door.address() as AddressInfo).port;
    url.port = String(port);
    vi.stubEnv("DATABASE_URL", url.href);
  });

  afterAll(async () => {
    await getDatabase().$client.end();
    door.close();
  });

  /** A new account, as Supabase makes it when a person signs up. */
  async function person(): Promise<string> {
    const [{ id }] = await getDatabase().$client`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    return id;
  }

  it("saves a profile, and says a username is taken when the unique index refuses it", async () => {
    const id = await person();
    expect(await saveProfile(id, mara)).toEqual(mara);
    expect(await openProfile(id)).toEqual(mara);
    expect(await saveProfile(await person(), mara)).toBe("taken");
  });

  it("lets one of many people who send one name at the same moment have it", async () => {
    const people = await Promise.all(Array.from({ length: 12 }, person));
    const outcomes = await Promise.all(people.map((id) => saveProfile(id, { ...mara, username: "reel" })));
    expect(outcomes.filter((outcome) => outcome !== "taken")).toHaveLength(1);
  });

  it("does not call another refusal a taken username", async () => {
    const insert = getDatabase().insert(profiles).values({ id: await person(), username: "Not Allowed" });
    const refused = await insert.catch((error: unknown) => error);
    expect(refused).toMatchObject({ cause: { code: "23514", constraint_name: "profiles_username_allowed" } });
    expect(isAlreadyTaken(refused, "profiles_username_key")).toBe(false);
  });

  it("keeps a profile picture's bytes exactly, replaces it on a second save, and deletes it with the account", async () => {
    const [id, reader] = [await person(), await person()];
    await saveProfile(id, { ...mara, username: "pictured" });
    await saveProfile(reader, { ...mara, username: "looking" });
    // Every value a byte can have, so nothing is lost or changed on the way in or out.
    const first = { image: Buffer.from(Array.from({ length: 512 }, (_, at) => at % 256)), version: "0123456789abcdef" };
    const second = { image: Buffer.from("RIFF another made-up picture"), version: "fedcba9876543210" };

    expect(await savePicture(id, first)).toBe(first.version);
    expect((await myPicture(id))?.image.equals(first.image)).toBe(true);
    expect((await pictureFor(reader, "pictured"))?.image.equals(first.image)).toBe(true);
    expect((await pictureForVisitors("PICTURED"))?.version).toBe(first.version);
    expect(await savePicture(id, second)).toBe(second.version);
    expect((await pictureFor(reader, "pictured"))?.image.equals(second.image)).toBe(true);
    expect((await listFollowing(reader)).map((followed) => followed.picture)).toEqual([]);
    await follow(reader, "pictured");
    expect((await listFollowing(reader)).map((followed) => followed.picture)).toEqual([second.version]);

    expect(await deleteAccount(id, "pictured")).toBe(true);
    const [{ left }] = await getDatabase().$client`select count(*)::int as left from profile_pictures where person_id = ${id}`;
    expect(left).toBe(0);
    expect(await pictureFor(reader, "pictured")).toBeNull();
    expect(await removePicture(reader)).toBe(false);
  });

  it("deletes an account with its import and that import's logs, once, however many requests arrive together", async () => {
    const [id, other] = [await person(), await person()];
    await saveProfile(id, { ...mara, username: "leaving" });
    await saveProfile(other, { ...mara, username: "staying" });
    const { $client } = getDatabase();
    // A log points at its import with no "on delete" rule, so Postgres must see both go in one statement.
    await $client`
      with film as (insert into films (title) values ('Made up') returning id),
           made as (insert into imports (user_id) values (${id}) returning id)
      insert into logs (user_id, film_id, rating, import_id) select ${id}, film.id, 4, made.id from film, made`;

    expect(await deleteAccount(other, "leaving")).toBe(false);
    const outcomes = await Promise.all(Array.from({ length: 8 }, () => deleteAccount(id, "leaving")));
    expect(outcomes.filter((deleted) => deleted)).toHaveLength(1);
    const [left] = await $client`
      select (select count(*)::int from auth.users where id = ${id}) as accounts,
             (select count(*)::int from logs where user_id = ${id}) as logs,
             (select count(*)::int from imports where user_id = ${id}) as imports`;
    expect(left).toEqual({ accounts: 0, logs: 0, imports: 0 });
    expect(await openProfile(other)).toMatchObject({ username: "staying" });
  });

  describe("many people opening one film at the same moment", () => {
    // Each answer names other people, so a film made from two answers would show.
    const tmdb = vi.fn(async () => {
      const answer = tmdb.mock.calls.length;
      const cast = Array.from({ length: 1 + (answer % 3) }, (_, order) => ({ id: 500 + order, name: `Actor ${order} of answer ${answer}`, order }));
      return Response.json({
        id: 101,
        title: `Answer ${answer}`,
        release_date: "2019-03-08",
        runtime: 100,
        overview: "",
        genres: [{ name: "Drama" }],
        poster_path: "/poster.jpg",
        backdrop_path: null,
        credits: { cast, crew: [] },
      });
    });
    const openMany = () => Promise.all(Array.from({ length: 20 }, () => openFilm(101)));

    // How long each test here may take, in milliseconds. One round of openMany is about 20 transactions, one after
    // another, because each waits for the film's row. Measured: a round takes 20 to 60 ms on a laptop, and about
    // 130 ms when every commit waits for the disk, which the test database no longer does (db/testdb). So twenty
    // rounds are about 1 second and at worst 2.6. The limits leave room for a runner ten times slower than that.
    const ONE_ROUND_MS = 15_000;
    const TWENTY_ROUNDS_MS = 30_000;

    // Vitest does not stop a test that runs out of time: it goes on to the next one while the first is still
    // opening and deleting films. So each test hands its work over here, stops at its next step once it is out of
    // time, and the next test waits for it to have stopped before it starts from a table of its own making.
    let stillRunning: Promise<unknown> = Promise.resolve();
    function run(work: () => Promise<void>): Promise<void> {
      const running = work();
      stillRunning = running.catch(() => {});
      return running;
    }

    beforeAll(() => {
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb);
    });
    afterAll(() => void vi.unstubAllGlobals());

    beforeEach(async () => {
      await stillRunning;
      await getDatabase().$client`delete from films`;
      page.later.length = 0;
      page.accent = () => null;
    });

    it("saves a new film once, with the cast of one answer", { timeout: ONE_ROUND_MS }, () => run(async () => {
      const opened = await openMany();
      expect(new Set(opened.map((film) => film?.rowId)).size).toBe(1);

      const [film, ...others] = await getDatabase().select().from(films);
      expect(others).toEqual([]);
      const cast = await getDatabase().select().from(peopleCredits);
      expect(cast).toHaveLength(1 + (Number(film.title.split(" ")[1]) % 3));
      for (const { name } of cast) expect(name).toMatch(new RegExp(`of answer ${film.title.split(" ")[1]}$`));
      expect(await getDatabase().select().from(filmGenres)).toHaveLength(1);
    }));

    it("keeps the color that only one of them got from the poster", { timeout: TWENTY_ROUNDS_MS }, ({ signal }) => run(async () => {
      // Which one gets it differs per round, because the harm needs two saves to overlap in one order.
      for (let lucky = 1; lucky <= 20; lucky++) {
        // Out of time: the test has already failed, and the next one is waiting for this to stop.
        signal.throwIfAborted();
        await getDatabase().$client`delete from films`;
        let asked = 0;
        page.accent = () => (++asked === lucky ? "#abcdef" : null);
        await openMany();
        expect((await getDatabase().select().from(films))[0].accentHex).toBe("#abcdef");
      }
    }));

    it("refreshes an old copy once", { timeout: ONE_ROUND_MS }, () => run(async () => {
      // The copy is this test's own, so it is here whatever happened to the tests before.
      await openMany();
      page.later.length = 0;
      await getDatabase().$client`update films set updated_at = now() - make_interval(days => ${FILM_REFRESH_AFTER_DAYS + 1})`;
      tmdb.mockClear();
      await openMany();
      expect(page.later).toHaveLength(20);
      await Promise.all(page.later.splice(0).map((work) => work()));
      expect(tmdb).toHaveBeenCalledTimes(1);
    }));
  });

  // After the films above on purpose: those tests empty the films table, which a film with logs does not allow.
  describe("logs", () => {
    /** A film nobody added and TMDB does not have, so no row stands for it and none can. */
    const NO_SUCH_FILM = 999;
    /** A film nobody added yet, on a day when TMDB fails for it. */
    const FILM_TMDB_FAILS_FOR = 503;
    /** Stands in for TMDB. It has every other film, and nothing here reaches the real one. */
    const tmdb = testTmdb();
    tmdb.answer = (tmdbId) => {
      if (tmdbId === NO_SUCH_FILM) return tmdbSays(404);
      if (tmdbId === FILM_TMDB_FAILS_FOR) return tmdbSays(503);
      return Response.json(madeUpTmdbFilm(tmdbId));
    };
    let film = "";
    // Ids are shared by every person in the table, so each test names its logs from a number of its own.
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const windowLog = (n: number) => newLogSchema.parse({ id: id(n), tmdbId: 1398, watchedOn: "2026-12-20", rating: 4, text: "Quiet and exact." });
    const fileLogs = (from: number, count: number, more: Record<string, unknown> = {}) =>
      Array.from({ length: count }, (_, i) => ({ id: id(from + i), tmdbId: 1398, text: "", ...more }));
    const logCount = async (userId: string) => (await listLogs(userId)).total;

    beforeAll(async () => {
      [{ id: film }] = await getDatabase().$client`insert into films (tmdb_id, title) values (1398, 'Stalker') returning id`;
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb.fetch);
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterAll(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it("saves a log and reads it back, in the shape the screens draw", async () => {
      const tess = await person();
      const saved = await addLog(tess, windowLog(1));
      expect(saved).toMatchObject({ made: true, log: { id: id(1), rating: 4, text: "Quiet and exact.", watchedOn: "2026-12-20" } });
      const { logs } = await listLogs(tess);
      expect(logs).toEqual([(saved as { log: unknown }).log]);
      // This driver writes a moment in its own way, so the moment is read here as well.
      expect(myLogSchema.parse(logs[0])).toEqual(logs[0]);
      expect(Math.abs(Date.parse(logs[0].loggedAt) - Date.now())).toBeLessThan(60_000);
    });

    it("works out a film's Everyone score from its ratings, each weighed by its rater's history", async () => {
      const [{ id: scored }] = await getDatabase().$client`
        insert into films (tmdb_id, title, release_date, facts)
        values (1400, 'Mirror', '1975-03-07', '{"tmdbRating": {"average": 8, "votes": 900}}') returning id`;
      const [regular, newcomer, stopped] = [await person(), await person(), await person()];
      await getDatabase().$client`insert into profiles (id) values (${regular}), (${newcomer}), (${stopped})`;
      // The regular has rated the film above and nine more along the scale. The newcomer has rated only this one.
      await getDatabase().$client`
        insert into films (tmdb_id, title) select 2000 + n, 'Filler ' || n from generate_series(1, 9) n`;
      await getDatabase().$client`
        insert into logs (user_id, film_id, rating)
        select ${regular}, id, (tmdb_id - 2000) * 0.5 from films where tmdb_id between 2001 and 2009`;
      await getDatabase().$client`
        insert into logs (user_id, film_id, rating, did_not_finish, received_at) values
          (${regular}, ${scored}, 5, false, '2026-06-01T00:00:00Z'),
          (${newcomer}, ${scored}, 0.5, false, '2026-06-02T00:00:00Z'),
          (${stopped}, ${scored}, null, true, '2026-06-03T00:00:00Z')`;

      const everyone = await readEveryone(1400, Date.parse("2026-12-23T12:00:00Z"));
      // It starts at TMDB's 4 stars as EVERYONE_START_RATINGS ratings. The regular's 5 counts in full, the newcomer's 0.5 for the least.
      const sum = EVERYONE_START_RATINGS * 4 + 5 + RATER_MIN_WEIGHT * 0.5;
      expect(everyone).toMatchObject({ ratings: 2, startsFrom: "tmdb", didNotFinish: 1, watchedAgain: 0, waiting: { notScreened: 0, burst: 0 } });
      expect(everyone!.score).toBeCloseTo(sum / (EVERYONE_START_RATINGS + 1 + RATER_MIN_WEIGHT));
      expect(await readSiteMean()).toBe(EVERYONE_FALLBACK_MEAN);
    });

    it("saves a batch of the most logs a batch may hold, in one transaction", async () => {
      const tess = await person();
      const answer = await saveBatch(tess, logBatchSchema.parse({ add: fileLogs(100, LOG_BATCH_MAX, { importId: id(190), loggedAt: "2019-04-03T08:00:00.000Z" }) }));
      expect(answer.notSaved).toEqual([]);
      expect(answer.saved).toHaveLength(LOG_BATCH_MAX);
      expect(answer.saved[0]).toMatchObject({ importId: id(190), loggedAt: "2019-04-03T08:00:00.000Z" });
      expect(await logCount(tess)).toBe(LOG_BATCH_MAX);
    });

    it("saves the rest of a batch when one film is not one we have", async () => {
      const tess = await person();
      const [first, bad, last] = fileLogs(200, 3);
      const answer = await saveBatch(tess, logBatchSchema.parse({ add: [first, { ...bad, tmdbId: NO_SUCH_FILM }, last] }));
      expect(answer.notSaved).toEqual([{ id: bad.id, reason: "film-not-found" }]);
      expect(answer.saved.map((log) => log.id)).toEqual([first.id, last.id]);
      expect(await logCount(tess)).toBe(2);
    });

    describe("of films we do not have yet", () => {
      /** How many rows stand for each of these films, and how many credits each has. */
      const savedFilms = (tmdbIds: number[]) => getDatabase().$client<{ tmdb_id: number; credits: number }[]>`
        select tmdb_id, (select count(*)::int from people_credits c where c.film_id = films.id) as credits
        from films where tmdb_id in ${getDatabase().$client(tmdbIds)} order by tmdb_id`;
      /** A batch of logs, one for each of these films. */
      const logsOf = (from: number, tmdbIds: number[]) => logBatchSchema.parse({ add: tmdbIds.map((tmdbId, i) => ({ id: id(from + i), tmdbId, text: "" })) });

      it("saves a new film once when many people log it at the same moment", async () => {
        tmdb.delayMs = () => 20;
        const people = await Promise.all(Array.from({ length: 12 }, person));
        const outcomes = await Promise.all(
          people.map((who, i) => addLog(who, newLogSchema.parse({ id: id(2000 + i), tmdbId: 7001, watchedOn: "2026-12-20", rating: 4, text: "" }))),
        );
        for (const outcome of outcomes) expect(outcome).toMatchObject({ made: true, log: { film: { title: "Made-up film 7001", director: "Ana Reyes" } } });
        // One row, with the credits of one save: a director and one name of the cast.
        expect(await savedFilms([7001])).toEqual([{ tmdb_id: 7001, credits: 2 }]);
      });

      it("saves each film once, and never waits for ever, when batches bring the same new films in other orders", async () => {
        tmdb.delayMs = () => 5;
        const tmdbIds = Array.from({ length: 20 }, (_, i) => 7100 + i);
        const people = await Promise.all(Array.from({ length: 8 }, person));
        const answers = await Promise.all(
          people.map((who, i) => {
            // Each person's file lists the films from another place, and every second one backwards.
            const turned = [...tmdbIds.slice(i * 2), ...tmdbIds.slice(0, i * 2)];
            return saveBatch(who, logsOf(2100 + i * 20, i % 2 === 0 ? turned : turned.reverse()));
          }),
        );
        for (const answer of answers) {
          expect(answer.notSaved).toEqual([]);
          expect(answer.saved).toHaveLength(tmdbIds.length);
        }
        expect(await savedFilms(tmdbIds)).toEqual(tmdbIds.map((tmdbId) => ({ tmdb_id: tmdbId, credits: 2 })));
      });

      it("holds nobody, and keeps no transaction open, while it waits for TMDB", async () => {
        const tess = await person();
        const sql = getDatabase().$client;
        tmdb.delayMs = () => 1500;
        tmdb.asked.length = 0;

        let answered = false;
        const slow = saveBatch(tess, logsOf(2400, [7200])).finally(() => (answered = true));
        while (tmdb.asked.length === 0) await new Promise((resolve) => setTimeout(resolve, 5));

        expect(await sql`select pid from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'`).toEqual([]);
        // The same person's other write goes straight through, because nothing of theirs is held yet.
        expect(await addLog(tess, windowLog(2401))).toMatchObject({ made: true });
        expect(answered).toBe(false);

        expect((await slow).saved.map((log) => log.id)).toEqual([id(2400)]);
        tmdb.delayMs = () => 0;
      });

      it("names the film TMDB failed for and saves the rest", async () => {
        const tess = await person();
        const answer = await saveBatch(tess, logsOf(2500, [7300, FILM_TMDB_FAILS_FOR, 1398, NO_SUCH_FILM]));
        expect(answer.notSaved).toEqual([
          { id: id(2501), reason: "film-unavailable" },
          { id: id(2503), reason: "film-not-found" },
        ]);
        expect(answer.saved.map((log) => log.id)).toEqual([id(2500), id(2502)]);
        expect(await savedFilms([7300, FILM_TMDB_FAILS_FOR, NO_SUCH_FILM])).toEqual([{ tmdb_id: 7300, credits: 2 }]);
      });

      it("saves a full batch of logs of new films inside the time it may take, with a TMDB as slow as the real one", { timeout: 20_000 }, async () => {
        const tess = await person();
        // The real TMDB answers for one film with its credits in about 150 to 400 milliseconds.
        tmdb.delayMs = (tmdbId) => 150 + ((tmdbId * 37) % 250);
        const tmdbIds = Array.from({ length: LOG_BATCH_MAX }, (_, i) => 8000 + i);

        const start = Date.now();
        const answer = await saveBatch(tess, logsOf(2600, tmdbIds));
        const took = Date.now() - start;
        tmdb.delayMs = () => 0;

        expect(answer.notSaved).toEqual([]);
        expect(answer.saved).toHaveLength(LOG_BATCH_MAX);
        expect(await savedFilms(tmdbIds)).toHaveLength(LOG_BATCH_MAX);
        expect(took).toBeLessThan(FILMS_FOR_LOGS_BUDGET_MS);
        // Shown in the test run, so the time it really took can be read there.
        process.stdout.write(`A batch of ${LOG_BATCH_MAX} logs of new films took ${took} ms.\n`);
      });
    });

    it("refuses a log that points at another person's import", async () => {
      const [tess, mara] = [await person(), await person()];
      await saveBatch(mara, logBatchSchema.parse({ add: fileLogs(300, 1, { importId: id(390) }) }));
      const answer = await saveBatch(tess, logBatchSchema.parse({ add: fileLogs(301, 2, { importId: id(390) }) }));
      expect(answer.saved).toEqual([]);
      expect(answer.notSaved).toEqual([
        { id: id(301), reason: "not-found" },
        { id: id(302), reason: "not-found" },
      ]);
      expect(await getDatabase().$client`select user_id from logs where import_id = ${id(390)}`).toEqual([{ user_id: mara }]);
    });

    it("undoes the whole batch when the database refuses one row", async () => {
      const tess = await person();
      await addLog(tess, windowLog(400));
      // Stands in for anything the database refuses that the checks before it did not catch: a second film that may not be logged.
      const [{ id: banned }] = await getDatabase().$client`insert into films (tmdb_id, title) values (593, 'Solaris') returning id`;
      await getDatabase().$client.unsafe(`alter table logs add constraint no_solaris check (film_id <> '${banned}')`);
      try {
        const [fine, refusedRow] = fileLogs(401, 2);
        const refused = saveBatch(tess, logBatchSchema.parse({ add: [fine, { ...refusedRow, tmdbId: 593 }], remove: [id(400)] }));
        await expect(refused).rejects.toMatchObject({ cause: { code: "23514" } });
        expect((await listLogs(tess)).logs.map((log) => log.id)).toEqual([id(400)]);
      } finally {
        await getDatabase().$client.unsafe("alter table logs drop constraint no_solaris");
      }
    });

    it("saves one log when the same one arrives many times at the same moment", async () => {
      const tess = await person();
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => addLog(tess, windowLog(500))));
      expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
      expect(outcomes.filter((outcome) => typeof outcome === "object" && !outcome.made)).toHaveLength(7);
      expect(await logCount(tess)).toBe(1);
    });

    it("lets one person have an id that two send at the same moment", async () => {
      const [tess, mara] = [await person(), await person()];
      const outcomes = await Promise.all([addLog(tess, windowLog(600)), addLog(mara, windowLog(600))]);
      expect(outcomes.filter((outcome) => outcome === "taken")).toHaveLength(1);
      expect((await logCount(tess)) + (await logCount(mara))).toBe(1);
    });

    it("never goes over the most characters one account may hold when many reviews arrive together", async () => {
      const tess = await person();
      await openProfile(tess);
      const whole = LOGS_TOTAL_CHARS_MAX / LOG_STORED_TEXT_MAX_CHARS;
      // Room for ten characters, and six reviews of six.
      await getDatabase().$client`
        insert into logs (user_id, film_id, review)
        select ${tess}, ${film}, repeat('a', case when n = 1 then ${LOG_STORED_TEXT_MAX_CHARS - 10}::int else ${LOG_STORED_TEXT_MAX_CHARS}::int end)
        from generate_series(1, ${whole}::int) as n`;
      const sixChars = (n: number) => newLogSchema.parse({ id: id(n), tmdbId: 1398, watchedOn: "2026-12-20", rating: 4, text: "Six ch" });
      const outcomes = await Promise.all(Array.from({ length: 6 }, (_, i) => addLog(tess, sixChars(800 + i))));
      expect(outcomes.filter((outcome) => outcome === "too-much-text")).toHaveLength(5);
      expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
      const [{ chars }] = await getDatabase().$client`select sum(char_length(review))::int as chars from logs where user_id = ${tess}`;
      expect(chars).toBe(LOGS_TOTAL_CHARS_MAX - 4);
    });

    it("reads a moment from long ago back as itself", async () => {
      const tess = await person();
      const moments = ["1888-01-01T00:00:00.000Z", "1901-06-15T12:30:45.123Z", "2019-04-03T08:00:00.000Z"];
      const add = moments.map((loggedAt, i) => ({ id: id(900 + i), tmdbId: 1398, text: "", loggedAt }));
      const { saved } = await saveBatch(tess, logBatchSchema.parse({ add }));
      expect(saved.map((log) => log.loggedAt)).toEqual(moments);
    });

    it("holds a person while their log is written without making another table's check on them wait", { timeout: 20_000 }, async () => {
      const [tess, mara] = [await person(), await person()];
      await openProfile(tess);
      await openProfile(mara);
      const sql = getDatabase().$client;
      // Stops the write in the middle: it has taken its hold on Tess, and then cannot read the logs table.
      const stopper = await sql.reserve();
      await stopper`begin`;
      await stopper`lock table logs in access exclusive mode`;
      try {
        const writing = addLog(tess, windowLog(950));
        let waiting = 0;
        while (waiting === 0) [{ waiting }] = await sql`select count(*)::int as waiting from pg_stat_activity where wait_event_type = 'Lock'`;

        // Mara follows Tess. The follows table points at Tess's profile row, so the database checks that row now.
        // With a plain "for update" hold this would wait for the write, and here it must not.
        const followed = await Promise.race([
          sql`insert into follows (follower_id, followee_id) values (${mara}, ${tess}) returning followee_id`,
          new Promise<never>((_, refuse) => setTimeout(() => refuse(new Error("The follow waited for the log to be written.")), 3000)),
        ]);
        expect(followed).toEqual([{ followee_id: tess }]);

        await stopper`commit`;
        expect(await writing).toMatchObject({ made: true });
      } finally {
        await stopper`rollback`.catch(() => {});
        stopper.release();
      }
    });

    it("never goes over the limit when many logs arrive together", async () => {
      const tess = await person();
      await openProfile(tess);
      await getDatabase().$client`insert into logs (user_id, film_id) select ${tess}, ${film} from generate_series(1, ${LOGS_MAX - 2})`;
      const outcomes = await Promise.all(Array.from({ length: 6 }, (_, i) => addLog(tess, windowLog(700 + i))));
      expect(outcomes.filter((outcome) => outcome === "full")).toHaveLength(4);
      expect(await logCount(tess)).toBe(LOGS_MAX);
    });

    // Other people's reviews (lib/reviews/saved.ts), with the driver and the Postgres the live site has.
    // Tess writes and Mara reads. A film of their own, so no other test's logs are among its reviews.
    describe("other people's reviews", () => {
      const FILM = 4242;
      let names = 0;
      /** A new person with a username, which a writer needs before anyone else can read them. */
      async function writer(): Promise<string> {
        const who = await person();
        await saveProfile(who, { ...mara, username: `writer_${++names}`, displayName: "Writer" });
        return who;
      }
      const review = (n: number, more: Record<string, unknown> = {}) =>
        newLogSchema.parse({ id: id(n), tmdbId: FILM, watchedOn: "2026-12-20", rating: 4, text: `Review number ${n}.`, ...more });
      /** Saves a log, and fails the test when it was not saved, so no check below passes on a log that is not there. */
      const write = async (who: string, log: NewLog) => expect(await addLog(who, log)).toMatchObject({ made: true });
      const idsFor = async (reader: string) => (await publicReviewsOf(FILM, reader, "reviews")).reviews.map((one) => one.id);

      beforeAll(async () => {
        await getDatabase().$client`insert into films (tmdb_id, title) values (${FILM}, 'Mirror')`;
      });

      it("gives a public review to another person, and keeps every private kind from them by list and by id", async () => {
        const [tess, olga, mara] = [await writer(), await writer(), await writer()];
        const nameless = await person();
        await write(tess, review(9000));
        await write(tess, review(9001, { onlyMe: true }));
        await write(tess, review(9002, { unpublished: true }));
        await write(tess, review(9003));
        await getDatabase().$client`update logs set review_removed_at = now() where id = ${id(9003)}`;
        await write(tess, review(9004, { text: "" }));
        await write(nameless, review(9005));
        await write(olga, review(9006));
        await getDatabase().$client`insert into blocks (blocker_id, blocked_id) values (${olga}, ${mara})`;
        const blockedByMara = await writer();
        await write(blockedByMara, review(9007));
        await getDatabase().$client`insert into blocks (blocker_id, blocked_id) values (${mara}, ${blockedByMara})`;

        expect(await idsFor(mara)).toEqual([id(9000)]);
        expect(await countPublicReviews(FILM, mara)).toEqual({ reviews: 1, thoughts: 0 });
        expect(await reviewFor(id(9000), mara)).toMatchObject({ mine: false, review: { id: id(9000), filmId: `tmdb-${FILM}`, rating: 4, text: "Review number 9000." } });
        for (const kept of [9001, 9002, 9003, 9004, 9005, 9006, 9007]) expect(await reviewFor(id(kept), mara), String(kept)).toBeNull();
        // A review that was never written is the same answer.
        expect(await reviewFor(id(9099), mara)).toBeNull();

        // Each is there for its writer, by its id.
        for (const own of [9000, 9001, 9002, 9003, 9004]) expect(await reviewFor(id(own), tess), String(own)).toMatchObject({ mine: true, review: { id: id(own) } });
        expect(await reviewFor(id(9005), nameless)).toMatchObject({ mine: true });
        // And someone neither of them blocked reads both.
        expect((await idsFor(tess)).sort()).toEqual([id(9000), id(9006), id(9007)]);
      });

      it("never gives who they watched with, their tags or the import, and does not say rewatch because of a private earlier log", async () => {
        const [tess, mara] = [await writer(), await writer()];
        await write(tess, review(9010, { watchedOn: "2026-01-05", onlyMe: true, text: "" }));
        await saveBatch(tess, logBatchSchema.parse({ add: [{ ...review(9011, { watchedWith: "Ingrid from work" }), tags: ["secret-tag"], importId: id(9019) }] }));

        const answers = JSON.stringify([await publicReviewsOf(FILM, mara, "reviews"), await reviewFor(id(9011), mara), await reviewFor(id(9011), tess)]);
        expect(answers).toContain("Review number 9011.");
        for (const secret of ["Ingrid", "secret-tag", id(9019), tess]) expect(answers).not.toContain(secret);
        expect((await reviewFor(id(9011), mara))?.review.rewatch).toBe(false);

        // The same earlier log, once it is not private, makes it a rewatch.
        await getDatabase().$client`update logs set only_me = false where id = ${id(9010)}`;
        expect((await reviewFor(id(9011), mara))?.review.rewatch).toBe(true);
      });

      // The two tabs, the appeal and "I watched it" (#44), which all hang on a hash the database works out from
      // the review's words. This is the Postgres and the driver the live site has.
      it("sorts a film's reviews into the two tabs by what the check stored, and leaves a not-watched rating out of the score", async () => {
        const TABS_FILM = 4245;
        await getDatabase().$client`insert into films (tmdb_id, title, year) values (${TABS_FILM}, 'Nostalghia', 1983)`;
        const [{ id: filmRow }] = await getDatabase().$client`select id from films where tmdb_id = ${TABS_FILM}`;
        const [tess, mara] = [await writer(), await writer()];
        const words = { 9201: "Nostalghia. The candle walk wrecked me — «ça alors».", 9202: "Didn’t watch it. 😴", 9203: "Nostalghia." };
        for (const [n, text] of Object.entries(words)) await write(tess, review(Number(n), { tmdbId: TABS_FILM, text, rating: 2 }));
        const tabIds = async (tab: "reviews" | "thoughts") => (await publicReviewsOf(TABS_FILM, mara, tab)).reviews.map((one) => one.id).sort();

        // Not checked yet: all three sit in Reviews.
        expect(await tabIds("reviews")).toEqual([id(9201), id(9202), id(9203)]);
        expect(await saveOutcome(id(9201), words[9201], answered())).not.toBeNull();
        expect(await saveOutcome(id(9202), words[9202], answered({ film: null, reaction: null, specific: null, notWatched: "Didn’t watch it" }))).not.toBeNull();
        expect(await saveOutcome(id(9203), words[9203], answered({ reaction: null, specific: null }))).not.toBeNull();
        expect(await tabIds("reviews")).toEqual([id(9201)]);
        expect(await tabIds("thoughts")).toEqual([id(9202), id(9203)]);
        expect(await countPublicReviews(TABS_FILM, mara)).toEqual({ reviews: 1, thoughts: 2 });
        expect(await myThoughtsOf(TABS_FILM, tess)).toHaveLength(2);
        expect(await myThoughtsOf(TABS_FILM, mara)).toEqual([]);

        // The writer appeals one, and a person moves it. Nobody else can.
        expect(await appealMyReview(mara, id(9203))).toBeNull();
        expect(await appealMyReview(tess, id(9203))).toMatchObject({ check: { sits: "thoughts", appeal: "asked" } });
        expect((await openAppeals()).appeals.map((appeal) => appeal.logId)).toContain(id(9203));
        expect(await ruleOnAppeal(id(9203), "moved")).toMatchObject({ status: "moved" });
        expect(await tabIds("thoughts")).toEqual([id(9202)]);
        expect(await myReviewCheck(tess, id(9203))).toMatchObject({ check: { sits: "reviews", appeal: "moved" } });
        expect((await overturnedCases()).map((one) => one.id)).toContain(`overturned-${id(9203)}`);

        // The newest of her three ratings is the one that counts, until its review says she did not watch it.
        await getDatabase().$client`update logs set watched_on = '2026-12-21', rating = 5 where id = ${id(9202)}`;
        const counted = async () => (await countedRatings(filmRow)).map((one) => one.rating);
        expect(await counted()).toEqual([2]);
        expect(await myReviewCheck(tess, id(9202))).toMatchObject({ check: { notWatched: "Didn’t watch it" } });
        expect(await sayIWatched(mara, id(9202))).toBeNull();
        expect(await counted()).toEqual([2]);
        expect(await sayIWatched(tess, id(9202))).toMatchObject({ check: { notWatched: null } });
        expect(await counted()).toEqual([5]);
      });

      // "More from" on the review page (moreReviewsBy). The writer is named by the username a reader already has.
      describe("more from one writer", () => {
        // A film of their own, so the checks above never count these reviews.
        const OWN_FILM = 4244;
        const theirs = (n: number, more: Record<string, unknown> = {}) => review(n, { tmdbId: OWN_FILM, ...more });
        beforeAll(async () => {
          await getDatabase().$client`insert into films (tmdb_id, title, year) values (${OWN_FILM}, 'Stalker', 1979)`;
        });
        const usernameOf = async (who: string): Promise<string> =>
          (await getDatabase().$client`select username from profiles where id = ${who}`)[0].username;
        const moreIds = async (username: string, except: number, reader: string) =>
          (await moreReviewsBy(username, id(except), reader)).map((one) => one.review.id);

        it("gives a writer's other public reviews, newest first, with the film, and never the review on screen", async () => {
          const [tess, mara] = [await writer(), await writer()];
          await write(tess, theirs(9100, { watchedOn: "2026-12-01" }));
          await write(tess, theirs(9101, { watchedOn: "2026-12-03" }));
          await write(tess, theirs(9102, { watchedOn: "2026-12-02" }));

          const more = await moreReviewsBy(await usernameOf(tess), id(9100), mara);
          expect(more.map((one) => one.review.id)).toEqual([id(9101), id(9102)]);
          expect(more[0]).toMatchObject({ review: { filmId: `tmdb-${OWN_FILM}`, text: "Review number 9101." }, film: { title: "Stalker", year: 1979, posterPath: null, accentHex: null } });
        });

        it("never holds more than MORE_FROM_WRITER_COUNT", async () => {
          const [tess, mara] = [await writer(), await writer()];
          for (let n = 0; n < MORE_FROM_WRITER_COUNT + 3; n++) await write(tess, theirs(9110 + n));
          expect(await moreIds(await usernameOf(tess), 9110, mara)).toHaveLength(MORE_FROM_WRITER_COUNT);
        });

        it("never gives a review that is only theirs, kept private, removed by an admin, or without words", async () => {
          const [tess, mara] = [await writer(), await writer()];
          await write(tess, theirs(9120));
          await write(tess, theirs(9121, { onlyMe: true }));
          await write(tess, theirs(9122, { unpublished: true }));
          await write(tess, theirs(9123));
          await getDatabase().$client`update logs set review_removed_at = now() where id = ${id(9123)}`;
          await write(tess, theirs(9124, { text: "" }));
          await write(tess, theirs(9125));

          expect(await moreIds(await usernameOf(tess), 9120, mara)).toEqual([id(9125)]);
          // Making the last one private takes it away from the very next read.
          await getDatabase().$client`update logs set review_private = true where id = ${id(9125)}`;
          expect(await moreIds(await usernameOf(tess), 9120, mara)).toEqual([]);
        });

        it("gives nothing of a writer who blocked the reader, or whom the reader blocked", async () => {
          const [olga, pia, mara, other] = [await writer(), await writer(), await writer(), await writer()];
          await write(olga, theirs(9130));
          await write(olga, theirs(9131));
          await write(pia, theirs(9132));
          await write(pia, theirs(9133));
          await getDatabase().$client`insert into blocks (blocker_id, blocked_id) values (${olga}, ${mara}), (${mara}, ${pia})`;

          expect(await moreIds(await usernameOf(olga), 9130, mara)).toEqual([]);
          expect(await moreIds(await usernameOf(pia), 9132, mara)).toEqual([]);
          // Someone neither of them blocked reads both.
          expect(await moreIds(await usernameOf(olga), 9130, other)).toEqual([id(9131)]);
          expect(await moreIds(await usernameOf(pia), 9132, other)).toEqual([id(9133)]);
        });

        it("never gives another writer's reviews, who they watched with, their tags or the import", async () => {
          const [tess, olga, mara] = [await writer(), await writer(), await writer()];
          await write(tess, theirs(9140));
          await write(olga, theirs(9141));
          await saveBatch(tess, logBatchSchema.parse({ add: [{ ...theirs(9142, { watchedWith: "Ingrid from work" }), tags: ["secret-tag"], importId: id(9149) }] }));

          const more = await moreReviewsBy(await usernameOf(tess), id(9140), mara);
          expect(more.map((one) => one.review.id)).toEqual([id(9142)]);
          for (const secret of ["Ingrid", "secret-tag", id(9149), tess]) expect(JSON.stringify(more)).not.toContain(secret);
          // A name nobody has gives nothing.
          expect(await moreReviewsBy("nobody_by_this_name", id(9140), mara)).toEqual([]);
        });
      });

      it("holds every review once over three pages, when all were made in one statement at one moment", async () => {
        const [tess, mara] = [await writer(), await writer()];
        await openProfile(tess);
        const [{ id: film }] = await getDatabase().$client`insert into films (tmdb_id, title) values (4243, 'Nostalghia') returning id`;
        const count = 2 * REVIEWS_PAGE_SIZE + 3;
        // One insert, so every row has the very same created_at, down to the millionth of a second.
        await getDatabase().$client`
          insert into logs (user_id, film_id, watched_on, rating, review)
          select ${tess}, ${film}, case when n % 4 = 0 then null else date '2026-12-10' + (n % 3) end, 4, 'Review ' || n
          from generate_series(1, ${count}) as n`;

        const ids: string[] = [];
        const sizes: number[] = [];
        let cursor: string | null = null;
        do {
          const page = await publicReviewsOf(4243, mara, "reviews", { order: "newest", after: cursor === null ? undefined : cursorSchema.parse(cursor) });
          sizes.push(page.reviews.length);
          ids.push(...page.reviews.map((one) => one.id));
          cursor = page.next;
        } while (cursor !== null);
        expect(sizes).toEqual([REVIEWS_PAGE_SIZE, REVIEWS_PAGE_SIZE, 3]);
        expect(new Set(ids).size).toBe(count);
      });

      it("puts the writers a reader follows first over three pages, and leaves another reader's order alone", async () => {
        const [tess, olga, mara, ines] = [await writer(), await writer(), await writer(), await writer()];
        const [{ id: film }] = await getDatabase().$client`insert into films (tmdb_id, title) values (4299, 'The Sacrifice') returning id`;
        const count = 2 * REVIEWS_PAGE_SIZE + 3;
        // One insert, so every row has the very same created_at. Every third review is Tess's.
        await getDatabase().$client`
          insert into logs (user_id, film_id, watched_on, rating, review)
          select case when n % 3 = 0 then ${tess}::uuid else ${olga}::uuid end, ${film},
            case when n % 4 = 0 then null else date '2026-12-10' + (n % 3) end, 4, 'Review ' || n
          from generate_series(1, ${count}) as n`;
        await getDatabase().$client`insert into follows (follower_id, followee_id) values (${mara}, ${tess})`;

        const read = async (reader: string, order?: "newest") => {
          const reviews: { id: string; author: string; followed: boolean }[] = [];
          let cursor: string | null = null;
          do {
            const after = cursor === null ? undefined : reviewsRequestSchema.parse({ filmId: "tmdb-4299", after: cursor }).after;
            const page = await publicReviewsOf(4299, reader, "reviews", { order, after });
            reviews.push(...page.reviews.map((one) => ({ id: one.id, author: one.author.username, followed: one.followed === true })));
            cursor = page.next;
          } while (cursor !== null);
          return reviews;
        };

        const [forMara, newest, forInes] = [await read(mara), await read(mara, "newest"), await read(ines)];
        const tessCount = Math.floor(count / 3);
        expect(new Set(forMara.map((one) => one.id)).size).toBe(count);
        // Tess's come first and are the only ones marked. Inside each group the order is the newest-first one.
        expect(forMara.map((one) => one.followed)).toEqual(Array.from({ length: count }, (_, at) => at < tessCount));
        expect(forMara).toEqual([...newest.filter((one) => one.followed), ...newest.filter((one) => !one.followed)]);
        expect(forMara).not.toEqual(newest);
        // Ines follows nobody: her order is newest first, and nothing in it says Mara follows Tess.
        expect(forInes).toEqual(newest.map((one) => ({ ...one, followed: false })));
      });
    });
  });

  describe("Want to watch", () => {
    /** Stands in for TMDB. It has every film, and nothing here reaches the real one. */
    const tmdb = testTmdb();
    const savedCount = async (userId: string) => (await listSavedFilms(userId)).length;

    beforeAll(async () => {
      await getDatabase().$client`
        insert into films (tmdb_id, title, year, runtime, release_date, poster_path, accent_hex)
        values (800001, 'Mirror', 1975, 107, '1975-03-07', '/mirror.jpg', '#a1b2c3'), (800002, 'Nostalghia', 1983, null, null, null, null)`;
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb.fetch);
    });
    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("saves a film and reads it back, in the shape the screens draw", async () => {
      const tess = await person();
      const added = await addSavedFilm(tess, { tmdbId: 800001, savedAt: "2026-11-02T19:30:00.000Z" });
      expect(added).toEqual({
        made: true,
        film: {
          filmId: "tmdb-800001",
          tmdbId: 800001,
          savedAt: "2026-11-02T19:30:00.000Z",
          title: "Mirror",
          inCatalogue: true,
          year: 1975,
          runtime: 107,
          // This driver reads a day in its own way, so the day is read here as well.
          releaseDate: "1975-03-07",
          poster: "https://image.tmdb.org/t/p/w500/mirror.jpg",
          accent: "#a1b2c3",
        },
      });
      await addSavedFilm(tess, { tmdbId: 800002 });
      const films = await listSavedFilms(tess);
      expect(films.map((film) => film.tmdbId)).toEqual([800002, 800001]);
      for (const film of films) expect(savedFilmSchema.parse(film)).toEqual(film);
      expect(Math.abs(Date.parse(films[0].savedAt) - Date.now())).toBeLessThan(60_000);

      expect(await removeSavedFilm(tess, 800001)).toBe(800001);
      expect(await removeSavedFilm(tess, 800001)).toBeNull();
      expect(await savedCount(tess)).toBe(1);
    });

    it("saves a film once when the same save arrives many times at the same moment", async () => {
      // No profile row yet, so the first of them also has to make it.
      const tess = await person();
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => addSavedFilm(tess, { tmdbId: 800001 })));
      expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
      expect(outcomes.filter((outcome) => typeof outcome === "object" && !outcome.made)).toHaveLength(7);
      expect(await savedCount(tess)).toBe(1);
    });

    it("saves a film we do not have yet once, when several people save it at the same moment", async () => {
      const people = await Promise.all(Array.from({ length: 5 }, person));
      const outcomes = await Promise.all(people.map((id) => addSavedFilm(id, { tmdbId: 800500 })));
      expect(outcomes.every((outcome) => typeof outcome === "object" && outcome.made)).toBe(true);
      const [{ rows }] = await getDatabase().$client`select count(*)::int as rows from films where tmdb_id = 800500`;
      expect(rows).toBe(1);
    });

    it("never goes over the limit when many films arrive together", async () => {
      const tess = await person();
      await openProfile(tess);
      await getDatabase().$client`
        insert into films (tmdb_id, title) select 810000 + n, 'Filler ' || n from generate_series(1, ${SAVED_FILMS_MAX + 4}) n`;
      await getDatabase().$client`
        insert into saved_films (user_id, film_id) select ${tess}, id from films where tmdb_id between 810001 and ${810000 + SAVED_FILMS_MAX - 2}`;

      const outcomes = await Promise.all(
        Array.from({ length: 6 }, (_, i) => addSavedFilm(tess, { tmdbId: 810000 + SAVED_FILMS_MAX - 1 + i })),
      );
      expect(outcomes.filter((outcome) => outcome === "full")).toHaveLength(4);
      expect(await savedCount(tess)).toBe(SAVED_FILMS_MAX);
    });

    it("never goes over the limit when many batches arrive together, and saves a film two of them name once", async () => {
      const tess = await person();
      await openProfile(tess);
      await getDatabase().$client`
        insert into films (tmdb_id, title) select 820000 + n, 'Batch filler ' || n from generate_series(1, ${SAVED_FILMS_MAX + 20}) n`;
      await getDatabase().$client`
        insert into saved_films (user_id, film_id) select ${tess}, id from films where tmdb_id between 820001 and ${820000 + SAVED_FILMS_MAX - 5}`;

      // Four batches of four films each. The first film is the same in all of them, and five places are left.
      const shared = 820000 + SAVED_FILMS_MAX;
      const answers = await Promise.all(
        Array.from({ length: 4 }, (_, batch) =>
          saveSavedBatch(tess, savedBatchSchema.parse({ add: [shared, ...[1, 2, 3].map((n) => shared + batch * 3 + n)].map((tmdbId) => ({ tmdbId })) })),
        ),
      );
      expect(await savedCount(tess)).toBe(SAVED_FILMS_MAX);
      // Every batch was answered for the shared film with its row, and it is one row.
      for (const answer of answers) expect(answer.saved.map((film) => film.tmdbId)).toContain(shared);
      // Sixteen films were named, thirteen of them different, and five fitted.
      expect(answers.flatMap((answer) => answer.notSaved).every((film) => film.reason === "full")).toBe(true);
      expect(answers.flatMap((answer) => answer.notSaved)).toHaveLength(13 - 5);
    });

    it("lets a save and a removal of one film arrive together and end as one or the other", async () => {
      const tess = await person();
      await addSavedFilm(tess, { tmdbId: 800001 });
      const [added, removed] = await Promise.all([addSavedFilm(tess, { tmdbId: 800001 }), removeSavedFilm(tess, 800001)]);
      expect(removed).toBe(800001);
      // Whichever went first, the answer says what the database then held.
      const made = typeof added === "object" && added.made;
      expect(await savedCount(tess)).toBe(made ? 1 : 0);
    });
  });

  describe("lists", () => {
    /** Stands in for TMDB. It has every film, and nothing here reaches the real one. */
    const tmdb = testTmdb();
    let made = 0;
    /** A list id nobody has used. Ids are shared by every person in the table. */
    const newId = () => `00000000-0000-4000-9000-${String(++made).padStart(12, "0")}`;
    const newList = (id = newId()) => newListSchema.parse({ id, name: "A list" });
    const filmsOf = (tmdbIds: number[]) => listFilmsSchema.parse({ films: tmdbIds.map((tmdbId) => ({ tmdbId, note: `Note ${tmdbId}` })) }).films;
    const listCount = async (userId: string) => {
      let [lists, after] = [0, undefined as string | undefined];
      do {
        const page = await listLists(userId, after);
        lists += page.lists.length;
        after = page.next ?? undefined;
      } while (after);
      return lists;
    };

    beforeAll(async () => {
      await getDatabase().$client`insert into films (tmdb_id, title) select 830000 + n, 'Listed ' || n from generate_series(1, 40) n`;
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb.fetch);
    });
    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("makes a list once when the same list arrives many times at the same moment", async () => {
      // No profile row yet, so the first of them also has to make it.
      const tess = await person();
      const list = newList();
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => addList(tess, list)));
      expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
      expect(outcomes.filter((outcome) => typeof outcome === "object" && !outcome.made)).toHaveLength(7);
      expect(await listCount(tess)).toBe(1);
    });

    it("gives one id to one of two people who send it at the same moment, and tells the other only that it is taken", async () => {
      const [tess, mara] = [await person(), await person()];
      const list = newList();
      const outcomes = await Promise.all([addList(tess, list), addList(mara, list)]);
      expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome === "taken")).toHaveLength(1);
      expect((await listCount(tess)) + (await listCount(mara))).toBe(1);
    });

    it("never goes over the limit when many lists arrive together", async () => {
      const tess = await person();
      for (let n = 0; n < LISTS_MAX - 2; n++) await addList(tess, newList());
      const outcomes = await Promise.all(Array.from({ length: 6 }, () => addList(tess, newList())));
      expect(outcomes.filter((outcome) => outcome === "full")).toHaveLength(4);
      expect(await listCount(tess)).toBe(LISTS_MAX);
    });

    it("leaves one of the two orders, never a mix, when two writes of one list's films arrive at the same moment", async () => {
      const tess = await person();
      const list = newList();
      await addList(tess, list);
      const first = Array.from({ length: 30 }, (_, i) => 830001 + i);
      // The other way round, without some of the films and with some new ones.
      const second = Array.from({ length: 30 }, (_, i) => 830040 - i);
      await setListFilms(tess, list.id, filmsOf(first.slice(0, 12)));

      for (let round = 0; round < 5; round++) {
        const answers = await Promise.all([setListFilms(tess, list.id, filmsOf(first)), setListFilms(tess, list.id, filmsOf(second))]);
        for (const answer of answers) expect(answer?.notSaved).toEqual([]);
        const [held] = (await listLists(tess)).lists;
        const order = held.entries.map((entry) => entry.film.tmdbId);
        expect([first, second]).toContainEqual(order);
        expect(held.entries.map((entry) => entry.note)).toEqual(order.map((tmdbId) => `Note ${tmdbId}`));
        const places = await getDatabase().$client`select position from list_films where list_id = ${list.id} order by position`;
        expect(places.map((place) => place.position)).toEqual(order.map((_, position) => position));
      }
    });

    it("writes nothing when the list is deleted at the moment its films are set", async () => {
      const tess = await person();
      const list = newList();
      await addList(tess, list);
      const [, removed] = await Promise.all([
        setListFilms(tess, list.id, filmsOf([830001, 830002])),
        getDatabase().$client`delete from lists where id = ${list.id} returning id`,
      ]);
      expect(removed).toHaveLength(1);
      const [{ rows }] = await getDatabase().$client`select count(*)::int as rows from list_films where list_id = ${list.id}`;
      expect(rows).toBe(0);
    });
  });

  describe("favourites", () => {
    /** Stands in for TMDB. It has every film, and nothing here reaches the real one. */
    const tmdb = testTmdb();
    const tmdbIdsOf = async (userId: string) => (await listFavourites(userId)).map((film) => film.tmdbId);

    beforeAll(async () => {
      await getDatabase().$client`insert into films (tmdb_id, title) select 840000 + n, 'Loved ' || n from generate_series(1, 30) n`;
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb.fetch);
    });
    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("keeps the same favourites once when the same write arrives many times at the same moment", async () => {
      // No profile row yet, so the first of them also has to make it.
      const tess = await person();
      const films = Array.from({ length: FAVOURITES_MAX }, (_, i) => 840001 + i);
      const answers = await Promise.all(Array.from({ length: 8 }, () => setFavourites(tess, films)));
      for (const answer of answers) expect(answer.favourites.map((film) => film.tmdbId)).toEqual(films);
      expect(await tmdbIdsOf(tess)).toEqual(films);
    });

    it("leaves one of the two rows, never a mix, when two writes arrive at the same moment", async () => {
      const tess = await person();
      const first = Array.from({ length: FAVOURITES_MAX }, (_, i) => 840001 + i);
      // The other way round, without some of the films and with some new ones.
      const second = Array.from({ length: FAVOURITES_MAX - 2 }, (_, i) => 840020 - i);
      await setFavourites(tess, first.slice(0, 5));

      for (let round = 0; round < 5; round++) {
        await Promise.all([setFavourites(tess, first), setFavourites(tess, second)]);
        const order = await tmdbIdsOf(tess);
        expect([first, second]).toContainEqual(order);
        const places = await getDatabase().$client`select position from favourites where user_id = ${tess} order by position`;
        expect(places.map((place) => place.position)).toEqual(order.map((_, position) => position));
      }
    });
  });

  describe("double bills", () => {
    /** Stands in for TMDB. It has every film, and nothing here reaches the real one. */
    const tmdb = testTmdb();
    /** Bills of film n with film n + 1, as a request carries them. */
    const billsOf = (ids: string[], firstFilm: number) =>
      billsToKeepSchema.parse({ bills: ids.map((id, at) => ({ id, first: firstFilm + 2 * at, second: firstFilm + 2 * at + 1, line: `Bill ${at}`, createdAt: "2026-03-01T10:00:00.000Z" })) }).bills;
    const idsOf = async (userId: string) => (await listBills(userId)).map((bill) => bill.id);
    const someIds = (count: number) => Array.from({ length: count }, () => crypto.randomUUID());

    beforeAll(async () => {
      await getDatabase().$client`insert into films (tmdb_id, title) select 850000 + n, 'Paired ' || n from generate_series(1, 60) n`;
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb.fetch);
    });
    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("keeps the same bills once when the same write arrives many times at the same moment", async () => {
      // No profile row yet, so the first of them also has to make it.
      const tess = await person();
      const bills = billsOf(someIds(DOUBLE_BILLS_MAX), 850001);
      const answers = await Promise.all(Array.from({ length: 8 }, () => setBills(tess, bills)));
      for (const answer of answers) expect(answer.bills.map((bill) => bill.id)).toEqual(bills.map((bill) => bill.id));
      expect(await idsOf(tess)).toEqual(bills.map((bill) => bill.id));
      // The moment a bill says it was programmed, as the screens read a moment.
      expect((await listBills(tess))[0].createdAt).toBe("2026-03-01T10:00:00.000Z");
    });

    it("leaves one of the two sets, never a mix, when two writes arrive at the same moment", async () => {
      const tess = await person();
      const ids = someIds(DOUBLE_BILLS_MAX);
      const first = billsOf(ids, 850001);
      // The other way round, without some of the bills, and over films the first set pairs differently.
      const second = billsOf([...ids].reverse().slice(0, DOUBLE_BILLS_MAX - 2), 850002);
      await setBills(tess, first.slice(0, 5));

      for (let round = 0; round < 5; round++) {
        await Promise.all([setBills(tess, first), setBills(tess, second)]);
        const order = await idsOf(tess);
        expect([first.map((bill) => bill.id), second.map((bill) => bill.id)]).toContainEqual(order);
        const places = await getDatabase().$client`select position from double_bills where user_id = ${tess} order by position`;
        expect(places.map((place) => place.position)).toEqual(order.map((_, position) => position));
      }
    });
  });

  describe("the record", () => {
    /** Stands in for TMDB. It has every film, and nothing here reaches the real one. */
    const tmdb = testTmdb();
    const MADE = "2026-03-01T10:00:00.000Z";
    const RATED = "2026-03-09T21:30:00.000Z";

    beforeAll(async () => {
      await getDatabase().$client`insert into films (tmdb_id, title) select 860000 + n, 'Called ' || n from generate_series(1, ${RECORD_MAX + 10}) n`;
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb.fetch);
    });
    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("keeps one entry when the same call arrives many times at the same moment, and gives it as the screens read it", async () => {
      // No profile row yet, so the first of them also has to make it.
      const tess = await person();
      const batch = recordBatchSchema.parse({ keep: [{ tmdbId: 860001, mine: 4.5, site: { value: 4.3, usual: 4.1, from: "everyone" }, madeAt: MADE }, { tmdbId: 860002, mine: 2 }] });
      const answers = await Promise.all(Array.from({ length: 8 }, () => saveRecordBatch(tess, batch)));
      for (const answer of answers) expect(answer.entries).toHaveLength(2);

      const settled = await saveRecordBatch(tess, recordBatchSchema.parse({ keep: [{ tmdbId: 860001, mine: 1, settled: { gave: 4, at: RATED } }] }));
      expect(settled.entries).toEqual([
        { film: { filmId: "tmdb-860001", tmdbId: 860001, title: "Called 1" }, site: { value: 4.3, usual: 4.1, from: "everyone" }, mine: 1, madeAt: MADE, settled: { gave: 4, at: RATED } },
      ]);
      // Settled, it never changes again.
      await saveRecordBatch(tess, recordBatchSchema.parse({ keep: [{ tmdbId: 860001, mine: 5, settled: { gave: 0.5, at: MADE } }] }));
      const record = await listRecord(tess);
      expect(record).toHaveLength(2);
      expect(record.find((entry) => entry.film.tmdbId === 860001)).toEqual(settled.entries[0]);
    });

    it(`never holds more than ${RECORD_MAX} entries, however many requests arrive at the same moment`, async () => {
      const tess = await person();
      await getDatabase().$client`insert into profiles (id) values (${tess}) on conflict do nothing`;
      await getDatabase().$client`insert into record_entries (user_id, film_id, mine) select ${tess}, id, 3 from films where tmdb_id between 860011 and ${860010 + RECORD_MAX - 3}`;

      // Eight requests, each with a film of its own, and room for three.
      const answers = await Promise.all(Array.from({ length: 8 }, (_, i) => saveRecordBatch(tess, recordBatchSchema.parse({ keep: [{ tmdbId: 860001 + i, mine: 4 }] }))));
      expect(answers.filter((answer) => answer.entries.length === 1)).toHaveLength(3);
      expect(answers.filter((answer) => answer.notSaved[0]?.reason === "full")).toHaveLength(5);
      expect(await listRecord(tess)).toHaveLength(RECORD_MAX);
    });
  });

  describe("follows", () => {
    let named = 0;
    /** A new person who has chosen a username. Gives their id and the username. */
    async function namedPerson(): Promise<{ id: string; username: string }> {
      const id = await person();
      const username = `follow_test_${++named}`;
      await getDatabase().$client`insert into profiles (id, username) values (${id}, ${username})`;
      return { id, username };
    }
    const followCount = async (userId: string) => (await listFollowing(userId)).length;

    it("follows a person, reads them back and stops following", async () => {
      const [tess, mara] = [await namedPerson(), await namedPerson()];
      const outcome = await follow(tess.id, mara.username);
      expect(outcome).toMatchObject({ made: true, followed: { username: mara.username } });
      const following = await listFollowing(tess.id);
      expect(following).toEqual([(outcome as { followed: unknown }).followed]);
      // This driver writes a moment in its own way, so the moment is read here as well.
      expect(following[0].since).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(Math.abs(Date.parse(following[0].since) - Date.now())).toBeLessThan(60_000);

      expect(await unfollow(tess.id, mara.username)).toBe(mara.username);
      expect(await unfollow(tess.id, mara.username)).toBeNull();
      expect(await followCount(tess.id)).toBe(0);
    });

    it("follows a person once when the same follow arrives many times at the same moment", async () => {
      const mara = await namedPerson();
      // No profile row yet, so the first of them also has to make it.
      const tess = await person();
      const outcomes = await Promise.all(Array.from({ length: 8 }, () => follow(tess, mara.username)));
      expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
      expect(outcomes.filter((outcome) => typeof outcome === "object" && !outcome.made)).toHaveLength(7);
      expect(await followCount(tess)).toBe(1);
    });

    it("lets two people follow each other at the same moment without either waiting for the other", { timeout: 20_000 }, async () => {
      for (let round = 0; round < 5; round++) {
        const [tess, mara] = [await namedPerson(), await namedPerson()];
        const outcomes = await Promise.all([follow(tess.id, mara.username), follow(mara.id, tess.username)]);
        expect(outcomes).toMatchObject([{ made: true }, { made: true }]);
      }
    });

    it("never goes over the limit when many follows arrive together", { timeout: 30_000 }, async () => {
      const tess = await namedPerson();
      const sql = getDatabase().$client;
      // The people to follow: enough to fill the list but for two, and six more who all arrive at once.
      await sql`
        with made as (insert into auth.users (id) select gen_random_uuid() from generate_series(1, ${FOLLOWS_MAX + 4}) returning id)
        insert into profiles (id, username) select id, 'limit_test_' || row_number() over () from made`;
      await sql`
        insert into follows (follower_id, followee_id)
        select ${tess.id}, id from profiles
        where username ~ '^limit_test_[0-9]+$' and substring(username from 12)::int <= ${FOLLOWS_MAX - 2}`;

      const outcomes = await Promise.all(Array.from({ length: 6 }, (_, i) => follow(tess.id, `limit_test_${FOLLOWS_MAX - 1 + i}`)));
      expect(outcomes.filter((outcome) => outcome === "full")).toHaveLength(4);
      expect(await followCount(tess.id)).toBe(FOLLOWS_MAX);
    });

    it("leaves no follow behind when the person followed deletes their account at the same moment", { timeout: 20_000 }, async () => {
      for (let round = 0; round < 5; round++) {
        const [tess, mara] = [await namedPerson(), await namedPerson()];
        const [outcome] = await Promise.all([
          follow(tess.id, mara.username),
          getDatabase().$client`delete from auth.users where id = ${mara.id}`,
        ]);
        // Either the account went first and there was nobody to follow, or the follow went first and went with the account.
        expect(outcome === "not-found" || (typeof outcome === "object" && outcome.made)).toBe(true);
        const [{ rows }] = await getDatabase().$client`select count(*)::int as rows from follows where follower_id = ${tess.id}`;
        expect(rows).toBe(0);
      }
    });
  });

  describe("rate limits", () => {
    const { max } = RATE_LIMITS["profile-write"];
    const count = (name: string) => getDatabase().$client<{ count: number }[]>`select count from rate_limits where name = ${name}`;

    beforeEach(async () => {
      countAgain();
      await getDatabase().$client`delete from rate_limits`;
    });

    it("never lets more through than the rule says, when many requests from one person arrive at once", async () => {
      const tess = await person();
      const told = await Promise.all(Array.from({ length: max * 3 }, () => overLimit("profile-write", tess)));
      expect(told.filter((wait) => wait === null)).toHaveLength(max);
      for (const wait of told.filter((wait) => wait !== null)) {
        expect(wait).toBeGreaterThan(0);
        expect(wait).toBeLessThanOrEqual(RATE_LIMITS["profile-write"].seconds);
      }

      // Every one of them was counted, and another person has a count of their own.
      const mara = await person();
      expect(await overLimit("profile-write", mara)).toBeNull();
      expect((await count("profile-write")).map((row) => row.count).sort((a, b) => a - b)).toEqual([1, max * 3]);
    });

    it("never lets more films through than the rule says, when requests that each cost many arrive at once", async () => {
      const tess = await person();
      const films = RATE_LIMITS["films-fetch"].max;
      // Each asks for a tenth of the limit, and there are three times too many of them.
      const told = await Promise.all(Array.from({ length: 30 }, () => overLimit("films-fetch", tess, { cost: films / 10 })));
      expect(told.filter((wait) => wait === null)).toHaveLength(10);
    });

    it("starts a count again once, when many requests arrive after its stretch ended", async () => {
      const tess = await person();
      await Promise.all(Array.from({ length: max * 2 }, () => overLimit("logs-write", tess)));
      await getDatabase().$client`update rate_limits set expires_at = now() - interval '1 second' where name = 'logs-write'`;

      const told = await Promise.all(Array.from({ length: 30 }, () => overLimit("logs-write", tess)));
      expect(told).toEqual(Array(30).fill(null));
      expect(await count("logs-write")).toEqual([{ count: 30 }]);
    });

    it("deletes ended counts while requests are being counted, and loses none of those", async () => {
      const tess = await person();
      await overLimit("search", await person());
      await getDatabase().$client`update rate_limits set expires_at = now() - interval '1 second' where name = 'search'`;

      const asked = Array.from({ length: 40 }, (_, n) => (n % 4 === 0 ? sweepEnded() : overLimit("me-read", tess)));
      expect((await Promise.all(asked)).filter((wait) => wait !== undefined)).toEqual(Array(30).fill(null));
      expect(await count("me-read")).toEqual([{ count: 30 }]);
      expect(await count("search")).toEqual([]);
    });
  });

  it("lets every request through while the database is away, and counts again when it is back", { timeout: 30_000 }, async () => {
    const serverLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const tess = await person();
    door.close();
    for (const socket of open) socket.destroy();

    expect(await overLimit("profile-write", tess)).toBeNull();
    // The one kind of request that is refused instead.
    expect(await overLimit("taste-read", null, { whenDown: "refuse" })).toBeGreaterThan(0);
    expect(serverLog).toHaveBeenCalledWith(expect.stringContaining("could not be counted"));
    // Nothing that was logged holds the address of the database, which has the password in it.
    expect(JSON.stringify(serverLog.mock.calls)).not.toContain("127.0.0.1");

    await openDoor();
    while (!(await openProfile(tess).then(() => true, () => false)));
    // On the site this happens by itself, RATE_LIMIT_PAUSE_SECONDS after the failure.
    countAgain();
    const told: (number | null)[] = [];
    for (let n = 0; n <= RATE_LIMITS["profile-write"].max; n++) told.push(await overLimit("profile-write", tess));
    expect(told.at(-1)).not.toBeNull();
    serverLog.mockRestore();
  });

  describe("reports", () => {
    const FILM = 4250;
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    let names = 0;
    /** A new person with a username. */
    async function named(): Promise<{ id: string; username: string }> {
      const who = await person();
      const username = `reporter_${++names}`;
      await saveProfile(who, { ...mara, username, displayName: "Reporter" });
      return { id: who, username };
    }
    const report = (target: object) => newReportSchema.parse({ target, reason: "Calls people names." });

    beforeAll(async () => {
      await getDatabase().$client`insert into films (tmdb_id, title, release_date) values (${FILM}, 'Nostalghia', '1983-05-17')`;
    });

    it("saves one report when one person sends the same one many times at the same moment, on a review and on a person", async () => {
      const [reporter, writer] = [await named(), await named()];
      for (const target of [{ type: "review", id: uuid(9500) }, { type: "person", username: writer.username }, { type: "person", username: "nobody_has_this" }]) {
        const answers = await Promise.all(Array.from({ length: 8 }, () => saveReport(reporter.id, report(target))));
        expect(answers.filter((answer) => typeof answer === "object" && answer.made)).toHaveLength(1);
        const ids = new Set(answers.map((answer) => (typeof answer === "object" ? answer.report.id : answer)));
        expect(ids.size).toBe(1);
      }
      const saved = await getDatabase().$client`select target_type, target_id from reports where reporter_id = ${reporter.id} order by created_at`;
      expect(saved.map((row) => ({ ...row }))).toEqual([
        { target_type: "review", target_id: uuid(9500) },
        { target_type: "person", target_id: writer.id },
        { target_type: "person", target_id: idForNobody("nobody_has_this") },
      ]);
    });

    it("never lets one person pass the most open reports, however many arrive at once", async () => {
      const reporter = await named();
      const answers = await Promise.all(
        Array.from({ length: REPORTS_OPEN_MAX + 5 }, (_, n) => saveReport(reporter.id, report({ type: "review", id: uuid(9600 + n) }))),
      );
      expect(answers.filter((answer) => answer === "full")).toHaveLength(5);
      const [{ open }] = await getDatabase().$client`select count(*)::int as open from reports where reporter_id = ${reporter.id} and status = 'open'`;
      expect(open).toBe(REPORTS_OPEN_MAX);
    });

    it("refuses a report on yourself, and makes the profile row of a person who has none", async () => {
      const writer = await named();
      const log = newLogSchema.parse({ id: uuid(9700), tmdbId: FILM, watchedOn: "2026-12-20", rating: 4, text: "My own words." });
      expect(await addLog(writer.id, log)).toMatchObject({ made: true });
      expect(await saveReport(writer.id, report({ type: "review", id: uuid(9700) }))).toBe("own");
      expect(await saveReport(writer.id, report({ type: "person", username: writer.username }))).toBe("own");

      const newcomer = await person();
      expect(await saveReport(newcomer, report({ type: "review", id: uuid(9700) }))).toMatchObject({ made: true, report: { targetType: "review", status: "open" } });
    });

    it("lets an admin read a report, remove the review and close the report, and the film's score does not move", async () => {
      const [reporter, writer, other] = [await named(), await named(), await named()];
      const words = "Everyone who likes this is a fool.";
      expect(await addLog(writer.id, newLogSchema.parse({ id: uuid(9800), tmdbId: FILM, watchedOn: "2026-12-20", rating: 0.5, text: words }))).toMatchObject({ made: true });
      expect(await addLog(other.id, newLogSchema.parse({ id: uuid(9801), tmdbId: FILM, watchedOn: "2026-12-20", rating: 4.5, text: "" }))).toMatchObject({ made: true });
      const made = await saveReport(reporter.id, report({ type: "review", id: uuid(9800) }));
      if (typeof made !== "object") throw new Error(`the report was not saved: ${made}`);

      const mine = (await openReports()).reports.find((one) => one.id === made.report.id);
      expect(mine).toEqual({
        id: made.report.id,
        reporter: { id: reporter.id, username: reporter.username },
        reason: "Calls people names.",
        createdAt: made.report.createdAt,
        target: { type: "review", id: uuid(9800), review: { writer: { id: writer.id, username: writer.username }, words: "shown", text: words, removed: false } },
      });

      const now = Date.now();
      const before = await readEveryone(FILM, now);
      expect(await reviewFor(uuid(9800), reporter.id)).not.toBeNull();

      const removed = await removeReview(uuid(9800));
      expect(removed).toMatchObject({ made: true, review: { id: uuid(9800) } });
      expect(new Date(removed!.review.removedAt).toISOString()).toBe(removed!.review.removedAt);
      expect(await removeReview(uuid(9800))).toEqual({ ...removed, made: false });
      // A log with no words can be removed too, so words written into it later stay down.
      expect(await removeReview(uuid(9801))).toMatchObject({ made: true });
      expect(await removeReview(uuid(9899))).toBeNull();

      expect(await reviewFor(uuid(9800), reporter.id)).toBeNull();
      expect(await reviewFor(uuid(9800), writer.id)).toMatchObject({ mine: true });
      expect(await readEveryone(FILM, now)).toEqual(before);
      expect(before?.ratings).toBeGreaterThanOrEqual(2);

      // Not as "review-removed" for a report on a person, and yes for this one, whose review is down.
      const onPerson = await saveReport(reporter.id, report({ type: "person", username: writer.username }));
      if (typeof onPerson !== "object") throw new Error(`the report was not saved: ${onPerson}`);
      expect(await closeReport(onPerson.report.id, "review-removed")).toBe("not-removed");
      expect(await closeReport(made.report.id, "review-removed")).toEqual({ report: { id: made.report.id, status: "closed" }, made: true });
      expect(await closeReport(made.report.id, "no-action")).toEqual({ report: { id: made.report.id, status: "closed" }, made: false });
      expect(await closeReport(uuid(9899), "no-action")).toBeNull();
      expect((await openReports()).reports.some((one) => one.id === made.report.id)).toBe(false);
      // Closed, so the same person may report it again.
      expect(await saveReport(reporter.id, report({ type: "review", id: uuid(9800) }))).toMatchObject({ made: true });
    });
  });

  it("works again right after the database comes back", { timeout: 30_000 }, async () => {
    const id = await person();
    const answered = () => openProfile(id).then(() => true, () => false);
    door.close();
    for (const socket of open) socket.destroy();
    // Long enough for the driver's own growing wait to pass several seconds.
    const outageEnds = Date.now() + 6000;
    while (Date.now() < outageEnds) expect(await answered()).toBe(false);

    await openDoor();
    const back = Date.now();
    while (!(await answered()));
    // One wait, and half a second for a slow machine to connect.
    expect(Date.now() - back).toBeLessThan(DATABASE_RECONNECT_SECONDS * 1000 + 500);
  });
});
