import { eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LOGS_API_PAGE_MAX_CHARS, LOGS_API_PAGE_SIZE, LOGS_MAX, LOGS_TOTAL_CHARS_MAX, LOG_STORED_TEXT_MAX_CHARS } from "@/lib/config";
import { logs } from "@/lib/db/schema";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import { madeUpTmdbFilm, testTmdb, tmdbSays } from "@/lib/tmdb/test-tmdb";
import { myLogSchema } from "./mine";
import {
  addLog,
  changeLog,
  countedRating,
  countedRatings,
  isReviewPublic,
  listLogs,
  logsOnPage,
  removeLog,
  REVIEW_IS_PUBLIC,
  saveBatch,
  withChange,
} from "./saved";
import { batchAddSchema, logBatchSchema, logChangeSchema, newLogSchema } from "./wire";

// These run against a real Postgres with our real migrations in it. Two people, Tess and Mara, own the logs,
// and most tests end by proving that what one of them did left the other's rows exactly as they were.

const test = vi.hoisted(() => ({}) as { database: TestDatabase });
vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  getDatabase: () => test.database,
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
/** A film nobody added and TMDB does not have, so no row stands for it and none can. */
const NO_SUCH_FILM = 999;
/** A film nobody added yet, which TMDB has. */
const NEW_FILM = 27205;
/** A film nobody added yet, on a day when TMDB fails for it. */
const FILM_TMDB_FAILS_FOR = 503;

/** Stands in for TMDB. Nothing here reaches the real one. */
let tmdb: ReturnType<typeof testTmdb>;

/** A uuid for each number, so a test can name many logs. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let database: TestDatabase;
let stalker: string;
let solaris: string;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;

/** One row of the logs table, every column, as text. Two of these are equal only when nothing at all changed. */
async function rowOf(logId: string): Promise<string> {
  const [found] = await sql<{ row: string }>("select to_jsonb(logs)::text as row from logs where id = $1", [logId]);
  return found?.row ?? "no row";
}

/** Fills a person's reviews until only `left` characters of room remain, with logs of the longest review there is. */
async function fillReviews(person: string, left: number): Promise<void> {
  const whole = LOGS_TOTAL_CHARS_MAX / LOG_STORED_TEXT_MAX_CHARS;
  await sql("insert into profiles (id) values ($1) on conflict do nothing", [person]);
  await sql("insert into logs (user_id, film_id, review) select $1, $2, repeat('a', $3) from generate_series(1, $4)", [
    person,
    solaris,
    LOG_STORED_TEXT_MAX_CHARS,
    whole - 1,
  ]);
  await sql("insert into logs (user_id, film_id, review) values ($1, $2, repeat('a', $3))", [person, solaris, LOG_STORED_TEXT_MAX_CHARS - left]);
}

const totalChars = async (person: string) =>
  (await sql<{ chars: number }>("select coalesce(sum(char_length(review)), 0)::int as chars from logs where user_id = $1", [person]))[0].chars;

/** A log as the log window sends it, checked the way the route checks it. */
const windowLog = (n: number, more: Record<string, unknown> = {}) =>
  newLogSchema.parse({ id: id(n), tmdbId: 1398, watchedOn: "2026-12-20", rating: 4, text: "Quiet and exact.", ...more });
const fileLog = (n: number, more: Record<string, unknown> = {}) => batchAddSchema.parse({ id: id(n), tmdbId: 1398, text: "", ...more });
const batch = (parts: Record<string, unknown>) => logBatchSchema.parse(parts);
const change = (fields: Record<string, unknown>) => logChangeSchema.parse(fields);

beforeAll(async () => {
  database = test.database = await testDatabase();
  await addAccount(database, TESS);
  await addAccount(database, MARA);
  stalker = await addFilm(database, 1398, {
    title: "Stalker",
    year: 1979,
    directors: ["Ana Reyes", "Jun Sato"],
    posterPath: "/stalker.jpg",
    accent: "#a1b2c3",
  });
  solaris = await addFilm(database, 593);
});

