import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  DATABASE_RECONNECT_SECONDS,
  EVERYONE_FALLBACK_MEAN,
  EVERYONE_START_RATINGS,
  FILM_REFRESH_AFTER_DAYS,
  LOG_BATCH_MAX,
  LOG_STORED_TEXT_MAX_CHARS,
  LOGS_MAX,
  LOGS_TOTAL_CHARS_MAX,
  RATER_MIN_WEIGHT,
} from "@/lib/config";
import { openFilm } from "@/lib/films/database";
import { myLogSchema } from "@/lib/logs/mine";
import { addLog, listLogs, saveBatch } from "@/lib/logs/saved";
import { logBatchSchema, newLogSchema } from "@/lib/logs/wire";
import { openProfile, saveProfile } from "@/lib/profile/saved";
import { readEveryone, readSiteMean } from "@/lib/scores/saved";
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

  describe("many people opening one film at the same moment", () => {
    // Each answer names other people, so a film made from two answers would show.
    const tmdb = vi.fn(async () => {
      const answer = tmdb.mock.calls.length;
      const cast = Array.from({ length: 1 + (answer % 3) }, (_, order) => ({ name: `Actor ${order} of answer ${answer}`, order }));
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

    beforeAll(() => {
      vi.stubEnv("TMDB_READ_TOKEN", "test-token");
      vi.stubGlobal("fetch", tmdb);
    });
    afterAll(() => void vi.unstubAllGlobals());

    it("saves a new film once, with the cast of one answer", async () => {
      const opened = await openMany();
      expect(new Set(opened.map((film) => film?.rowId)).size).toBe(1);

      const [film, ...others] = await getDatabase().select().from(films);
      expect(others).toEqual([]);
      const cast = await getDatabase().select().from(peopleCredits);
      expect(cast).toHaveLength(1 + (Number(film.title.split(" ")[1]) % 3));
      for (const { name } of cast) expect(name).toMatch(new RegExp(`of answer ${film.title.split(" ")[1]}$`));
      expect(await getDatabase().select().from(filmGenres)).toHaveLength(1);
    });

    it("keeps the color that only one of them got from the poster", async () => {
      // Which one gets it differs per round, because the harm needs two saves to overlap in one order.
      for (let lucky = 1; lucky <= 20; lucky++) {
        await getDatabase().$client`delete from films`;
        let asked = 0;
        page.accent = () => (++asked === lucky ? "#abcdef" : null);
        await openMany();
        expect((await getDatabase().select().from(films))[0].accentHex).toBe("#abcdef");
      }
    });

    it("refreshes an old copy once", async () => {
      await getDatabase().$client`update films set updated_at = now() - make_interval(days => ${FILM_REFRESH_AFTER_DAYS + 1})`;
      tmdb.mockClear();
      await openMany();
      expect(page.later).toHaveLength(20);
      await Promise.all(page.later.splice(0).map((work) => work()));
      expect(tmdb).toHaveBeenCalledTimes(1);
    });
  });

  // After the films above on purpose: those tests empty the films table, which a film with logs does not allow.
  describe("logs", () => {
    /** A film nobody added, so no row stands for it. */
    const NO_SUCH_FILM = 999;
    let film = "";
    // Ids are shared by every person in the table, so each test names its logs from a number of its own.
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const windowLog = (n: number) => newLogSchema.parse({ id: id(n), tmdbId: 1398, watchedOn: "2026-12-20", rating: 4, text: "Quiet and exact." });
    const fileLogs = (from: number, count: number, more: Record<string, unknown> = {}) =>
      Array.from({ length: count }, (_, i) => ({ id: id(from + i), tmdbId: 1398, text: "", ...more }));
    const logCount = async (userId: string) => (await listLogs(userId)).total;

    beforeAll(async () => {
      [{ id: film }] = await getDatabase().$client`insert into films (tmdb_id, title) values (1398, 'Stalker') returning id`;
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
