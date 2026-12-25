import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_MAX } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import type { Store } from "@/lib/browser-store";
import { GET } from "@/app/api/v1/me/logs/route";
import { POST as batch } from "@/app/api/v1/me/logs/batch/route";
import { DELETE as removeSaved, PUT as putSaved } from "@/app/api/v1/me/saved/[tmdbId]/route";
import { POST as savedBatch } from "@/app/api/v1/me/saved/batch/route";
import { GET as getSaved } from "@/app/api/v1/me/saved/route";
import { filmsToMatch } from "@/lib/import/files";
import { NO_LISTS } from "@/lib/lists/store";
import { accountKeeper, type SaveProgress } from "@/lib/logs/account";
import { countChanges } from "@/lib/logs/changes";
import { createMyLogs, type LogStore, type OtherTabs } from "@/lib/logs/store";
import { savedAccount } from "@/lib/saved/account";
import { createMySaved, NOTHING_SAVED, type SavedStore } from "@/lib/saved/store";
import { madeUpTmdbFilm, testTmdb } from "@/lib/tmdb/test-tmdb";
import type { MatchedFilm } from "./match";
import { readChosenFile } from "./sources/detect";
import type { ChosenFile } from "./sources/types";
import { NO_TRAIL } from "./store";
import { afterTry, keepImport, sendLeftAgain, undoImport, type ImportStores } from "./use-import";
import { latestWholeImport, type Choice } from "./whole";

// An import whose logs are kept in the account, from the file to the database and back: the real reader of a
// Letterboxd export, the real store and keeper the screens use, and the real routes, against a real Postgres with
// our migrations in it. Only the sign-in and TMDB are made up, and so is every film, person and review.
//
// Finding the films (matching titles to TMDB) is not part of this: each film is handed its made-up TMDB film,
// as the import screen hands over what matching found.

const test = vi.hoisted(() => ({ signedInAs: null as string | null }) as { database: TestDatabase | null; signedInAs: string | null });

vi.mock("@/lib/db", async (original) => ({
  ...(await original<typeof import("@/lib/db")>()),
  databaseConfigured: () => true,
  getDatabase: () => test.database!,
}));
// The batch route reads its films' poster colours after it has answered (lib/card/fill.ts). That is tested with
// the route, and left undone here.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => {} }));
vi.mock("@/lib/supabase/env", () => ({ supabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const user = test.signedInAs && { id: test.signedInAs };
    return { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  },
}));

const TESS = "11111111-1111-4111-8111-111111111111";
const MARA = "22222222-2222-4222-8222-222222222222";
/** An import Tess made long before, whose one log must outlive everything here. */
const EARLIER_IMPORT = "33333333-3333-4333-8333-333333333333";

const LOGS = 1_000;
const FILMS = 850;
const REVIEWS = 120;
const WANTED = 5;
/** The made-up TMDB id of the film at a place in the export. */
const tmdbIdOf = (place: number) => 500_000 + place;

let database: TestDatabase;
const sql = async <Row = Record<string, unknown>>(query: string, values: unknown[] = []) =>
  (await database.$client.query<Row>(query, values)).rows;
const logCount = async (person: string) => (await sql<{ logs: number }>("select count(*)::int as logs from logs where user_id = $1", [person]))[0].logs;

/** Every row of one person's logs, every column, as text. Two of these are equal only when nothing at all changed. */
async function everyRowOf(person: string): Promise<string[]> {
  const rows = await sql<{ row: string }>("select to_jsonb(logs)::text as row from logs where user_id = $1 order by id", [person]);
  return rows.map(({ row }) => row);
}