beforeEach(async () => {
  // Deleting a profile takes its logs and imports with it.
  await sql("delete from profiles");
  await sql("delete from films where tmdb_id not in (1398, 593)");

  tmdb = testTmdb();
  tmdb.answer = (tmdbId) => {
    if (tmdbId === NO_SUCH_FILM) return tmdbSays(404);
    if (tmdbId === FILM_TMDB_FAILS_FOR) return tmdbSays(503);
    return Response.json(madeUpTmdbFilm(tmdbId));
  };
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", tmdb.fetch);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("addLog", () => {
  it("saves a log and gives it back as the screens draw it, with its film", async () => {
    const saved = await addLog(TESS, windowLog(1, { howWatched: "cinema", where: "Prism Cinema", watchedWith: "Maya", spoilers: true }));
    expect(saved).toEqual({
      made: true,
      log: {
        id: id(1),
        film: {
          filmId: "tmdb-1398",
          tmdbId: 1398,
          title: "Stalker",
          year: 1979,
          director: "Ana Reyes and Jun Sato",
          poster: "https://image.tmdb.org/t/p/w500/stalker.jpg",
          accent: "#a1b2c3",
        },
        watchedOn: "2026-12-20",
        rating: 4,
        text: "Quiet and exact.",
        howWatched: "cinema",
        where: "Prism Cinema",
        watchedWith: "Maya",
        spoilers: true,
        loggedAt: expect.any(String),
      },
    });
    // Exactly the shape the browser keeps, so no screen needs a second type.
    const { log } = saved as { log: unknown };
    expect(myLogSchema.parse(log)).toEqual(log);
    expect(await sql("select user_id, film_id, import_id from logs")).toEqual([{ user_id: TESS, film_id: stalker, import_id: null }]);
  });

  it("leaves out of a film what its row does not have", async () => {
    expect(await addLog(TESS, windowLog(1, { tmdbId: 593 }))).toMatchObject({
      log: { film: { filmId: "tmdb-593", tmdbId: 593, title: "Made-up film 593" } },
    });
  });

  it("makes the person's profile row when they have none yet", async () => {
    expect(await sql("select id from profiles")).toEqual([]);
    await addLog(TESS, windowLog(1));
    expect(await sql("select id, username from profiles")).toEqual([{ id: TESS, username: null }]);
  });

  it("saves a log sent twice once, and answers the second time with the row that was there", async () => {
    const first = await addLog(TESS, windowLog(1));
    const before = await rowOf(id(1));
    // The same id with other words: a retry never overwrites.
    const second = await addLog(TESS, windowLog(1, { text: "Something else.", rating: 1 }));
    expect(second).toEqual({ ...(first as object), made: false });
    expect(await rowOf(id(1))).toBe(before);
    expect(await sql("select count(*)::int as logs from logs")).toEqual([{ logs: 1 }]);
  });

  it("saves one log when the same one arrives twice at the same moment", async () => {
    const outcomes = await Promise.all([addLog(TESS, windowLog(1)), addLog(TESS, windowLog(1))]);
    expect(outcomes.map((outcome) => typeof outcome === "object" && outcome.made).sort()).toEqual([false, true]);
    expect(await sql("select count(*)::int as logs from logs")).toEqual([{ logs: 1 }]);
  });

  it("refuses an id that is someone else's log, and leaves that log exactly as it was", async () => {
    await addLog(MARA, windowLog(1, { text: "Mara’s own words.", watchedWith: "Her sister" }));
    const before = await rowOf(id(1));
    expect(await addLog(TESS, windowLog(1, { text: "Tess was here." }))).toBe("taken");
    expect(await rowOf(id(1))).toBe(before);
    expect(await sql("select user_id from logs")).toEqual([{ user_id: MARA }]);
  });

  it("refuses a film we do not have, and saves nothing, not even the person's row", async () => {
    expect(await addLog(TESS, windowLog(1, { tmdbId: NO_SUCH_FILM }))).toBe("film-not-found");
    expect(await sql("select id from logs")).toEqual([]);
    expect(await sql("select id from profiles")).toEqual([]);
  });

  it("looks at the film before the id, so an id is only ever asked about by really adding a log", async () => {
    await addLog(MARA, windowLog(1));
    await addLog(TESS, windowLog(2));
    // Someone else's id, her own id and a free id all get the one answer when the film is not one we have.
    for (const n of [1, 2, 3]) expect(await addLog(TESS, windowLog(n, { tmdbId: NO_SUCH_FILM }))).toBe("film-not-found");
    const inBatch = await saveBatch(TESS, batch({ add: [1, 2, 3].map((n) => fileLog(n, { tmdbId: NO_SUCH_FILM })) }));
    expect(inBatch).toEqual({ saved: [], removed: [], notSaved: [1, 2, 3].map((n) => ({ id: id(n), reason: "film-not-found" })) });
  });

  it("refuses the review that takes a person past the most one account may hold, also when two arrive together", async () => {
    await addLog(MARA, windowLog(1, { text: "Mara has all her room." }));
    await fillReviews(TESS, 10);

    const outcomes = await Promise.all([addLog(TESS, windowLog(2, { text: "Six ch" })), addLog(TESS, windowLog(3, { text: "Six, 2" }))]);
    expect(outcomes.filter((outcome) => outcome === "too-much-text")).toHaveLength(1);
    expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
    expect(await totalChars(TESS)).toBe(LOGS_TOTAL_CHARS_MAX - 4);

    // A log with fewer words, or none, still fits. One person's full account takes no room from another's.
    expect(await addLog(TESS, windowLog(4, { text: "Four" }))).toMatchObject({ made: true });
    expect(await addLog(TESS, windowLog(5, { text: "" }))).toMatchObject({ made: true });
    expect(await addLog(TESS, windowLog(6, { text: "x" }))).toBe("too-much-text");
    expect(await addLog(MARA, windowLog(7, { text: "x".repeat(5000) }))).toMatchObject({ made: true });
  });

  it("refuses the log over the limit, also when two arrive together, and never counts another person's logs", async () => {
    await addLog(MARA, windowLog(1));
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, $3)", [TESS, solaris, LOGS_MAX - 1]);

    const outcomes = await Promise.all([addLog(TESS, windowLog(2)), addLog(TESS, windowLog(3))]);
    expect(outcomes.filter((outcome) => outcome === "full")).toHaveLength(1);
    expect(outcomes.filter((outcome) => typeof outcome === "object" && outcome.made)).toHaveLength(1);
    expect(await addLog(TESS, windowLog(4))).toBe("full");
    expect(await sql("select count(*)::int as logs from logs where user_id = $1", [TESS])).toEqual([{ logs: LOGS_MAX }]);

    // A full log still answers a retry of a log it already holds, and Mara has all the room she had.
    const kept = typeof outcomes[0] === "object" ? id(2) : id(3);
    expect(await addLog(TESS, windowLog(kept === id(2) ? 2 : 3))).toMatchObject({ made: false });
    expect(await addLog(MARA, windowLog(5))).toMatchObject({ made: true });
  });
});

