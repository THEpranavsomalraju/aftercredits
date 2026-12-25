import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LOG_BATCH_MAX } from "@/lib/config";
import { addAccount, addFilm, testDatabase, type TestDatabase } from "@/lib/db/test-database";
import type { Store } from "@/lib/browser-store";
import { DELETE as forgetRecord, GET as askRecord, PUT as keepRecord } from "@/app/api/v1/me/imports/[id]/record/route";
import { GET as getImports } from "@/app/api/v1/me/imports/route";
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
import { createImportRecords } from "./record-account";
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
  /** The requests about an import's record, in order, each with how many batch requests had been sent before it. */
  recordRequests: [] as { method: string; importId: string; batchesBefore: number; savedWritesBefore: number }[],
  /** Called for each of those. A Response answers in place of the route. "lost" loses the request before it gets there. */
  onRecord: (() => null) as (method: string) => Response | "lost" | "hangs" | null,
  /** The routes under /api/v1/me/imports, as the browser reaches them. */
  async imports(url: string, init?: RequestInit): Promise<Response> {
    const request = new Request(`http://localhost${url}`, init);
    const importId = url.split("/")[5];
    if (importId === undefined) return (getImports as () => Promise<Response>)();
    server.recordRequests.push({ method: request.method, importId, batchesBefore: server.batches.length, savedWritesBefore: server.savedWrites.length });
    const instead = server.onRecord(request.method);
    if (instead === "lost") throw new TypeError("Failed to fetch");
    if (instead === "hangs") return new Promise<Response>(() => {});
    if (instead) return instead;
    const context = { params: Promise.resolve({ id: importId }) };
    if (request.method === "PUT") return keepRecord(request, context);
    return request.method === "DELETE" ? forgetRecord(request, context) : askRecord(request, context);
  },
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
    if (url.startsWith("/api/v1/me/imports")) return server.imports(url, init);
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
    server.recordRequests = [];
    server.onRecord = () => null;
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
    const summary = await keepImport(stores, everyFilmFound(file), importId);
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

    const summary = await keepImport(stores, everyFilmFound(file), "55555555-5555-4555-8555-555555555555");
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

    const summary = await keepImport(stores, everyFilmFound(file), "66666666-6666-4666-8666-666666666666");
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

    expect((await undoImport(stores, importId)).came).toBe("not-finished");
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

    expect((await undoImport(stores, importId)).came).toBe("undone");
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

    await keepImport(stores, choice(), "77777777-7777-4777-8777-777777777777");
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
    expect((await undoImport(stores, "77777777-7777-4777-8777-777777777777")).came).toBe("undone");
    expect(await logCount(TESS)).toBe(had);
  });

  it("does not count a request as failed when it was saved and only its answer was lost", async () => {
    const stores = await openPage(thisBrowser());
    const had = await logCount(TESS);
    server.reset();
    server.onBatch = (nth) => (nth === 1 ? "lost" : null);

    await keepImport(stores, choice(), "88888888-8888-4888-8888-888888888888");
    const outcome = await stores.logs.outcome();
    // With no answer the rest is not sent. The second request was saved all the same, so only the third is left.
    expect(server.batches).toHaveLength(2);
    expect(outcome).toMatchObject({ kept: false, notSaved: LOG_BATCH_MAX, tryAgain: true });
    expect(await logCount(TESS)).toBe(had + LOG_BATCH_MAX * 2);

    server.reset();
    expect(await sendLeftAgain(stores, outcome.left, TESS)).toMatchObject({ kept: true, notSaved: 0 });
    expect(server.batches).toHaveLength(1);
    expect(await logCount(TESS)).toBe(had + SMALL);
    expect((await undoImport(stores, "88888888-8888-4888-8888-888888888888")).came).toBe("undone");
  });

  it("names the logs trying again cannot save, by reason, and offers no second try for them", async () => {
    const stores = await openPage(thisBrowser());
    const had = await logCount(TESS);
    server.reset();
    // TMDB does not have the first three films of the file.
    const usual = server.tmdb.answer;
    server.tmdb.answer = (tmdbId) => (tmdbId < FIRST_TMDB_ID + 3 ? new Response("{}", { status: 404 }) : usual(tmdbId));
    await sql("delete from films where tmdb_id >= $1", [FIRST_TMDB_ID]);

    await keepImport(stores, choice(), "99999999-9999-4999-8999-999999999999");
    const outcome = await stores.logs.outcome();
    server.tmdb.answer = usual;
    expect(outcome).toMatchObject({ kept: false, notSaved: 3, tryAgain: false, refused: { "film-not-found": 3 } });
    expect(countChanges(outcome.left)).toBe(0);
    expect(await logCount(TESS)).toBe(had + SMALL - 3);
    expect((await undoImport(stores, "99999999-9999-4999-8999-999999999999")).came).toBe("undone");
    expect(await logCount(TESS)).toBe(had);
  });

  it("sends nothing when another person is signed in by the time it is tried again", async () => {
    const stores = await openPage(thisBrowser());
    server.reset();
    server.onBatch = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });
    await keepImport(stores, choice(), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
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

    await keepImport(stores, choice(), importId);
    const outcome = await stores.logs.outcome();
    expect(outcome).toMatchObject({ kept: false, notSaved: LOG_BATCH_MAX * 2, tryAgain: true });
    // The store holds no logs at all now, though the account holds the first request's.
    expect(stores.logs.status()).toBe("failed");
    expect(stores.logs.read()).toHaveLength(0);
    expect(await logCount(TESS)).toBe(had + LOG_BATCH_MAX);

    // "No log of this import is here" is not the account saying so. Nothing is sent, nothing is called undone, and nothing is touched.
    const before = { trail: stores.trail.read(), saved: stores.saved.read(), rows: await everyRowOf(TESS) };
    expect((await undoImport(stores, importId, TESS)).came).toBe("not-started");
    expect(stores.trail.read()).toBe(before.trail);
    expect(stores.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(stores.saved.read()).toBe(before.saved);
    expect(await everyRowOf(TESS)).toEqual(before.rows);

    // Once the account can be read, the same press undoes it.
    server.reset();
    expect((await undoImport(stores, importId, TESS)).came).toBe("undone");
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
    await keepImport(stores, choice(), importId);
    expect(await stores.logs.outcome()).toMatchObject({ kept: true });
    const tess = await everyRowOf(TESS);

    // Mara signs in on this browser. Her page holds her logs, none of which is of Tess's import.
    test.signedInAs = MARA;
    const maras = await openPage(browser);
    const mara = await everyRowOf(MARA);
    server.reset();
    expect((await undoImport(maras, importId, TESS)).came).toBe("someone-else");
    expect(server.batches).toEqual([]);
    expect(maras.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(maras.saved.read()).toHaveLength(WANTED);
    expect(await everyRowOf(MARA)).toEqual(mara);

    test.signedInAs = TESS;
    expect(await everyRowOf(TESS)).toEqual(tess);
    expect((await undoImport(await openPage(browser), importId, TESS)).came).toBe("undone");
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
    await keepImport(stores, everyFilmFound(file, 810_000), importId);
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

    const summary = await keepImport(stores, choice(), importId);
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

    const summary = await keepImport(stores, choice(), "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee");
    expect(summary.want).toMatchObject({ added: 0, alreadySaved: WANTED });
    await stores.logs.outcome();
    expect(server.savedWrites).toEqual([]);
  });

  it("is not called undone when the account did not take the films off, and keeps its record", async () => {
    const stores = await openWithAccount();
    server.reset();
    server.onSavedWrite = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });

    expect((await undoImport(stores, importId, TESS)).came).toBe("not-finished");
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    // Read again from the account, so the films are back on screen, and the import can be undone again.
    expect(stores.saved.read()).toHaveLength(WANTED + 1);
    expect(stores.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
  });

  it("undo takes exactly the import's films out: what Tess saved herself stays, and so does Mara's", async () => {
    const stores = await openWithAccount();
    server.reset();

    expect((await undoImport(stores, importId, TESS)).came).toBe("undone");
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
    await keepImport(stores, choice(), importId);
    expect(await stores.saved.outcome()).toEqual({ kept: true });
    await stores.logs.outcome();

    // The next page cannot read Want to watch. An empty list there must not be taken for "the import added nothing".
    const getSavedFails = vi.spyOn(savedAccount, "load").mockResolvedValue("failed");
    const failed = createMySaved(true, savedAccount, undefined, NO_TABS, null);
    failed.subscribe(() => {});
    await failed.ready().catch(() => {});
    const page = await openPage({ ...browser, saved: failed });
    expect((await undoImport(page, importId, TESS)).came).toBe("not-started");
    expect(page.trail.read().imports.map((record) => record.importId)).toEqual([importId]);
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    getSavedFails.mockRestore();

    expect((await undoImport(await openWithAccount(), importId, TESS)).came).toBe("undone");
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);
  });

  /** Another browser signed in to the same account, such as her phone: it kept nothing, so it has no note of any import. */
  const anotherBrowser = () => openWithAccount({ lists: inMemory(NO_LISTS), trail: inMemory(NO_TRAIL) });

  it("is undone from a browser that did not run it: its logs and its films for Want to watch go, and what Tess saved herself stays (#358)", async () => {
    const logsBefore = await everyRowOf(TESS);
    const laptop = await openWithAccount();
    await keepImport(laptop, choice(), importId);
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

    expect((await undoImport(phone, importId, TESS)).came).toBe("undone");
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
    await keepImport(laptop, choice(), importId);
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    await laptop.logs.outcome();

    const phone = await anotherBrowser();
    server.reset();
    server.onSavedWrite = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });
    expect((await undoImport(phone, importId, TESS)).came).toBe("not-finished");
    // The logs are gone, and they were what showed the import. Its note in this browser still says which films were its.
    expect(phone.logs.read().some((log) => log.importId === importId)).toBe(false);
    expect(await everySavedRowOf(TESS)).toHaveLength(WANTED + 1);
    expect(phone.trail.read().imports).toMatchObject([{ importId, elsewhere: true }]);

    server.reset();
    expect((await undoImport(phone, importId, TESS)).came).toBe("undone");
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);
    // The laptop's own note has nothing left to take back: what is offered there now is the import from long before.
    const again = await openWithAccount();
    expect(latestWholeImport({ logs: again.logs.read(), saved: again.saved.read(), lists: again.lists.read(), trail: again.trail.read() })?.importId).toBe(EARLIER_IMPORT);
  });

  it("leaves a log she changed after the import, from the browser that ran it and from another", async () => {
    const logsBefore = await logCount(TESS);
    const laptop = await openWithAccount();
    await keepImport(laptop, choice(), importId);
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
    expect((await undoImport(phone, importId, TESS)).came).toBe("undone");
    expect(await sql("select id::text, review from logs where import_id = $1", [importId])).toEqual([{ id: hers.id, review: "Better than I had it down as." }]);
    expect(await everySavedRowOf(TESS)).toEqual(before.tess);

    // The browser that ran the import leaves it too, and has nothing more to undo.
    const back = await openWithAccount();
    expect(latestWholeImport({ logs: back.logs.read(), saved: back.saved.read(), lists: back.lists.read(), trail: back.trail.read() })?.importId).toBe(EARLIER_IMPORT);
    expect((await undoImport(back, importId, TESS)).came).toBe("undone");
    expect(await logCount(TESS)).toBe(logsBefore + 1);
  });
});