const day = (n: number) => new Date(Date.UTC(2019, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * A made-up Letterboxd export as the zip a person downloads: FILMS films, each watched once, the first
 * LOGS - FILMS of them watched a second time a year later, most of them rated, REVIEWS of them reviewed, and
 * WANTED more saved for later. LOGS viewings in all, so LOGS logs.
 */
function madeUpExport(films = FILMS, logs = LOGS, name = "Made-up film"): Uint8Array {
  const title = (n: number) => `${name} ${n + 1}`;
  const year = (n: number) => 1950 + (n % 70);
  const rating = (n: number) => ((n % 10) + 1) / 2;
  const watched = ["Date,Name,Year,Letterboxd URI"];
  const ratings = ["Date,Name,Year,Letterboxd URI,Rating"];
  const diary = ["Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date"];
  const reviews = ["Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date"];
  const watchlist = ["Date,Name,Year,Letterboxd URI"];

  for (let n = 0; n < films; n++) {
    const uri = `https://boxd.it/made-up-${n}`;
    const rated = n % 7 !== 0;
    watched.push(`${day(n)},${title(n)},${year(n)},${uri}`);
    if (rated) ratings.push(`${day(n)},${title(n)},${year(n)},${uri},${rating(n)}`);
    diary.push(`${day(n)},${title(n)},${year(n)},${uri},${rated ? rating(n) : ""},,${n % 25 === 0 ? '"35mm, with friends"' : ""},${day(n)}`);
    if (n < logs - films) diary.push(`${day(n + 365)},${title(n)},${year(n)},${uri},${rated ? rating(n) : ""},Yes,,${day(n + 365)}`);
    if (n < REVIEWS && n < films) reviews.push(`${day(n)},${title(n)},${year(n)},${uri},${rated ? rating(n) : ""},,"The second hour is the one I would keep, number ${n}.",,${day(n)}`);
  }
  for (let n = 0; n < WANTED; n++) watchlist.push(`2026-01-01,${name} saved ${n + 1},2001,https://boxd.it/made-up-saved-${n}`);

  const files = { "watched.csv": watched, "ratings.csv": ratings, "diary.csv": diary, "reviews.csv": reviews, "watchlist.csv": watchlist };
  return zipSync(Object.fromEntries(Object.entries(files).map(([file, lines]) => [file, strToU8(`${lines.join("\n")}\n`)])));
}

/** What the import screen hands over once every film was found: the file, and the TMDB film at each place. */
function everyFilmFound(file: ChosenFile, firstTmdbId = tmdbIdOf(0)): Choice {
  const chosen: MatchedFilm[] = filmsToMatch(file.whole).map((film, place) => ({ tmdbId: firstTmdbId + place, title: film.title, ...(film.year !== null && { year: film.year }) }));
  return { whole: file.whole, chosen, skipped: new Set() };
}

/** A store that keeps its value in memory, standing in for one that keeps it in this browser. */
function inMemory<Value>(empty: Value): Store<Value> {
  let value = empty;
  return { read: () => value, write: (next) => void (value = next), subscribe: () => () => {} };
}

const NO_TABS: OtherTabs = { watch: () => () => {}, announce: () => {} };

/** The server as the browser reaches it. A test can answer a batch request itself, to stand in for a failure. */
const server = {
  /** The bodies of the batch requests the routes were sent, in order. */
  batches: [] as { add: { id: string }[]; change: unknown[]; remove: string[] }[],
  /** Called for each batch request, counting from 0. A Response answers in place of the route. "lost" lets the route save and then loses its answer. */
  onBatch: (() => null) as (nth: number) => Response | "lost" | null,
  /** Called for each read of the account. A Response answers in place of the route. */
  onRead: (() => null) as () => Response | null,
  /** The Want to watch requests that write, in order. */
  savedWrites: [] as { method: string; path: string; body: unknown }[],
  /** Called for each of those, counting from 0. A Response answers in place of the route. */
  onSavedWrite: (() => null) as (nth: number) => Response | null,
  tmdb: testTmdb(),
  /** The routes under /api/v1/me/saved, as the browser reaches them. */
  async saved(url: string, init?: RequestInit): Promise<Response> {
    const request = new Request(`http://localhost${url}`, init);
    const path = url.slice("/api/v1/me/saved".length);
    if (request.method === "GET") return getSaved();
    const nth = server.savedWrites.length;
    server.savedWrites.push({ method: request.method, path, body: init?.body ? JSON.parse(init.body as string) : undefined });
    const instead = server.onSavedWrite(nth);
    if (instead) return instead;
    if (path === "/batch") return savedBatch(request);
    const context = { params: Promise.resolve({ tmdbId: path.slice(1) }) };
    return request.method === "PUT" ? putSaved(request, context) : removeSaved(request, context);
  },
  async fetch(address: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = String(address);
    if (url.startsWith("/api/v1/me/saved")) return server.saved(url, init);
    if (!url.startsWith("/api/v1/me/logs")) return server.tmdb.fetch(address, init);
    const request = new Request(`http://localhost${url}`, init);
    if (init?.method !== "POST") return server.onRead() ?? GET(request);
    const nth = server.batches.length;
    server.batches.push(JSON.parse(init.body as string));
    const instead = server.onBatch(nth);
    if (instead instanceof Response) return instead;
    const answer = await batch(request);
    if (instead === "lost") throw new TypeError("Failed to fetch");
    return answer;
  },
  reset() {
    server.batches = [];
    server.savedWrites = [];
    server.onSavedWrite = () => null;
    server.onBatch = () => null;
    server.onRead = () => null;
  },
};

/** The page as it is after a load: the person's logs read from the account, and what this browser keeps. */
async function openPage(browser: Pick<ImportStores, "saved" | "lists" | "trail">): Promise<ImportStores> {
  const neverMade = (): LogStore => {
    throw new Error("The browser's own log must never be made where the account keeps the log.");
  };
  const logs = createMyLogs(true, accountKeeper(async () => {}), neverMade, NO_TABS, null);
  logs.subscribe(() => {});
  await logs.ready();
  return { logs, ...browser };
}

/** What this browser keeps. Want to watch is kept here too in these tests: the ones where the account keeps it are at the end. */
const thisBrowser = () => ({ saved: createMySaved(false, undefined, () => inMemory(NOTHING_SAVED)), lists: inMemory(NO_LISTS), trail: inMemory(NO_TRAIL) });

beforeAll(async () => {
  database = await testDatabase();
  test.database = database;
  test.signedInAs = TESS;
  await addAccount(database, TESS);
  await addAccount(database, MARA);

  // What Tess and Mara had before any of this: a log Tess made in the log window, one from an import long ago, and a log of Mara's.
  const film = await addFilm(database, 1398, { title: "A Quiet Orbit", year: 2019 });
  await sql("insert into profiles (id) values ($1), ($2)", [TESS, MARA]);
  await sql("insert into imports (id, user_id, status) values ($1, $2, 'done')", [EARLIER_IMPORT, TESS]);
  await sql("insert into logs (user_id, film_id, watched_on, rating, review) values ($1, $2, '2026-11-02', 4, 'Made in the log window.')", [TESS, film]);
  await sql("insert into logs (user_id, film_id, watched_on, rating, import_id) values ($1, $2, '2015-03-04', 3, $3)", [TESS, film, EARLIER_IMPORT]);
  await sql("insert into logs (user_id, film_id, watched_on, rating, review) values ($1, $2, '2026-10-01', 5, 'Mara’s own.')", [MARA, film]);

  server.tmdb.answer = (tmdbId) => Response.json(madeUpTmdbFilm(tmdbId, { title: `Made-up film ${tmdbId - tmdbIdOf(0) + 1}` }));
  vi.stubEnv("TMDB_READ_TOKEN", "test-token");
  vi.stubGlobal("fetch", server.fetch);
}, 60_000);

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a made-up Letterboxd export of 1,000 logs, kept in the account", () => {
  const file = readChosenFile(madeUpExport());
  const browser = thisBrowser();
  const importId = "44444444-4444-4444-8444-444444444444";
  let before: { tess: string[]; mara: string[] };
  let afterImport: string[];

  it("is saved, every log of it, in requests of at most LOG_BATCH_MAX, and says how far it has got on the way", async () => {
    before = { tess: await everyRowOf(TESS), mara: await everyRowOf(MARA) };
    expect(before.tess).toHaveLength(2);
    const stores = await openPage(browser);
    const progress: SaveProgress[] = [];
    stores.logs.subscribe(() => {
      const now = stores.logs.progress();
      if (now && now !== progress.at(-1)) progress.push(now);
    });

    const started = performance.now();
    const summary = keepImport(stores, everyFilmFound(file), importId);
    expect(summary.films).toMatchObject({ added: FILMS, logs: LOGS, keptPrivate: REVIEWS, alreadyKept: 0 });
    expect(summary.want.added).toBe(WANTED);
    // The logs show at once, and nothing is called saved yet.
    expect(stores.logs.read()).toHaveLength(LOGS + 2);
    expect(stores.logs.isSaving()).toBe(true);

    const outcome = await stores.logs.outcome();
    const took = performance.now() - started;
    expect(outcome).toEqual({ kept: true, notSaved: 0, tryAgain: false, total: LOGS, left: { added: [], changed: [], removed: [] }, refused: {} });
    expect(stores.logs.progress()).toBeNull();

    // One request for every LOG_BATCH_MAX logs, one after another, and the count went up with each.
    expect(server.batches).toHaveLength(LOGS / LOG_BATCH_MAX);
    for (const sent of server.batches) expect(sent.add.length).toBeLessThanOrEqual(LOG_BATCH_MAX);
    expect(progress[0]).toEqual({ done: 0, total: LOGS });
    expect(progress.at(-1)).toEqual({ done: LOGS, total: LOGS });
    expect(progress.map(({ done }) => done)).toEqual(Array.from({ length: LOGS / LOG_BATCH_MAX + 1 }, (_, n) => n * LOG_BATCH_MAX));

    // The database holds them as hers, under this import, and each film was fetched from TMDB once.
    expect(await logCount(TESS)).toBe(LOGS + 2);
    expect((await sql<{ logs: number }>("select count(*)::int as logs from logs where import_id = $1 and user_id = $2", [importId, TESS]))[0].logs).toBe(LOGS);
    expect((await sql<{ rewatches: number }>("select count(*)::int as rewatches from logs where import_id = $1 and rewatch", [importId]))[0].rewatches).toBe(LOGS - FILMS);
    expect((await sql<{ reviews: number }>("select count(*)::int as reviews from logs where import_id = $1 and review <> '' and review_private", [importId]))[0].reviews).toBe(REVIEWS);
    expect([...server.tmdb.asked].sort((a, b) => a - b)).toEqual(Array.from({ length: FILMS }, (_, place) => tmdbIdOf(place)));
    expect(await everyRowOf(MARA)).toEqual(before.mara);
    afterImport = await everyRowOf(TESS);

    console.log(`An import of ${LOGS} logs of ${FILMS} new films, through the real routes on PGlite with a made-up TMDB that answers at once: ${Math.round(took)} ms in ${server.batches.length} requests.`);
  }, 120_000);

  it("is all there after a reload: the page reads the same logs back from the account", async () => {
    const stores = await openPage(browser);
    expect(stores.logs.read()).toHaveLength(LOGS + 2);
    expect(stores.logs.read().filter((log) => log.importId === importId)).toHaveLength(LOGS);
    // What a log draws: the film as the database has it, and what the file said about the viewing.
    const reviewed = stores.logs.read().find((log) => log.text === "The second hour is the one I would keep, number 3.");
    expect(reviewed).toMatchObject({ film: { tmdbId: tmdbIdOf(3), title: "Made-up film 4" }, watchedOn: day(3), rating: 2, unpublished: true, importId });
  });

  it("adds nothing when the same file is kept again: no request is sent, and no row changes", async () => {
    const stores = await openPage(browser);
    server.reset();

    const summary = keepImport(stores, everyFilmFound(file), "55555555-5555-4555-8555-555555555555");
    expect(summary.films).toMatchObject({ added: 0, logs: 0, updated: 0, alreadyKept: LOGS });
    expect(summary.want).toMatchObject({ added: 0 });
    expect(await stores.logs.outcome()).toMatchObject({ kept: true, notSaved: 0 });

    expect(server.batches).toEqual([]);
    expect(await everyRowOf(TESS)).toEqual(afterImport);
    expect(await sql("select id from imports where id = '55555555-5555-4555-8555-555555555555'")).toEqual([]);
  });

  it("adds nothing when the same file is kept again in another browser, which has no record of the import", async () => {
    const stores = await openPage(thisBrowser());
    server.reset();

    const summary = keepImport(stores, everyFilmFound(file), "66666666-6666-4666-8666-666666666666");
    expect(summary.films).toMatchObject({ added: 0, logs: 0, alreadyKept: LOGS });
    await stores.logs.outcome();
    expect(server.batches).toEqual([]);
    expect(await everyRowOf(TESS)).toEqual(afterImport);
  });

  it("is not undone by an undo the server fails part of: that says so, keeps its record, and takes nothing off Want to watch", async () => {
    const stores = await openPage(browser);
    server.reset();
    // The third request fails. The ones around it are still sent.
    server.onBatch = (nth) => (nth === 2 ? Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }) : null);

    expect(await undoImport(stores, importId)).toBe("not-finished");
    expect(server.batches).toHaveLength(LOGS / LOG_BATCH_MAX);
    expect(await logCount(TESS)).toBe(LOG_BATCH_MAX + 2);
    // What is left is on screen again, and this browser still knows the import, so it can be undone again.
    expect(stores.logs.read().filter((log) => log.importId === importId)).toHaveLength(LOG_BATCH_MAX);
    expect(stores.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(stores.saved.read()).toHaveLength(WANTED);
  });

  it("is undone when the undo is tried again: exactly that import goes, and nothing else is touched", async () => {
    const stores = await openPage(browser);
    server.reset();

    expect(await undoImport(stores, importId)).toBe("undone");
    // Only what the first try left is sent.
    expect(server.batches).toHaveLength(1);
    expect(server.batches[0].remove).toHaveLength(LOG_BATCH_MAX);

    // Tess has the log she made here and the one from her earlier import, byte for byte. Mara has hers.
    expect(await everyRowOf(TESS)).toEqual(before.tess);
    expect(await everyRowOf(MARA)).toEqual(before.mara);
    expect(stores.logs.read()).toHaveLength(2);
    expect(stores.trail.read().imports).toEqual([]);
    expect(stores.saved.read()).toEqual([]);
  });
});