describe("a log of a film we do not have yet", () => {
  const filmsSaved = async () => (await sql<{ tmdb_id: number }>("select tmdb_id from films order by tmdb_id")).map((film) => film.tmdb_id);

  it("saves the film from TMDB, and then the log, with what its line on screen shows", async () => {
    const saved = await addLog(TESS, windowLog(1, { tmdbId: NEW_FILM }));
    expect(saved).toMatchObject({
      made: true,
      log: {
        id: id(1),
        film: {
          filmId: `tmdb-${NEW_FILM}`,
          tmdbId: NEW_FILM,
          title: `Made-up film ${NEW_FILM}`,
          year: 1979,
          director: "Ana Reyes",
          poster: `https://image.tmdb.org/t/p/w500/poster-${NEW_FILM}.jpg`,
        },
      },
    });
    expect(myLogSchema.parse((saved as { log: unknown }).log)).toEqual((saved as { log: unknown }).log);
    expect(await filmsSaved()).toEqual([593, 1398, NEW_FILM]);
    expect(await sql("select count(*)::int as logs from logs l join films f on f.id = l.film_id where f.tmdb_id = $1", [NEW_FILM])).toEqual([{ logs: 1 }]);
  });

  it("asks TMDB nothing for a film we have, and once for a film logged twice", async () => {
    await addLog(TESS, windowLog(1));
    expect(tmdb.asked).toEqual([]);
    await addLog(TESS, windowLog(2, { tmdbId: NEW_FILM }));
    await addLog(MARA, windowLog(3, { tmdbId: NEW_FILM }));
    expect(tmdb.asked).toEqual([NEW_FILM]);
    expect(await filmsSaved()).toEqual([593, 1398, NEW_FILM]);
  });

  it("says the film did not load when TMDB is down, and saves nothing, not even the person's row", async () => {
    expect(await addLog(TESS, windowLog(1, { tmdbId: FILM_TMDB_FAILS_FOR }))).toBe("film-unavailable");
    expect(await sql("select id from logs")).toEqual([]);
    expect(await sql("select id from profiles")).toEqual([]);
    expect(await filmsSaved()).toEqual([593, 1398]);
  });

  it("looks at the film before the id when the film did not load, too", async () => {
    await addLog(MARA, windowLog(1));
    await addLog(TESS, windowLog(2));
    const before = await rowOf(id(1));
    // Someone else's id, her own id and a free id all get the one answer.
    for (const n of [1, 2, 3]) expect(await addLog(TESS, windowLog(n, { tmdbId: FILM_TMDB_FAILS_FOR }))).toBe("film-unavailable");
    const inBatch = await saveBatch(TESS, batch({ add: [1, 2, 3].map((n) => fileLog(n, { tmdbId: FILM_TMDB_FAILS_FOR })) }));
    expect(inBatch).toEqual({ saved: [], removed: [], notSaved: [1, 2, 3].map((n) => ({ id: id(n), reason: "film-unavailable" })) });
    expect(await rowOf(id(1))).toBe(before);
  });

  it("saves the rest of a batch when TMDB fails for one film and does not have another", async () => {
    const answer = await saveBatch(
      TESS,
      batch({
        add: [
          fileLog(1, { tmdbId: NEW_FILM }),
          fileLog(2, { tmdbId: FILM_TMDB_FAILS_FOR }),
          fileLog(3),
          fileLog(4, { tmdbId: NO_SUCH_FILM }),
          fileLog(5, { tmdbId: NEW_FILM + 1 }),
          fileLog(6, { tmdbId: NEW_FILM }),
        ],
      }),
    );
    expect(answer.notSaved).toEqual([
      { id: id(2), reason: "film-unavailable" },
      { id: id(4), reason: "film-not-found" },
    ]);
    expect(answer.saved.map((log) => [log.id, log.film.tmdbId])).toEqual([
      [id(1), NEW_FILM],
      [id(3), 1398],
      [id(5), NEW_FILM + 1],
      [id(6), NEW_FILM],
    ]);
    expect(await filmsSaved()).toEqual([593, 1398, NEW_FILM, NEW_FILM + 1]);
    // Each film once, however many logs name it. The film TMDB failed for was tried more than once.
    expect(tmdb.asked.filter((asked) => asked !== FILM_TMDB_FAILS_FOR).sort((a, b) => a - b)).toEqual([NO_SUCH_FILM, NEW_FILM, NEW_FILM + 1]);
  });

  it("makes no import row, and no profile row, for a batch whose films all failed to load", async () => {
    const answer = await saveBatch(TESS, batch({ add: [fileLog(1, { tmdbId: FILM_TMDB_FAILS_FOR, importId: id(900) })] }));
    expect(answer.notSaved).toEqual([{ id: id(1), reason: "film-unavailable" }]);
    expect(await sql("select id from imports")).toEqual([]);
    expect(await sql("select id from profiles")).toEqual([]);
  });

  it("saves the log once the film loads on a second try", async () => {
    tmdb.answer = () => tmdbSays(503);
    expect(await addLog(TESS, windowLog(1, { tmdbId: NEW_FILM }))).toBe("film-unavailable");
    tmdb.answer = (tmdbId) => Response.json(madeUpTmdbFilm(tmdbId));
    expect(await addLog(TESS, windowLog(1, { tmdbId: NEW_FILM }))).toMatchObject({ made: true });
  });

  it("saves a film that another log of the same batch could not have, when the batch is sent again", async () => {
    const add = [fileLog(1, { tmdbId: NEW_FILM }), fileLog(2, { tmdbId: FILM_TMDB_FAILS_FOR })];
    await saveBatch(TESS, batch({ add }));
    tmdb.answer = (tmdbId) => Response.json(madeUpTmdbFilm(tmdbId));
    const again = await saveBatch(TESS, batch({ add }));
    expect(again.notSaved).toEqual([]);
    expect(again.saved.map((log) => log.id)).toEqual([id(1), id(2)]);
    expect(await sql("select count(*)::int as logs from logs")).toEqual([{ logs: 2 }]);
  });
});