// THE ACCOUNT KEEPS WHAT AN IMPORT ADDED (#358). Every test above runs with stores that have no `records`, which is
// an import made before the account kept them: those are how such an import still behaves. Here the stores reach
// the real routes under /api/v1/me/imports.
describe("an import whose record the account keeps", () => {
  const FIRST_TMDB_ID = 820_000;
  const film = (n: number): MatchedFilm => ({ tmdbId: FIRST_TMDB_ID + n, title: `A film on record ${n}`, year: 1990 + n });
  const saved = (n: number, savedAt: string) => ({ filmId: `tmdb-${film(n).tmdbId}`, tmdbId: film(n).tmdbId, title: film(n).title, inCatalogue: false, savedAt });
  let before: { logs: string[]; saved: string[]; mara: string[] };

  async function everySavedRowOf(person: string): Promise<string[]> {
    const rows = await sql<{ row: string }>("select to_jsonb(saved_films)::text as row from saved_films where user_id = $1 order by film_id", [person]);
    return rows.map(({ row }) => row);
  }
  const recordOf = async (importId: string) => (await sql<{ record: Record<string, unknown> | null }>("select record from imports where id = $1", [importId]))[0]?.record;

  /** A browser signed in as whoever is signed in, with Want to watch and the import records read from the account. It kept nothing itself. */
  async function openBrowser(): Promise<ImportStores & { saved: SavedStore; records: NonNullable<ImportStores["records"]> }> {
    const neverMade = (): never => {
      throw new Error("The browser's own Want to watch must never be made where the account keeps it.");
    };
    const wanted = createMySaved(true, savedAccount, neverMade, NO_TABS, null);
    wanted.subscribe(() => {});
    await wanted.ready();
    const records = createImportRecords();
    expect(await records.load()).toBe(true);
    return { ...(await openPage({ saved: wanted, lists: inMemory(NO_LISTS), trail: inMemory(NO_TRAIL) })), saved: wanted, records };
  }
  const latestIn = (stores: ImportStores) =>
    latestWholeImport({ logs: stores.logs.read(), saved: stores.saved.read(), lists: stores.lists.read(), trail: stores.trail.read() }, stores.records?.read());

  /** A file of films `from` to `to`, rated and with no dates, or each with a watch date. */
  function fileOf(from: number, to: number, dated: boolean): Choice {
    const films = Array.from({ length: to - from + 1 }, (_, n) => film(from + n));
    return {
      whole: {
        films: films.map((one) => ({ title: one.title, year: one.year ?? null, rating: 4, review: null })),
        diary: dated ? films.map((one, n) => ({ title: one.title, year: one.year ?? null, watchedOn: day(n), rewatch: false, rating: 4 })) : [],
        warnings: [],
        wanted: [],
        lists: [],
      },
      chosen: films,
      skipped: new Set(),
    };
  }

  /** Our own download: one log of film 20, and films 21 and 22 for Want to watch, each with the moment it was first saved. */
  const download = () => ({
    choice: {
      whole: {
        films: [{ title: film(20).title, year: film(20).year ?? null, rating: 4, review: null, known: film(20), entries: [{ id: "abababab-abab-4bab-8bab-abababababab", loggedAt: "2026-01-05T10:00:00.000Z", watchedOn: "2026-01-04", rating: 4, text: "" }] }],
        diary: [],
        warnings: [],
        wanted: [],
        lists: [],
      },
      chosen: [film(20)],
      skipped: new Set<number>(),
    } satisfies Choice,
    extras: { wantToWatch: [saved(21, "2026-03-01T10:00:00.000Z"), saved(22, "2026-03-02T10:00:00.000Z")], lists: [] },
  });

  beforeAll(async () => {
    test.signedInAs = TESS;
    server.reset();
    server.tmdb.answer = (tmdbId) => Response.json(madeUpTmdbFilm(tmdbId, { title: `A film on record ${tmdbId - FIRST_TMDB_ID}` }));
    before = { logs: await everyRowOf(TESS), saved: await everySavedRowOf(TESS), mara: await everyRowOf(MARA) };
  });

  it("sends the record before anything the import adds, and the account has all of it", async () => {
    const importId = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";
    const laptop = await openBrowser();
    server.reset();
    const { choice, extras } = download();
    await keepImport(laptop, choice, importId, { extras });
    await laptop.logs.outcome();
    expect(await laptop.saved.outcome()).toEqual({ kept: true });

    // One request for the record, answered before the first log or film was sent.
    expect(server.recordRequests).toEqual([{ method: "PUT", importId, batchesBefore: 0, savedWritesBefore: 0 }]);
    expect(server.batches.length + server.savedWrites.length).toBeGreaterThan(0);
    expect(await recordOf(importId)).toEqual(laptop.trail.read().imports[0]);
    expect(await recordOf(importId)).toMatchObject({ importId, restored: { saved: [{ filmId: `tmdb-${film(21).tmdbId}` }, { filmId: `tmdb-${film(22).tmdbId}` }] } });
    // Nobody else's.
    expect(await sql("select user_id from imports where id = $1", [importId])).toEqual([{ user_id: TESS }]);
  });

  it("is undone whole from a browser that did not run it: what our own download put back goes too, and the account forgets the record", async () => {
    const importId = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";
    expect(await everySavedRowOf(TESS)).toHaveLength(before.saved.length + 2);

    const phone = await openBrowser();
    expect(phone.trail.read()).toEqual(NO_TRAIL);
    expect(latestIn(phone)).toEqual({ importId, films: 1, want: 2, lists: 0, putBack: 0, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false });
    server.reset();

    expect(await undoImport(phone, importId, TESS)).toEqual({
      came: "undone",
      had: { importId, films: 1, want: 2, lists: 0, putBack: 0, stays: { logs: 0, filled: 0, lists: 0 }, elsewhere: false },
    });
    // It asked the account for the record first, and forgot it last.
    expect(server.recordRequests.map((one) => one.method)).toEqual(["GET", "DELETE"]);
    expect(server.recordRequests[0]).toMatchObject({ batchesBefore: 0, savedWritesBefore: 0 });
    expect(await everyRowOf(TESS)).toEqual(before.logs);
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
    // The row stays, with no record, and nothing was noted in this browser.
    expect(await sql("select user_id, record from imports where id = $1", [importId])).toEqual([{ user_id: TESS, record: null }]);
    expect(phone.trail.read()).toEqual(NO_TRAIL);
    expect(latestIn(await openBrowser())?.importId).toBe(EARLIER_IMPORT);
  });

  it("gives an import that added no log its row, so another browser can undo it", async () => {
    const importId = "c2c2c2c2-c2c2-4c2c-8c2c-c2c2c2c2c2c2";
    const laptop = await openBrowser();
    server.reset();
    // A download with nothing but two films for Want to watch.
    const { extras } = download();
    const summary = await keepImport(laptop, { whole: { films: [], diary: [], warnings: [], wanted: [], lists: [] }, chosen: [], skipped: new Set() }, importId, { extras });
    expect(summary).toMatchObject({ films: { logs: 0 }, want: { added: 2 } });
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    expect(server.batches).toEqual([]);
    expect(await sql("select user_id, status, record is not null as noted from imports where id = $1", [importId])).toEqual([{ user_id: TESS, status: "done", noted: true }]);

    // No log names the import, so only the account's record offers its undo elsewhere.
    const phone = await openBrowser();
    expect(latestIn({ ...phone, records: undefined })?.importId).toBe(EARLIER_IMPORT);
    expect(latestIn(phone)).toMatchObject({ importId, films: 0, want: 2 });
    expect((await undoImport(phone, importId, TESS)).came).toBe("undone");
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
    expect(await everyRowOf(TESS)).toEqual(before.logs);
  });

  it("puts back a watch date the import gave a log that was already there, from another browser, and leaves one she changed since", async () => {
    const [earlier, later] = ["c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3", "c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4"];
    const laptop = await openBrowser();
    // Three films with ratings and no dates, and then the same three from a file that has their dates.
    await keepImport(laptop, fileOf(1, 3, false), earlier);
    expect((await laptop.logs.outcome()).kept).toBe(true);
    const undated = await sql("select to_jsonb(logs) - 'updated_at' as row from logs where import_id = $1 order by id", [earlier]);
    expect(undated).toHaveLength(3);

    server.reset();
    const summary = await keepImport(laptop, fileOf(1, 3, true), later);
    expect(summary.films).toMatchObject({ logs: 0, updated: 3 });
    expect((await laptop.logs.outcome()).kept).toBe(true);
    expect(server.recordRequests).toMatchObject([{ method: "PUT", importId: later, batchesBefore: 0 }]);
    expect(await sql("select count(*)::int as dated from logs where import_id = $1 and watched_on is not null", [earlier])).toEqual([{ dated: 3 }]);
    // The import added no log, and still has its row and its record.
    expect(await sql("select jsonb_array_length(record->'before') as n from imports where id = $1", [later])).toEqual([{ n: 3 }]);

    // She changes the rating of one of them afterwards.
    const [hers] = laptop.logs.read().filter((log) => log.importId === earlier);
    laptop.logs.write(laptop.logs.read().map((log) => (log.id === hers.id ? { ...log, rating: 1 } : log)));
    expect(await laptop.logs.kept()).toBe(true);

    const phone = await openBrowser();
    const had = { importId: later, films: 0, want: 0, lists: 0, putBack: 2, stays: { logs: 0, filled: 1, lists: 0 }, elsewhere: false };
    expect(latestIn(phone)).toEqual(had);
    expect(await undoImport(phone, later, TESS)).toEqual({ came: "undone", had });

    // Two are exactly as they were before the second import. Hers keeps its date and her rating.
    const now = await sql<{ row: { id: string; watched_on: string | null; rating: number } }>("select to_jsonb(logs) - 'updated_at' as row from logs where import_id = $1 order by id", [earlier]);
    for (const [n, { row }] of now.entries()) {
      if (row.id === hers.id) expect(row).toMatchObject({ rating: 1, watched_on: expect.any(String) });
      else expect(row).toEqual(undated[n].row);
    }
    expect(await recordOf(later)).toBeNull();

    // These three logs are no part of the tests after this one.
    await sql("delete from logs where import_id = $1", [earlier]);
  });

  it("leaves a usable record when the import stops halfway: another browser undoes what got there", async () => {
    const importId = "c5c5c5c5-c5c5-4c5c-8c5c-c5c5c5c5c5c5";
    const laptop = await openBrowser();
    server.reset();
    // The log is saved, and then the connection goes: the films for Want to watch never reach the account.
    server.onSavedWrite = () => Response.json({ error: "The site didn’t answer. Nothing was changed. Try again." }, { status: 503 });
    const { choice, extras } = download();
    await keepImport(laptop, choice, importId, { extras });
    await laptop.logs.outcome();
    expect(await laptop.saved.outcome()).toMatchObject({ kept: false });
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
    expect(await recordOf(importId)).toMatchObject({ importId, restored: { saved: [{}, {}] } });

    // Afterwards she saves one of those two films herself, in another browser.
    server.reset();
    const phone = await openBrowser();
    phone.saved.write([...phone.saved.read(), saved(21, "2026-12-24T09:00:00.000Z")]);
    expect(await phone.saved.outcome()).toEqual({ kept: true });

    // The record names two films the import never saved. Undo takes the log, and not the film she saved.
    expect(latestIn(phone)).toMatchObject({ importId, films: 1, want: 0 });
    expect((await undoImport(phone, importId, TESS)).came).toBe("undone");
    expect(await everyRowOf(TESS)).toEqual(before.logs);
    expect(await sql("select count(*)::int as n from saved_films where user_id = $1", [TESS])).toEqual([{ n: before.saved.length + 1 }]);
    await sql("delete from saved_films where user_id = $1 and film_id in (select id from films where tmdb_id = $2)", [TESS, film(21).tmdbId]);
  });

  it("goes on with the import when the account does not take the record, and sends it again after the writes", async () => {
    const importId = "c6c6c6c6-c6c6-4c6c-8c6c-c6c6c6c6c6c6";
    const laptop = await openBrowser();
    server.reset();
    let asked = 0;
    server.onRecord = () => (asked++ === 0 ? "lost" : null);
    const { choice, extras } = download();
    await keepImport(laptop, choice, importId, { extras });
    await laptop.logs.outcome();
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    await vi.waitFor(async () => expect(await recordOf(importId)).toMatchObject({ importId }));
    expect(server.recordRequests.map((one) => one.method)).toEqual(["PUT", "PUT"]);
    // This browser has its note whatever the account said.
    expect(laptop.trail.read().imports).toMatchObject([{ importId }]);
  });

  it("does not start an undo in another browser when the account cannot say what the import added, and starts it in the browser that has its note", async () => {
    const importId = "c6c6c6c6-c6c6-4c6c-8c6c-c6c6c6c6c6c6";
    const rows = [await everyRowOf(TESS), await everySavedRowOf(TESS)];
    const phone = await openBrowser();
    server.reset();
    server.onRecord = () => "lost";
    expect(await undoImport(phone, importId, TESS)).toEqual({ came: "not-started", had: null });
    expect(server.batches).toEqual([]);
    expect(server.savedWrites).toEqual([]);
    expect([await everyRowOf(TESS), await everySavedRowOf(TESS)]).toEqual(rows);
    expect(phone.trail.read()).toEqual(NO_TRAIL);

    // The account answers again, and the same browser undoes all of it.
    server.reset();
    expect((await undoImport(phone, importId, TESS)).came).toBe("undone");
    expect(await everyRowOf(TESS)).toEqual(before.logs);
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
  });

  it("falls back to this browser's note, and then to what the account shows, for an import the account has no record of", async () => {
    const importId = "c7c7c7c7-c7c7-4c7c-8c7c-c7c7c7c7c7c7";
    const laptop = await openBrowser();
    const { choice, extras } = download();
    await keepImport(laptop, choice, importId, { extras });
    await laptop.logs.outcome();
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    // As an import made before the account kept records: its row is there, with nothing on it.
    await sql("update imports set record = null where id = $1", [importId]);

    // Another browser removes the log, says it may not be all, and leaves what the download put back.
    const phone = await openBrowser();
    server.reset();
    const elsewhere = await undoImport(phone, importId, TESS);
    expect(elsewhere).toMatchObject({ came: "undone", had: { films: 1, want: 0, elsewhere: true } });
    expect(server.recordRequests.map((one) => one.method)).toEqual(["GET"]);
    expect(await everyRowOf(TESS)).toEqual(before.logs);
    expect(await everySavedRowOf(TESS)).toHaveLength(before.saved.length + 2);

    // The browser that ran it still has its note, and takes those back. The account being unreachable for the record does not stop it.
    const back = { ...(await openBrowser()), trail: laptop.trail };
    server.reset();
    server.onRecord = () => "lost";
    expect(await undoImport(back, importId, TESS)).toMatchObject({ came: "undone", had: { films: 0, want: 2, elsewhere: false } });
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
  });

  it("never reads or forgets another person's record", async () => {
    const importId = "c8c8c8c8-c8c8-4c8c-8c8c-c8c8c8c8c8c8";
    server.reset();
    const laptop = await openBrowser();
    const { choice, extras } = download();
    await keepImport(laptop, choice, importId, { extras });
    await laptop.logs.outcome();
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    const record = await recordOf(importId);

    test.signedInAs = MARA;
    const maras = await openBrowser();
    expect(maras.records.read()).toEqual([]);
    expect(await maras.records.ask(importId)).toBe("none");
    expect(await maras.records.forget(MARA, importId)).toBe(true);
    expect((await undoImport(maras, importId, MARA)).came).toBe("undone");
    expect(await recordOf(importId)).toEqual(record);
    expect(await everyRowOf(MARA)).toEqual(before.mara);

    test.signedInAs = TESS;
    expect((await undoImport(await openBrowser(), importId, TESS)).came).toBe("undone");
    expect(await everyRowOf(TESS)).toEqual(before.logs);
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
  });

  it("does not wait for ever for the account to take the record: the import goes on, and the record follows it", async () => {
    const importId = "c9c9c9c9-c9c9-4c9c-8c9c-c9c9c9c9c9c9";
    const laptop = await openBrowser();
    server.reset();
    let asked = 0;
    server.onRecord = () => (asked++ === 0 ? "hangs" : null);
    const { extras } = download();
    await keepImport(laptop, { whole: { films: [], diary: [], warnings: [], wanted: [], lists: [] }, chosen: [], skipped: new Set() }, importId, { extras }, 20);
    expect(await laptop.saved.outcome()).toEqual({ kept: true });
    expect(await everySavedRowOf(TESS)).toHaveLength(before.saved.length + 2);
    await vi.waitFor(async () => expect(await recordOf(importId)).toMatchObject({ importId }));
    expect((await undoImport(await openBrowser(), importId, TESS)).came).toBe("undone");
    expect(await everySavedRowOf(TESS)).toEqual(before.saved);
  });
});