describe("an import the account does not take all of", () => {
  /** A smaller made-up export: three requests' worth of logs, of films nobody has yet. */
  const SMALL = LOG_BATCH_MAX * 3;
  const FIRST_TMDB_ID = 700_000;
  const file = readChosenFile(madeUpExport(SMALL, SMALL, "Another made-up film"));
  const choice = () => everyFilmFound(file, FIRST_TMDB_ID);

  it("says how many logs were not saved, keeps which ones in memory, and sends only those when tried again", async () => {
    const stores = await openPage(thisBrowser());
    const had = await logCount(TESS);
    server.reset();
    server.onBatch = (nth) => (nth === 1 ? Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }) : null);

    keepImport(stores, choice(), "77777777-7777-4777-8777-777777777777");
    const outcome = await stores.logs.outcome();
    expect(outcome).toMatchObject({ kept: false, notSaved: LOG_BATCH_MAX, tryAgain: true, total: SMALL, refused: {} });
    expect(countChanges(outcome.left)).toBe(LOG_BATCH_MAX);
    // The failed request is the one that is left, log for log.
    expect(outcome.left.added.map((log) => log.id)).toEqual(server.batches[1].add.map((log) => log.id));
    // What was saved stays saved, and the screen shows only that.
    expect(await logCount(TESS)).toBe(had + SMALL - LOG_BATCH_MAX);
    expect(stores.logs.read()).toHaveLength(had + SMALL - LOG_BATCH_MAX);

    server.reset();
    const again = await sendLeftAgain(stores, outcome.left, TESS);
    expect(again).toMatchObject({ kept: true, notSaved: 0, tryAgain: false });
    expect(server.batches).toHaveLength(1);
    expect(server.batches[0].add.map((log) => log.id)).toEqual(outcome.left.added.map((log) => log.id));
    expect(await logCount(TESS)).toBe(had + SMALL);

    // Pressed once more, it has nothing to send.
    server.reset();
    expect(await sendLeftAgain(stores, outcome.left, TESS)).toMatchObject({ kept: true, notSaved: 0 });
    expect(server.batches).toEqual([]);
    expect(await logCount(TESS)).toBe(had + SMALL);
    expect(await undoImport(stores, "77777777-7777-4777-8777-777777777777")).toBe("undone");
    expect(await logCount(TESS)).toBe(had);
  });

  it("does not count a request as failed when it was saved and only its answer was lost", async () => {
    const stores = await openPage(thisBrowser());
    const had = await logCount(TESS);
    server.reset();
    server.onBatch = (nth) => (nth === 1 ? "lost" : null);

    keepImport(stores, choice(), "88888888-8888-4888-8888-888888888888");
    const outcome = await stores.logs.outcome();
    // With no answer the rest is not sent. The second request was saved all the same, so only the third is left.
    expect(server.batches).toHaveLength(2);
    expect(outcome).toMatchObject({ kept: false, notSaved: LOG_BATCH_MAX, tryAgain: true });
    expect(await logCount(TESS)).toBe(had + LOG_BATCH_MAX * 2);

    server.reset();
    expect(await sendLeftAgain(stores, outcome.left, TESS)).toMatchObject({ kept: true, notSaved: 0 });
    expect(server.batches).toHaveLength(1);
    expect(await logCount(TESS)).toBe(had + SMALL);
    expect(await undoImport(stores, "88888888-8888-4888-8888-888888888888")).toBe("undone");
  });

  it("names the logs trying again cannot save, by reason, and offers no second try for them", async () => {
    const stores = await openPage(thisBrowser());
    const had = await logCount(TESS);
    server.reset();
    // TMDB does not have the first three films of the file.
    const usual = server.tmdb.answer;
    server.tmdb.answer = (tmdbId) => (tmdbId < FIRST_TMDB_ID + 3 ? new Response("{}", { status: 404 }) : usual(tmdbId));
    await sql("delete from films where tmdb_id >= $1", [FIRST_TMDB_ID]);

    keepImport(stores, choice(), "99999999-9999-4999-8999-999999999999");
    const outcome = await stores.logs.outcome();
    server.tmdb.answer = usual;
    expect(outcome).toMatchObject({ kept: false, notSaved: 3, tryAgain: false, refused: { "film-not-found": 3 } });
    expect(countChanges(outcome.left)).toBe(0);
    expect(await logCount(TESS)).toBe(had + SMALL - 3);
    expect(await undoImport(stores, "99999999-9999-4999-8999-999999999999")).toBe("undone");
    expect(await logCount(TESS)).toBe(had);
  });

  it("sends nothing when another person is signed in by the time it is tried again", async () => {
    const stores = await openPage(thisBrowser());
    server.reset();
    server.onBatch = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });
    keepImport(stores, choice(), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    const outcome = await stores.logs.outcome();
    expect(countChanges(outcome.left)).toBe(SMALL);

    // Mara signs in, and her page holds her logs. Tess's left-over logs must not go into Mara's account.
    test.signedInAs = MARA;
    const maras = await openPage(thisBrowser());
    const before = await everyRowOf(MARA);
    server.reset();
    expect(await sendLeftAgain(maras, outcome.left, TESS)).toBe("someone-else");
    expect(server.batches).toEqual([]);
    expect(await everyRowOf(MARA)).toEqual(before);
    test.signedInAs = TESS;
  });
});