describe("listLogs", () => {
  it("gives only the person's own logs, in order of id", async () => {
    await addLog(TESS, windowLog(2));
    await addLog(MARA, windowLog(3, { text: "Mara’s own words.", watchedWith: "Her sister" }));
    await addLog(TESS, windowLog(1, { onlyMe: true }));

    const mine = await listLogs(TESS);
    expect(mine.logs.map((log) => log.id)).toEqual([id(1), id(2)]);
    expect(mine).toMatchObject({ next: null, total: 2 });
    expect(JSON.stringify(mine)).not.toContain("Mara");
    expect(JSON.stringify(mine)).not.toContain("Her sister");
    expect((await listLogs(MARA)).logs.map((log) => log.id)).toEqual([id(3)]);
  });

  it("gives an empty page to a person with no logs, and after the last log", async () => {
    expect(await listLogs(TESS)).toEqual({ logs: [], next: null, total: 0 });
    await addLog(TESS, windowLog(1));
    expect(await listLogs(TESS, id(1))).toEqual({ logs: [], next: null, total: 1 });
  });

  it("reads every log once over three pages", async () => {
    const total = LOGS_API_PAGE_SIZE * 2 + 7;
    await sql("insert into profiles (id) values ($1), ($2)", [TESS, MARA]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, $3)", [TESS, stalker, total]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, 30)", [MARA, stalker]);

    const pages = [await listLogs(TESS)];
    while (pages.at(-1)!.next !== null) pages.push(await listLogs(TESS, pages.at(-1)!.next!));

    expect(pages.map((page) => page.logs.length)).toEqual([LOGS_API_PAGE_SIZE, LOGS_API_PAGE_SIZE, 7]);
    expect(pages.every((page) => page.total === total)).toBe(true);
    const read = pages.flatMap((page) => page.logs.map((log) => log.id));
    const [{ ids }] = await sql<{ ids: string[] }>("select array_agg(id::text order by id) as ids from logs where user_id = $1", [TESS]);
    expect(read).toEqual(ids);
  });

  it("ends a page at the character limit, and still reads every log once", async () => {
    const perPage = LOGS_API_PAGE_MAX_CHARS / LOG_STORED_TEXT_MAX_CHARS;
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into logs (user_id, film_id, review) select $1, $2, repeat('a', $3) from generate_series(1, $4)", [
      TESS,
      stalker,
      LOG_STORED_TEXT_MAX_CHARS,
      perPage + 2,
    ]);

    const first = await listLogs(TESS);
    expect(first.logs).toHaveLength(perPage);
    const second = await listLogs(TESS, first.next!);
    expect(second.logs).toHaveLength(2);
    expect(second.next).toBeNull();
    expect(new Set([...first.logs, ...second.logs].map((log) => log.id)).size).toBe(perPage + 2);
  });

  it("measures a page: a set number of logs, a set number of characters, and never fewer than one log", () => {
    expect(logsOnPage([])).toBe(0);
    expect(logsOnPage(Array.from({ length: LOGS_API_PAGE_SIZE + 1 }, () => 0))).toBe(LOGS_API_PAGE_SIZE);
    expect(logsOnPage([LOGS_API_PAGE_MAX_CHARS, 0, 1])).toBe(2);
    expect(logsOnPage([LOGS_API_PAGE_MAX_CHARS + 1, 0])).toBe(1);
  });
});

describe("changeLog", () => {
  it("changes only what was sent, and gives the log back as saved", async () => {
    await addLog(TESS, windowLog(1, { where: "Prism Cinema", watchedWith: "Maya" }));
    const changed = await changeLog(TESS, id(1), change({ rating: 2.5, text: " Less on a second look. ", onlyMe: true, unpublished: true }));
    expect(changed).toMatchObject({
      id: id(1),
      rating: 2.5,
      text: "Less on a second look.",
      onlyMe: true,
      unpublished: true,
      watchedOn: "2026-12-20",
      where: "Prism Cinema",
      watchedWith: "Maya",
    });
    expect((await listLogs(TESS)).logs).toEqual([changed]);
  });

  it("takes a field away with null", async () => {
    await addLog(TESS, windowLog(1, { howWatched: "cinema", cut: "directors", versionNote: "4K", where: "Prism Cinema", watchedWith: "Maya" }));
    const cleared = await changeLog(
      TESS,
      id(1),
      change({ howWatched: null, cut: null, versionNote: null, where: "", watchedWith: null, onlyMe: false }),
    );
    expect(cleared).toEqual({
      id: id(1),
      film: expect.any(Object),
      watchedOn: "2026-12-20",
      rating: 4,
      text: "Quiet and exact.",
      loggedAt: expect.any(String),
      edited: true,
    });
  });

  it("marks a log as edited only once it has been changed, so undoing an import can leave it alone", async () => {
    await saveBatch(TESS, batch({ add: [fileLog(1, { importId: id(900) }), fileLog(2, { importId: id(900) })] }));
    expect((await listLogs(TESS)).logs.map((log) => log.edited)).toEqual([undefined, undefined]);

    expect(await changeLog(TESS, id(2), change({ rating: 1.5 }))).toMatchObject({ id: id(2), importId: id(900), edited: true });
    expect((await listLogs(TESS)).logs.map((log) => [log.id, log.edited])).toEqual([
      [id(1), undefined],
      [id(2), true],
    ]);
  });

  it("keeps the watch date of a log made in the log window, and lets a file's log lose its date", async () => {
    await addLog(TESS, windowLog(1));
    const before = await rowOf(id(1));
    expect(await changeLog(TESS, id(1), change({ watchedOn: null, text: "New words." }))).toBe("needs-date");
    expect(await rowOf(id(1))).toBe(before);
    expect(await changeLog(TESS, id(1), change({ watchedOn: "2026-12-19" }))).toMatchObject({ watchedOn: "2026-12-19" });

    // A file's log may have no date, so one that has a date may lose it, and one without is changed as usual.
    await saveBatch(TESS, batch({ add: [fileLog(2, { importId: id(900), watchedOn: "2019-04-02" }), fileLog(3, { importId: id(900) })] }));
    expect(await changeLog(TESS, id(2), change({ watchedOn: null }))).not.toHaveProperty("watchedOn");
    expect(await changeLog(TESS, id(3), change({ onlyMe: true }))).toMatchObject({ onlyMe: true });
  });

  it("refuses a review that grows past the most one account may hold, and still lets it shrink or stay", async () => {
    await fillReviews(TESS, 10);
    await addLog(TESS, windowLog(1, { text: "Ten chars." }));
    const before = await rowOf(id(1));
    expect(await changeLog(TESS, id(1), change({ text: "Eleven char" }))).toBe("too-much-text");
    expect(await rowOf(id(1))).toBe(before);
    expect(await changeLog(TESS, id(1), change({ onlyMe: true }))).toMatchObject({ onlyMe: true, text: "Ten chars." });
    expect(await changeLog(TESS, id(1), change({ text: "Also ten.." }))).toMatchObject({ text: "Also ten.." });
    expect(await changeLog(TESS, id(1), change({ text: "Short." }))).toMatchObject({ text: "Short." });
    // What the shorter review gave back is room again, and not a character more.
    expect(await changeLog(TESS, id(1), change({ text: "Ten again." }))).toMatchObject({ text: "Ten again." });
    expect(await totalChars(TESS)).toBe(LOGS_TOTAL_CHARS_MAX);
  });

  it("drops the spoiler mark when the words go, and keeps it while there are words", async () => {
    await addLog(TESS, windowLog(1, { spoilers: true }));
    expect(await changeLog(TESS, id(1), change({ rating: 3 }))).toMatchObject({ spoilers: true });
    const wordless = await changeLog(TESS, id(1), change({ text: "" }));
    expect(wordless).not.toHaveProperty("spoilers");
    expect(await changeLog(TESS, id(1), change({ spoilers: true }))).not.toHaveProperty("spoilers");
  });

  it("refuses to take the rating off a film they finished, and changes nothing", async () => {
    await addLog(TESS, windowLog(1));
    const before = await rowOf(id(1));
    expect(await changeLog(TESS, id(1), change({ rating: null, text: "New words." }))).toBe("needs-rating");
    expect(await rowOf(id(1))).toBe(before);

    // With "did not finish" in the same change the rating may go. Then finishing it needs one again.
    expect(await changeLog(TESS, id(1), change({ rating: null, didNotFinish: true }))).not.toHaveProperty("rating");
    expect(await changeLog(TESS, id(1), change({ didNotFinish: false }))).toBe("needs-rating");
    expect(await changeLog(TESS, id(1), change({ didNotFinish: false, rating: 3 }))).toMatchObject({ rating: 3 });
  });

  it("still changes a log a file brought with no rating", async () => {
    await saveBatch(TESS, batch({ add: [fileLog(1, { text: "From a file." })] }));
    expect(await changeLog(TESS, id(1), change({ unpublished: true }))).toMatchObject({ unpublished: true, text: "From a file." });
  });

  it("says when the log was last changed", async () => {
    await addLog(TESS, windowLog(1));
    await sql("update logs set updated_at = '2020-01-01'");
    await changeLog(TESS, id(1), change({ onlyMe: true }));
    expect(await sql("select updated_at > '2026-01-01' as fresh, created_at < updated_at as later from logs")).toEqual([{ fresh: true, later: true }]);
  });

  it("does not find someone else's log, or one that does not exist, and leaves the other person's row exactly as it was", async () => {
    await addLog(MARA, windowLog(1, { text: "Mara’s own words." }));
    const before = await rowOf(id(1));
    expect(await changeLog(TESS, id(1), change({ text: "Tess was here.", onlyMe: true, rating: 1 }))).toBeNull();
    expect(await changeLog(TESS, id(2), change({ onlyMe: true }))).toBeNull();
    expect(await rowOf(id(1))).toBe(before);
  });

  it("lays a change over the stored log without touching what it leaves out", () => {
    const stored = {
      watchedOn: "2026-12-20",
      rewatch: true,
      rating: "4.5",
      review: "Words.",
      reviewPrivate: true,
      spoilers: true,
      howWatched: "cinema",
      cut: null,
      versionNote: "4K",
      place: "Prism Cinema",
      watchedWith: "Maya",
      detailsLine: "4K, at Prism Cinema, with Maya",
      didNotFinish: false,
      onlyMe: true,
      tags: ["35mm"],
    };
    expect(withChange(stored, {})).toEqual(stored);
    expect(withChange(stored, { rating: 2, where: null, unpublished: false, tags: [] })).toEqual({
      ...stored,
      rating: "2",
      place: null,
      reviewPrivate: false,
      tags: [],
    });
    expect(withChange(stored, { text: "" })).toEqual({ ...stored, review: "", spoilers: false });
  });
});