describe("an undo when what the account holds is not known", () => {
  const SMALL = LOG_BATCH_MAX * 3;
  const file = readChosenFile(madeUpExport(SMALL, SMALL, "A third made-up film"));
  const choice = () => everyFilmFound(file, 800_000);
  const DOWN = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });

  it("does not start, says so, and keeps the import's record, when the log could not be read after a failed import", async () => {
    const browser = thisBrowser();
    const stores = await openPage(browser);
    const had = await logCount(TESS);
    const importId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    server.reset();
    // The connection drops at the second request: it gets no answer, and neither does reading the account again.
    server.onBatch = (nth) => {
      if (nth === 0) return null;
      server.onRead = DOWN;
      throw new TypeError("Failed to fetch");
    };

    keepImport(stores, choice(), importId);
    const outcome = await stores.logs.outcome();
    expect(outcome).toMatchObject({ kept: false, notSaved: LOG_BATCH_MAX * 2, tryAgain: true });
    // The store holds no logs at all now, though the account holds the first request's.
    expect(stores.logs.status()).toBe("failed");
    expect(stores.logs.read()).toHaveLength(0);
    expect(await logCount(TESS)).toBe(had + LOG_BATCH_MAX);

    // "No log of this import is here" is not the account saying so. Nothing is sent, nothing is called undone, and nothing is touched.
    const before = { trail: stores.trail.read(), saved: stores.saved.read(), rows: await everyRowOf(TESS) };
    expect(await undoImport(stores, importId, TESS)).toBe("not-started");
    expect(stores.trail.read()).toBe(before.trail);
    expect(stores.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(stores.saved.read()).toBe(before.saved);
    expect(await everyRowOf(TESS)).toEqual(before.rows);

    // Once the account can be read, the same press undoes it.
    server.reset();
    expect(await undoImport(stores, importId, TESS)).toBe("undone");
    expect(server.batches).toHaveLength(1);
    expect(server.batches[0].remove).toHaveLength(LOG_BATCH_MAX);
    expect(await logCount(TESS)).toBe(had);
    expect(stores.trail.read().imports).toEqual([]);
  });

  it("touches nothing when the logs on screen have become another person's", async () => {
    const browser = thisBrowser();
    const stores = await openPage(browser);
    const importId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    server.reset();
    keepImport(stores, choice(), importId);
    expect(await stores.logs.outcome()).toMatchObject({ kept: true });
    const tess = await everyRowOf(TESS);

    // Mara signs in on this browser. Her page holds her logs, none of which is of Tess's import.
    test.signedInAs = MARA;
    const maras = await openPage(browser);
    const mara = await everyRowOf(MARA);
    server.reset();
    expect(await undoImport(maras, importId, TESS)).toBe("someone-else");
    expect(server.batches).toEqual([]);
    expect(maras.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(maras.saved.read()).toHaveLength(WANTED);
    expect(await everyRowOf(MARA)).toEqual(mara);

    test.signedInAs = TESS;
    expect(await everyRowOf(TESS)).toEqual(tess);
    expect(await undoImport(await openPage(browser), importId, TESS)).toBe("undone");
  });
});