describe("the details line", () => {
  const line = "on 35mm at the Prism with Maya, director’s cut, again";
  const details = () => sql("select details_line, how_watched, cut, version_note, place, watched_with, rewatch from logs order by id");

  it("is saved as written with a new log, beside the columns it sorts into, and read back", async () => {
    const saved = await addLog(TESS, windowLog(1, { detailsLine: line }));
    expect(saved).toMatchObject({
      log: { detailsLine: line, howWatched: "35mm", cut: "directors", where: "the Prism", watchedWith: "Maya", rewatch: true },
    });
    expect(await details()).toEqual([
      { details_line: line, how_watched: "35mm", cut: "directors", version_note: null, place: "the Prism", watched_with: "Maya", rewatch: true },
    ]);
    const { log } = saved as { log: unknown };
    expect(myLogSchema.parse(log)).toEqual(log);
    expect((await listLogs(TESS)).logs).toEqual([log]);
  });

  it("is empty, not '', for a log with no line, and for every log of a batch", async () => {
    await addLog(TESS, windowLog(1, { howWatched: "cinema", detailsLine: "  " }));
    // A batch drops a line that is sent with a log to add: a file has none.
    await saveBatch(TESS, batch({ add: [{ ...fileLog(2), detailsLine: "at home" }] }));
    expect(await details()).toEqual([
      { details_line: null, how_watched: "cinema", cut: null, version_note: null, place: null, watched_with: null, rewatch: false },
      { details_line: null, how_watched: null, cut: null, version_note: null, place: null, watched_with: null, rewatch: false },
    ]);
    expect((await listLogs(TESS)).logs[0]).not.toHaveProperty("detailsLine");
  });

  it("is replaced by a change, and everything it sorts into with it", async () => {
    await addLog(TESS, windowLog(1, { detailsLine: line }));
    const changed = await changeLog(TESS, id(1), change({ detailsLine: "Netflix at home", detailsFix: { howWatched: "disc" } }));
    expect(changed).toMatchObject({ detailsLine: "Netflix at home", howWatched: "disc", versionNote: "Netflix" });
    expect(await details()).toEqual([
      { details_line: "Netflix at home", how_watched: "disc", cut: null, version_note: "Netflix", place: null, watched_with: null, rewatch: false },
    ]);
  });

  it("stays as written when a change touches something else, and goes with null", async () => {
    await addLog(TESS, windowLog(1, { detailsLine: line }));
    expect(await changeLog(TESS, id(1), change({ rating: 2 }))).toMatchObject({ detailsLine: line, rating: 2, watchedWith: "Maya" });
    await saveBatch(TESS, batch({ change: [{ id: id(1), unpublished: true }] }));
    expect((await details())[0]).toMatchObject({ details_line: line, watched_with: "Maya" });

    const without = await changeLog(TESS, id(1), change({ detailsLine: null }));
    expect(without).not.toHaveProperty("detailsLine");
    // Taking the line away leaves what was sorted from it.
    expect((await details())[0]).toMatchObject({ details_line: null, how_watched: "35mm", watched_with: "Maya" });
  });

  it("is given to an existing log that had none", async () => {
    await saveBatch(TESS, batch({ add: [fileLog(1, { howWatched: "cinema", where: "Prism Cinema", rewatch: true })] }));
    await changeLog(TESS, id(1), change({ detailsLine: "in a cinema, at Prism Cinema, rewatch" }));
    expect(await details()).toEqual([
      { details_line: "in a cinema, at Prism Cinema, rewatch", how_watched: "cinema", cut: null, version_note: null, place: "Prism Cinema", watched_with: null, rewatch: true },
    ]);
  });

  it("never reaches another person's log", async () => {
    await addLog(MARA, windowLog(1, { detailsLine: "at home" }));
    const before = await rowOf(id(1));
    expect(await changeLog(TESS, id(1), change({ detailsLine: "with Tess" }))).toBeNull();
    expect(await rowOf(id(1))).toBe(before);
  });
});

describe("removeLog", () => {
  it("removes the person's own log and gives its id", async () => {
    await addLog(TESS, windowLog(1));
    await addLog(TESS, windowLog(2));
    expect(await removeLog(TESS, id(1))).toBe(id(1));
    expect(await removeLog(TESS, id(1))).toBeNull();
    expect((await listLogs(TESS)).logs.map((log) => log.id)).toEqual([id(2)]);
  });

  it("does not find someone else's log, and leaves it exactly as it was", async () => {
    await addLog(MARA, windowLog(1));
    const before = await rowOf(id(1));
    expect(await removeLog(TESS, id(1))).toBeNull();
    expect(await rowOf(id(1))).toBe(before);
  });
});

describe("saveBatch", () => {
  it("adds, changes and removes together, and answers with the rows as saved", async () => {
    await addLog(TESS, windowLog(1));
    await addLog(TESS, windowLog(2));
    const answer = await saveBatch(
      TESS,
      batch({
        add: [fileLog(3, { rating: 3.5, watchedOn: "2019-04-02", tags: ["35mm"], rewatch: true, loggedAt: "2019-04-03T08:00:00.000Z" })],
        change: [{ id: id(1), text: "Changed in a batch.", tags: ["festival"], rewatch: true }],
        remove: [id(2)],
      }),
    );
    expect(answer.removed).toEqual([id(2)]);
    expect(answer.notSaved).toEqual([]);
    expect(answer.saved).toEqual((await listLogs(TESS)).logs);
    expect(answer.saved).toMatchObject([
      { id: id(1), text: "Changed in a batch.", tags: ["festival"], rewatch: true, rating: 4 },
      { id: id(3), rating: 3.5, watchedOn: "2019-04-02", tags: ["35mm"], rewatch: true, loggedAt: "2019-04-03T08:00:00.000Z" },
    ]);
  });

  it("keeps a log with no rating and no date, as a file may bring one", async () => {
    const { saved } = await saveBatch(TESS, batch({ add: [fileLog(1)] }));
    expect(saved).toEqual([{ id: id(1), film: expect.any(Object), text: "", loggedAt: expect.any(String) }]);
  });

  it("saves the rest when one film is not one we have", async () => {
    const answer = await saveBatch(TESS, batch({ add: [fileLog(1), fileLog(2, { tmdbId: NO_SUCH_FILM }), fileLog(3, { tmdbId: 593 })] }));
    expect(answer.notSaved).toEqual([{ id: id(2), reason: "film-not-found" }]);
    expect(answer.saved.map((log) => log.id)).toEqual([id(1), id(3)]);
  });

  it("answers a log it already holds with the row that was there, and never overwrites it", async () => {
    await addLog(TESS, windowLog(1));
    const before = await rowOf(id(1));
    const answer = await saveBatch(TESS, batch({ add: [fileLog(1, { text: "From a file.", rating: 1 }), fileLog(2)] }));
    expect(answer.notSaved).toEqual([]);
    expect(answer.saved).toMatchObject([{ id: id(1), text: "Quiet and exact.", rating: 4 }, { id: id(2) }]);
    expect(await rowOf(id(1))).toBe(before);
  });

  it("makes each import's row once, and marks the logs with it", async () => {
    const importId = id(900);
    await saveBatch(TESS, batch({ add: [fileLog(1, { importId }), fileLog(2, { importId })] }));
    const again = await saveBatch(TESS, batch({ add: [fileLog(3, { importId })] }));
    expect(again.saved).toMatchObject([{ id: id(3), importId }]);
    expect(await sql("select id, user_id, status from imports")).toEqual([{ id: importId, user_id: TESS, status: "done" }]);
    expect(await sql("select count(*)::int as logs from logs where import_id = $1", [importId])).toEqual([{ logs: 3 }]);
  });

  it("makes no import row, and no profile row, for a batch none of whose logs is saved", async () => {
    const answer = await saveBatch(
      TESS,
      batch({ add: [fileLog(1, { tmdbId: NO_SUCH_FILM, importId: id(900) }), fileLog(2, { tmdbId: NO_SUCH_FILM, importId: id(901) })] }),
    );
    expect(answer.notSaved.map((one) => one.reason)).toEqual(["film-not-found", "film-not-found"]);
    expect(await sql("select id from imports")).toEqual([]);
    expect(await sql("select id from profiles")).toEqual([]);
  });

  it("makes a row only for an import that a saved log names", async () => {
    const answer = await saveBatch(
      TESS,
      batch({ add: [fileLog(1, { importId: id(900) }), fileLog(2, { tmdbId: NO_SUCH_FILM, importId: id(901) }), fileLog(3, { importId: id(900) })] }),
    );
    expect(answer.saved.map((log) => log.id)).toEqual([id(1), id(3)]);
    expect(await sql("select id from imports")).toEqual([{ id: id(900) }]);
  });

  it("names the logs whose words do not fit in the account, saves the rest, and counts what it removes and shortens", async () => {
    await fillReviews(TESS, 10);
    await addLog(TESS, windowLog(1, { text: "Six ch" }));

    const over = await saveBatch(
      TESS,
      batch({ add: [fileLog(2, { text: "Five." }), fileLog(3, { text: "Four" }), fileLog(4)], change: [{ id: id(1), text: "Six chars and more." }] }),
    );
    expect(over.notSaved).toEqual([
      { id: id(1), reason: "too-much-text" },
      { id: id(2), reason: "too-much-text" },
    ]);
    expect(over.saved.map((log) => log.id)).toEqual([id(3), id(4)]);
    expect(await totalChars(TESS)).toBe(LOGS_TOTAL_CHARS_MAX);

    // Removing one log and shortening another makes exactly that much room, in the same batch.
    const swapped = await saveBatch(TESS, batch({ add: [fileLog(5, { text: "Nine char" })], change: [{ id: id(1), text: "S" }], remove: [id(3)] }));
    expect(swapped.notSaved).toEqual([]);
    expect(await totalChars(TESS)).toBe(LOGS_TOTAL_CHARS_MAX);
  });

  it("keeps the moment a log says it was made, back to the first films, and reads it back as itself", async () => {
    const moments = ["1888-01-01T00:00:00.000Z", "1901-06-15T12:30:45.123Z", "1969-12-31T23:59:59.999Z", "2019-04-03T08:00:00.000Z"];
    const { saved } = await saveBatch(TESS, batch({ add: moments.map((loggedAt, n) => fileLog(n + 1, { loggedAt })) }));
    expect(saved.map((log) => log.loggedAt)).toEqual(moments);
  });

  it("refuses a log that names someone else's import, and saves the rest", async () => {
    const marasImport = id(900);
    await saveBatch(MARA, batch({ add: [fileLog(1, { importId: marasImport })] }));
    const answer = await saveBatch(TESS, batch({ add: [fileLog(2, { importId: marasImport }), fileLog(3)] }));
    expect(answer.notSaved).toEqual([{ id: id(2), reason: "not-found" }]);
    expect(answer.saved.map((log) => log.id)).toEqual([id(3)]);
    expect(await sql("select user_id, count(*)::int as logs from logs where import_id = $1 group by user_id", [marasImport])).toEqual([
      { user_id: MARA, logs: 1 },
    ]);
    expect(await sql("select user_id from imports")).toEqual([{ user_id: MARA }]);
  });

  it("never keeps a moment later than the server's own clock", async () => {
    const { saved } = await saveBatch(TESS, batch({ add: [fileLog(1, { loggedAt: "2999-01-01T00:00:00.000Z" })] }));
    expect(Date.parse(saved[0].loggedAt)).toBeLessThanOrEqual(Date.now());
  });

  it("answers ids that are not the person's as not found, and leaves the other person's rows exactly as they were", async () => {
    await addLog(MARA, windowLog(1, { text: "Mara’s own words." }));
    await addLog(MARA, windowLog(2));
    await addLog(MARA, windowLog(3));
    await addLog(TESS, windowLog(4));
    const before = [await rowOf(id(1)), await rowOf(id(2)), await rowOf(id(3))];

    const answer = await saveBatch(
      TESS,
      batch({
        add: [fileLog(1, { text: "Tess was here." })],
        change: [
          { id: id(2), text: "Tess was here.", onlyMe: true },
          { id: id(4), onlyMe: true },
        ],
        remove: [id(3), id(77)],
      }),
    );
    expect(answer.removed).toEqual([]);
    expect(answer.notSaved.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: id(1), reason: "not-found" },
      { id: id(2), reason: "not-found" },
      { id: id(3), reason: "not-found" },
      { id: id(77), reason: "not-found" },
    ]);
    // Her own change in the same batch is saved, and nothing of Mara's is in the answer.
    expect(answer.saved).toMatchObject([{ id: id(4), onlyMe: true }]);
    expect(JSON.stringify(answer)).not.toContain("Mara");
    expect([await rowOf(id(1)), await rowOf(id(2)), await rowOf(id(3))]).toEqual(before);
  });

  it("stops at the limit, saves what fits, and lets what it removes make room", async () => {
    await sql("insert into profiles (id) values ($1)", [TESS]);
    await sql("insert into logs (user_id, film_id) select $1, $2 from generate_series(1, $3)", [TESS, solaris, LOGS_MAX - 2]);
    await addLog(TESS, windowLog(1));

    const over = await saveBatch(TESS, batch({ add: [fileLog(2), fileLog(3), fileLog(4)] }));
    expect(over.saved.map((log) => log.id)).toEqual([id(2)]);
    expect(over.notSaved).toEqual([
      { id: id(3), reason: "full" },
      { id: id(4), reason: "full" },
    ]);

    const swapped = await saveBatch(TESS, batch({ add: [fileLog(3)], remove: [id(1)] }));
    expect(swapped).toMatchObject({ removed: [id(1)], notSaved: [], saved: [{ id: id(3) }] });
    expect(await sql("select count(*)::int as logs from logs where user_id = $1", [TESS])).toEqual([{ logs: LOGS_MAX }]);
  });

  it("saves nothing at all when the database refuses one row", async () => {
    await addLog(TESS, windowLog(1));
    // Stands in for anything the database refuses that the checks before it did not catch.
    await sql("alter table logs add constraint no_solaris check (film_id <> $$" + solaris + "$$)");
    try {
      const refused = saveBatch(TESS, batch({ add: [fileLog(2), fileLog(3, { tmdbId: 593 })], remove: [id(1)] }));
      await expect(refused).rejects.toThrow();
      expect((await listLogs(TESS)).logs.map((log) => log.id)).toEqual([id(1)]);
    } finally {
      await sql("alter table logs drop constraint no_solaris");
    }
  });
});