describe("what the screen knows after a try", () => {
  const SMALL = LOG_BATCH_MAX * 2;
  const file = readChosenFile(madeUpExport(SMALL, SMALL, "A fourth made-up film"));

  it("still counts the logs of a second try that another person's sign-in stopped, and offers nothing more", async () => {
    const stores = await openPage(thisBrowser());
    server.reset();
    server.onBatch = (nth) => (nth === 1 ? Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 }) : null);
    const importId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
    keepImport(stores, everyFilmFound(file, 810_000), importId);
    const first = afterTry({ left: { added: [], changed: [], removed: [] }, refused: {} }, await stores.logs.outcome());
    expect(first).toMatchObject({ kept: "no", someoneElse: false });
    expect(countChanges(first.left)).toBe(LOG_BATCH_MAX);

    // On the second try the server says the page is showing another person's log.
    server.reset();
    server.onBatch = () => Response.json({ error: "You’re signed in as someone else in this browser now. Reload the page." }, { status: 409 });
    expect(await sendLeftAgain(stores, first.left, TESS)).toBe("someone-else");
    await undoImport(await openPage(thisBrowser()), importId);
  });

  it("keeps what was left when a try was dropped, so it is never counted as saved", () => {
    const left = { added: [], changed: [], removed: ["00000000-0000-4000-8000-000000000001"] };
    const dropped = { kept: false, notSaved: 0, tryAgain: false, total: 0, left: { added: [], changed: [], removed: [] }, refused: {}, dropped: true };
    expect(afterTry({ left, refused: { full: 3 } }, dropped)).toEqual({ kept: "no", left, refused: { full: 3 }, someoneElse: false, askedToWaitMs: undefined });
    expect(afterTry({ left, refused: {} }, { ...dropped, someoneElse: true })).toMatchObject({ kept: "no", someoneElse: true });
  });

  it("adds up what was refused over the tries, and is only kept when nothing ever was", () => {
    const none = { added: [], changed: [], removed: [] };
    const kept = { kept: true, notSaved: 0, tryAgain: false, total: 5, left: none, refused: {} };
    expect(afterTry({ left: none, refused: {} }, kept)).toMatchObject({ kept: "yes" });
    expect(afterTry({ left: none, refused: { full: 2 } }, { ...kept, kept: false, refused: { full: 1, other: 1 } })).toMatchObject({ kept: "no", refused: { full: 3, other: 1 } });
    expect(afterTry({ left: none, refused: { full: 2 } }, kept)).toMatchObject({ kept: "no", refused: { full: 2 } });
    expect(afterTry({ left: none, refused: {} }, { ...kept, kept: false, askedToWaitMs: 90_000 })).toMatchObject({ askedToWaitMs: 90_000 });
  });
});