describe("which reviews are public", () => {
  it("is the same in SQL and in TypeScript for every mix of the four things it reads", async () => {
    await sql("insert into profiles (id) values ($1)", [TESS]);
    const yesNo = [true, false];
    for (const onlyMe of yesNo) {
      for (const reviewPrivate of yesNo) {
        for (const removed of yesNo) {
          for (const review of ["Words.", ""]) {
            await sql("insert into logs (user_id, film_id, only_me, review_private, review_removed_at, review) values ($1, $2, $3, $4, $5, $6)", [
              TESS,
              stalker,
              onlyMe,
              reviewPrivate,
              removed ? "2026-12-01T00:00:00Z" : null,
              review,
            ]);
          }
        }
      }
    }
    const rows = await database
      .select({
        onlyMe: logs.onlyMe,
        reviewPrivate: logs.reviewPrivate,
        reviewRemovedAt: logs.reviewRemovedAt,
        review: logs.review,
        publicInSql: REVIEW_IS_PUBLIC,
      })
      .from(logs)
      .where(eq(logs.userId, TESS));

    expect(rows).toHaveLength(16);
    for (const { publicInSql, ...row } of rows) expect(isReviewPublic(row), JSON.stringify(row)).toBe(publicInSql);
    // Exactly one mix is public: words, on a log others can see, not kept private and not taken down.
    expect(rows.filter((row) => row.publicInSql)).toEqual([
      { onlyMe: false, reviewPrivate: false, reviewRemovedAt: null, review: "Words.", publicInSql: true },
    ]);
  });
});

describe("countedRatings", () => {
  type Case = { rating?: number; watchedOn?: string; made: string; fromFile?: true; didNotFinish?: true; onlyMe?: true };

  // Each case is one person's logs of one film, and the one rating that counts. Null when none does.
  const cases: [string, Case[], number | null][] = [
    ["a rating made on the site beats a newer one from a file", [{ rating: 3, watchedOn: "2020-05-01", made: "2020-05-01" }, { rating: 5, watchedOn: "2024-05-01", made: "2024-05-01", fromFile: true }], 3],
    ["the newest watch date wins, even when an older viewing was logged later", [{ rating: 4, watchedOn: "2024-01-01", made: "2024-01-01" }, { rating: 2, watchedOn: "2023-01-01", made: "2025-01-01" }], 4],
    ["a log with no date comes after every dated one", [{ rating: 1, made: "2025-06-01" }, { rating: 4.5, watchedOn: "2019-01-01", made: "2019-01-01" }], 4.5],
    ["a film they did not finish is left out", [{ rating: 0.5, watchedOn: "2025-01-01", made: "2025-01-01", didNotFinish: true }, { rating: 3.5, watchedOn: "2022-01-01", made: "2022-01-01" }], 3.5],
    ["a private rating counts", [{ rating: 2, watchedOn: "2025-01-01", made: "2025-01-01", onlyMe: true }, { rating: 5, watchedOn: "2022-01-01", made: "2022-01-01" }], 2],
    ["with only ratings from files, the newest watch date wins", [{ rating: 2, watchedOn: "2018-01-01", made: "2025-01-02", fromFile: true }, { rating: 4, watchedOn: "2021-01-01", made: "2025-01-01", fromFile: true }], 4],
    ["on the same day, the log made later wins", [{ rating: 3, watchedOn: "2024-01-01", made: "2024-01-01T10:00:00Z" }, { rating: 1.5, watchedOn: "2024-01-01", made: "2024-01-01T22:00:00Z" }], 1.5],
    ["with no dates at all, the log made later wins", [{ rating: 3, made: "2024-01-01" }, { rating: 2, made: "2024-03-01" }], 2],
    ["a newer viewing with no rating does not hide an older rating", [{ watchedOn: "2025-01-01", made: "2025-01-01" }, { rating: 4, watchedOn: "2021-01-01", made: "2021-01-01" }], 4],
    ["an unfinished film from the site does not beat a finished one from a file", [{ rating: 1, watchedOn: "2025-01-01", made: "2025-01-01", didNotFinish: true }, { rating: 4, watchedOn: "2020-01-01", made: "2020-01-01", fromFile: true }], 4],
    ["nothing counts when no viewing is both finished and rated", [{ watchedOn: "2025-01-01", made: "2025-01-01" }, { rating: 2, watchedOn: "2024-01-01", made: "2024-01-01", didNotFinish: true }], null],
  ];

  it.each(cases)("%s", async (_, viewings, expected) => {
    await sql("insert into profiles (id) values ($1), ($2)", [TESS, MARA]);
    const [{ id: importId }] = await sql<{ id: string }>("insert into imports (user_id) values ($1) returning id", [TESS]);
    const film = await addFilm(database, 5000 + cases.findIndex(([, logsOfCase]) => logsOfCase === viewings));
    for (const viewing of viewings) {
      await sql(
        "insert into logs (user_id, film_id, rating, watched_on, created_at, import_id, did_not_finish, only_me) values ($1, $2, $3, $4, $5, $6, $7, $8)",
        [TESS, film, viewing.rating ?? null, viewing.watchedOn ?? null, viewing.made, viewing.fromFile ? importId : null, Boolean(viewing.didNotFinish), Boolean(viewing.onlyMe)],
      );
    }
    // Mara's one rating of the same film, and Tess's rating of another, must never be mixed in.
    await sql("insert into logs (user_id, film_id, rating, watched_on) values ($1, $2, 0.5, '2026-01-01')", [MARA, film]);
    await sql("insert into logs (user_id, film_id, rating, watched_on) values ($1, $2, 5, '2026-06-01')", [TESS, solaris]);

    const inSql = (await countedRatings(film)).map(({ userId, rating }) => ({ userId, rating }));
    expect(inSql).toEqual([
      ...(expected === null ? [] : [{ userId: TESS, rating: expected }]),
      { userId: MARA, rating: 0.5 },
    ]);

    const tessLogs = await database.select().from(logs).where(eq(logs.userId, TESS));
    const inTypeScript = countedRating(tessLogs.filter((log) => log.filmId === film));
    expect(inTypeScript).toBe(expected);
  });

  it("gives nothing for a film nobody rated", async () => {
    expect(await countedRatings(solaris)).toEqual([]);
    expect(countedRating([])).toBeNull();
  });
});