describe("an import with a watchlist, where the account keeps Want to watch", () => {
  const FIRST_TMDB_ID = 800_000;
  const FILMS_LOGGED = 3;
  const file = readChosenFile(madeUpExport(FILMS_LOGGED, FILMS_LOGGED, "A film for later"));
  const choice = () => everyFilmFound(file, FIRST_TMDB_ID);
  const importId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  /** What this browser keeps: the lists and the import's own record. Want to watch is not among them. */
  const browser = { lists: inMemory(NO_LISTS), trail: inMemory(NO_TRAIL) };
  /** The film Tess saved herself and the one Mara saved, both before the import. */
  const OWN = 1398;
  let before: { tess: string[]; mara: string[] };

  /** Every row of one person's Want to watch, every column, as text. */
  async function everySavedRowOf(person: string): Promise<string[]> {
    const rows = await sql<{ row: string }>("select to_jsonb(saved_films)::text as row from saved_films where user_id = $1 order by film_id", [person]);
    return rows.map(({ row }) => row);
  }

  /** The page as it is after a load, with Want to watch read from the account. The browser's own list is never made. */
  async function openWithAccount(kept: Pick<ImportStores, "lists" | "trail"> = browser): Promise<ImportStores & { saved: SavedStore }> {
    const neverMade = (): never => {
      throw new Error("The browser's own Want to watch must never be made where the account keeps it.");
    };
    const saved = createMySaved(true, savedAccount, neverMade, NO_TABS, null);
    saved.subscribe(() => {});
    await saved.ready();
    return openPage({ ...kept, saved }) as Promise<ImportStores & { saved: SavedStore }>;
  }

  it("puts the watchlist's films in the account, beside what was saved there already", async () => {
    test.signedInAs = TESS;
    server.reset();
    await sql("insert into saved_films (user_id, film_id) select $1, id from films where tmdb_id = $2", [MARA, OWN]);
    const stores = await openWithAccount();
    // Tess saves one film herself, as the button does.
    stores.saved.write([{ filmId: `tmdb-${OWN}`, tmdbId: OWN, title: "A Quiet Orbit", inCatalogue: true, savedAt: "2026-11-30T20:00:00.000Z" }]);
    expect(await stores.saved.outcome()).toEqual({ kept: true });
    before = { tess: await everySavedRowOf(TESS), mara: await everySavedRowOf(MARA) };
    expect(before.tess).toHaveLength(1);
    server.reset();

    const summary = keepImport(stores, choice(), importId);
    expect(summary.want).toMatchObject({ added: WANTED, alreadySaved: 0 });
    expect(await stores.saved.outcome()).toEqual({ kept: true });
    await stores.logs.outcome();

    // One request for all of them, and the rows are hers.
    expect(server.savedWrites.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /batch"]);
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    expect(await everySavedRowOf(MARA)).toEqual(before.mara);
    // What shows is what the database saved: each film as its row has it.
    const shown = stores.saved.read();
    expect(shown).toHaveLength(WANTED + 1);
    expect(shown.filter((film) => film.tmdbId! >= FIRST_TMDB_ID).every((film) => film.inCatalogue && film.filmId === `tmdb-${film.tmdbId}`)).toBe(true);
  });

  it("is all there after a reload, and the same file again adds nothing", async () => {
    const stores = await openWithAccount();
    expect(stores.saved.read()).toHaveLength(WANTED + 1);
    server.reset();

    const summary = keepImport(stores, choice(), "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
    expect(summary.want).toMatchObject({ added: 0, alreadySaved: WANTED });
    await stores.logs.outcome();
    expect(server.savedWrites).toEqual([]);
  });

  it("is not called undone when the account did not take the films off, and keeps its record", async () => {
    const stores = await openWithAccount();
    server.reset();
    server.onSavedWrite = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });

    expect(await undoImport(stores, importId, TESS)).toBe("not-finished");
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    // Read again from the account, so the films are back on screen, and the import can be undone again.
    expect(stores.saved.read()).toHaveLength(WANTED + 1);
    expect(stores.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
  });

  it("undo takes exactly the import's films out: what Tess saved herself stays, and so does Mara's", async () => {
    const stores = await openWithAccount();
    server.reset();

    expect(await undoImport(stores, importId, TESS)).toBe("undone");
    // One request, which names the import's films and no other.
    expect(server.savedWrites.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /batch"]);
    const sent = server.savedWrites[0].body as { add: unknown[]; remove: number[] };
    expect(sent.add).toEqual([]);
    expect([...sent.remove].sort()).toEqual(Array.from({ length: WANTED }, (_, n) => FIRST_TMDB_ID + FILMS_LOGGED + n));
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);
    expect(await everySavedRowOf(MARA)).toEqual(before.mara);
    expect(stores.saved.read().map((film) => film.tmdbId)).toEqual([OWN]);
    expect(stores.trail.read().imports).toEqual([]);
  });

  it("does not start an undo when Want to watch could not be read", async () => {
    const stores = await openWithAccount();
    server.reset();
    keepImport(stores, choice(), importId);
    expect(await stores.saved.outcome()).toEqual({ kept: true });
    await stores.logs.outcome();

    // The next page cannot read Want to watch. An empty list there must not be taken for "the import added nothing".
    const getSavedFails = vi.spyOn(savedAccount, "load").mockResolvedValue("failed");
    const failed = createMySaved(true, savedAccount, undefined, NO_TABS, null);
    failed.subscribe(() => {});
    await failed.ready().catch(() => {});
    const page = await openPage({ ...browser, saved: failed });
    expect(await undoImport(page, importId, TESS)).toBe("not-started");
    expect(page.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    getSavedFails.mockRestore();

    expect(await undoImport(await openWithAccount(), importId, TESS)).toBe("undone");
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);
  });

  /** Another browser signed in to the same account, such as her phone: it kept nothing, so it has no note of any import. */
  const anotherBrowser = () => openWithAccount({ lists: inMemory(NO_LISTS), trail: inMemory(NO_TRAIL) });

  it("is undone from a browser that did not run it: its logs and its films for Want to watch go, and what Tess saved herself stays (#358)", async () => {
    const logsBefore = await everyRowOf(TESS);
    const laptop = await openWithAccount();
    keepImport(laptop, choice(), importId);
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    await laptop.logs.outcome();
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);

    const phone = await anotherBrowser();
    expect(phone.trail.read()).toEqual(NO_TRAIL);
    expect(latestWholeImport({ logs: phone.logs.read(), saved: phone.saved.read(), lists: phone.lists.read(), trail: phone.trail.read() })).toMatchObject({
      importId,
      films: FILMS_LOGGED,
      want: WANTED,
      elsewhere: true,
    });
    server.reset();

    expect(await undoImport(phone, importId, TESS)).toBe("undone");
    // The films the import saved are named one by one, and the film she saved herself is not among them.
    const sent = server.savedWrites[0].body as { remove: number[] };
    expect([...sent.remove].sort()).toEqual(Array.from({ length: WANTED }, (_, n) => FIRST_TMDB_ID + FILMS_LOGGED + n));
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);
    expect(await everyRowOf(TESS)).toEqual(logsBefore);
    expect(await everySavedRowOf(MARA)).toEqual(before.mara);
    expect(phone.trail.read().imports).toEqual([]);
  });

  it("an undo from another browser that stopped after the logs can be run again there, and then takes the films too", async () => {
    const laptop = await openWithAccount();
    keepImport(laptop, choice(), importId);
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    await laptop.logs.outcome();

    const phone = await anotherBrowser();
    server.reset();
    server.onSavedWrite = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });
    expect(await undoImport(phone, importId, TESS)).toBe("not-finished");
    // The logs are gone, and they were what showed the import. Its note in this browser still says which films were its.
    expect(phone.logs.read().some((log) => log.importId === importId)).toBe(false);
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    expect(phone.trail.read().imports).toMatchObject([{ importId, elsewhere: true }]);

    server.reset();
    expect(await undoImport(phone, importId, TESS)).toBe("undone");
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);
    // The laptop's own note has nothing left to take back: what is offered there now is the import from long before.
    const again = await openWithAccount();
    expect(latestWholeImport({ logs: again.logs.read(), saved: again.saved.read(), lists: again.lists.read(), trail: again.trail.read() })?.importId).toBe(EARLIER_IMPORT);
  });

  it("leaves a log she changed after the import, from the browser that ran it and from another", async () => {
    const logsBefore = await logCount(TESS);
    const laptop = await openWithAccount();
    keepImport(laptop, choice(), importId);
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    await laptop.logs.outcome();
    // She writes about one of the films afterwards, as the log window does.
    const [hers, another] = laptop.logs.read().filter((log) => log.importId === importId);
    laptop.logs.write(laptop.logs.read().map((log) => (log.id === hers.id ? { ...log, text: "Better than I had it down as." } : log)));
    expect(await laptop.logs.kept()).toBe(true);
    // The page she changed it on knows at once, without a reload: the account's answer carries the mark.
    expect(laptop.logs.read().find((log) => log.id === hers.id)).toMatchObject({ edited: true });

    const phone = await anotherBrowser();
    expect(phone.logs.read().find((log) => log.id === hers.id)).toMatchObject({ edited: true, text: "Better than I had it down as." });
    expect(phone.logs.read().find((log) => log.id === another.id)).not.toHaveProperty("edited");
    expect(await undoImport(phone, importId, TESS)).toBe("undone");
    expect(await sql("select id::text, review from logs where import_id = $1", [importId])).toEqual([{ id: hers.id, review: "Better than I had it down as." }]);
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);

    // The browser that ran the import leaves it too, and has nothing more to undo.
    const back = await openWithAccount();
    expect(latestWholeImport({ logs: back.logs.read(), saved: back.saved.read(), lists: back.lists.read(), trail: back.trail.read() })?.importId).toBe(EARLIER_IMPORT);
    expect(await undoImport(back, importId, TESS)).toBe("undone");
    expect(await logCount(TESS)).toBe(logsBefore + 1);
  });
});
