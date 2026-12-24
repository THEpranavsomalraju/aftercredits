import { expect, test, type BrowserContext, type Page, type Request } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.14" } });

// An import whose logs are kept in the account, in a real browser against a real database. See
// playwright.account.config.ts. Every person, film and review is made up, and each file is made here, in the test.
//
// This copy of the site has no TMDB token, so it cannot look a title up or fetch a film. The file is therefore
// our own download, whose logs name their TMDB films, and the films are put in the database first, as if somebody
// had opened each one before. A Letterboxd export of the same size, with films fetched as they are needed, is
// tested without a browser in lib/import/account-import.test.ts.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const BATCH_ROUTE = "**/api/v1/me/logs/batch";
const DIRECTORS = ["Ana Reyes", "Jun Sato", "Ines Vidal", "Tomas Brandt", "Noor Haddad"];

type MadeUpFilm = { tmdbId: number; title: string; year: number };

/**
 * `count` made-up films with TMDB ids from `firstTmdbId` on, each with a director, a release date and a runtime, as
 * a saved film has. None has a poster: a made-up one would be asked of TMDB's image server, which does not have it.
 */
async function addFilms(firstTmdbId: number, count: number, name: string): Promise<MadeUpFilm[]> {
  const films = Array.from({ length: count }, (_, n) => ({ tmdbId: firstTmdbId + n, title: `${name} ${n + 1}`, year: 1950 + (n % 70) }));
  const rows = films.map((film) => ({ tmdb_id: film.tmdbId, title: film.title, year: film.year, release_date: `${film.year}-05-25`, runtime: 80 + (film.tmdbId % 70) }));
  const made = await sql`insert into films ${sql(rows)} on conflict (tmdb_id) do nothing returning id, tmdb_id`;
  const credits = made.map((film) => ({ film_id: film.id, role: "director", position: 0, name: DIRECTORS[film.tmdb_id % DIRECTORS.length] }));
  if (credits.length > 0) await sql`insert into people_credits ${sql(credits)}`;
  return films;
}

const day = (n: number) => new Date(Date.UTC(2019, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * A made-up download of ours (halation.json): one log of each film, and a second viewing a year later of the first
 * `logs - films.length` of them. Some are rated, some reviewed, some tagged, and a few carry an id of a kind the
 * account does not use, as a log kept by an older browser does.
 */
function madeUpDownload(films: MadeUpFilm[], logs: number) {
  const entries = films.flatMap((film, n) => {
    const log = {
      title: film.title,
      year: film.year,
      tmdbId: film.tmdbId,
      watchedOn: day(n),
      ...(n % 7 !== 0 && { rating: ((n % 10) + 1) / 2 }),
      text: n % 8 === 0 ? `The second hour is the one I would keep, number ${n}.` : "",
      unpublished: n % 8 === 0,
      tags: n % 25 === 0 ? ["35mm", "with friends"] : [],
      ...(n % 100 === 0 && { id: `kept-${film.tmdbId}` }),
    };
    return n < logs - films.length ? [log, { ...log, id: undefined, watchedOn: day(n + 365), text: "", unpublished: false, rewatch: true }] : [log];
  });
  const text = JSON.stringify({ formatVersion: 1, exportedAt: "2026-12-20T10:00:00.000Z", logs: entries });
  return { name: "halation.json", mimeType: "application/json", buffer: Buffer.from(text) };
}

async function signIn(page: Page, email: string, path: string) {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Signs a new person in and gives them a username, which is the first part of their email. */
async function join(page: Page, email: string, path: string) {
  await signIn(page, email, path);
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
}

/** Logs the film whose page is open, in the log window, so the person has a log no import made. */
async function logThisFilm(page: Page) {
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
}

/** Records the name of every IndexedDB database this context opens, on every page, from before the first script. */
async function watchIndexedDb(context: BrowserContext): Promise<string[]> {
  const opened: string[] = [];
  await context.exposeBinding("databaseOpened", (_source, name: string) => void opened.push(name));
  await context.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...rest) {
      void (window as unknown as { databaseOpened: (name: string) => Promise<void> }).databaseOpened(name);
      return open.call(this, name, ...rest);
    };
  });
  return opened;
}

/** Chooses the file on the import screen and waits until its films are ready to keep. */
async function chooseFile(page: Page, file: ReturnType<typeof madeUpDownload>) {
  await page.goto("/import");
  await page.locator('input[type="file"]').setInputFiles(file);
  await expect(page.getByRole("button", { name: "Keep these films" })).toBeEnabled();
}

/** The batch requests the page sends from now on, in order. */
function batchesSent(page: Page): Request[] {
  const sent: Request[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/me/logs/batch")) sent.push(request);
  });
  return sent;
}

const logsOf = async (username: string) =>
  (await sql`select count(*)::int as logs from logs where user_id = (select id from profiles where username = ${username})`)[0].logs as number;
const importedLogsOf = async (username: string) =>
  (await sql`select count(*)::int as logs from logs where import_id is not null and user_id = (select id from profiles where username = ${username})`)[0].logs as number;

test("a made-up file of 1,000 logs is saved to the account with its progress shown, survives a reload, adds nothing the second time, and is undone exactly", async ({ page, context }) => {
  test.setTimeout(180_000);
  const films = await addFilms(920_000, 850, "Made-up film");
  const file = madeUpDownload(films, 1_000);
  const [own] = await addFilms(929_000, 1, "Her own film");

  const opened = await watchIndexedDb(context);
  await join(page, "sana@example.com", `/films/tmdb-${own.tmdbId}`);
  await logThisFilm(page);

  await chooseFile(page, file);
  // Every line the screen shows about how far it has got, as it changes.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { progressSeen: string[] }).progressSeen = seen;
    new MutationObserver(() => {
      const lines = [...document.querySelectorAll("p")].map((p) => p.textContent ?? "");
      // The count stands under "Saving to your account.", and nowhere else.
      const line = lines.includes("Saving to your account.") && lines.find((text) => /^[\d,]+ of 1,000 logs$/.test(text));
      if (line && line !== seen.at(-1)) seen.push(line);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const sent = batchesSent(page);

  const started = Date.now();
  await page.getByRole("button", { name: "Keep these films" }).click();
  await expect(page.getByText("850 films are in your log.")).toBeVisible({ timeout: 120_000 });
  const took = Date.now() - started;
  console.log(`An import of 1,000 logs of 850 films took ${(took / 1000).toFixed(1)} s in ${sent.length} requests, from the press to the last answer.`);

  await expect(page.getByText("That’s 1,000 logs: each rewatch has its own.")).toBeVisible();
  await expect(page.getByText("Your log is kept in your account.")).toBeVisible();
  expect(sent).toHaveLength(20);
  // Until the last answer the screen said it was saving, and how far it had got. The count only ever went up.
  const progress = await page.evaluate(() => (window as unknown as { progressSeen: string[] }).progressSeen);
  const counts = progress.map((line) => Number(line.split(" ")[0].replace(",", "")));
  expect(counts.length).toBeGreaterThan(1);
  expect(counts).toEqual([...counts].sort((a, b) => a - b));
  expect(counts.at(-1)).toBeLessThanOrEqual(1_000);
  expect(await importedLogsOf("sana")).toBe(1_000);
  expect(await logsOf("sana")).toBe(1_001);

  // After a reload the logs come from the account, with what the file said about each.
  await page.goto("/profile");
  await page.reload();
  await expect(page.getByText("851 films logged")).toBeVisible();
  const [reviewed] = await sql`select review, review_private, rating::float as rating, tags from logs where film_id = (select id from films where tmdb_id = 920000) and not rewatch`;
  expect(reviewed).toEqual({ review: "The second hour is the one I would keep, number 0.", review_private: true, rating: null, tags: ["35mm", "with friends"] });

  // The same file again: nothing is sent, and nothing is added.
  const before = await sql`select to_jsonb(logs)::text as row from logs where user_id = (select id from profiles where username = 'sana') order by id`;
  await chooseFile(page, file);
  const sentAgain = batchesSent(page);
  await page.getByRole("button", { name: "Keep these films" }).click();
  await expect(page.getByText("Everything in this file is here already. Nothing changed.")).toBeVisible();
  expect(sentAgain).toHaveLength(0);
  expect(await sql`select to_jsonb(logs)::text as row from logs where user_id = (select id from profiles where username = 'sana') order by id`).toEqual(before);

  // Undo, from the Account screen: it is called undone only once the server has answered, and then only that import is gone.
  await page.goto("/profile/account");
  // Each request takes a moment longer here, so the line can be read while the undo is on its way.
  await page.route(BATCH_ROUTE, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await route.fallback();
  });
  await page.getByRole("button", { name: "Undo this import" }).click();
  await page.getByRole("button", { name: "Remove them" }).click();
  // The line says it is being undone until the last answer is in, and offers no second undo meanwhile.
  await expect(page.getByText("Undoing that import.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo this import" })).toHaveCount(0);
  await expect.poll(() => importedLogsOf("sana"), { timeout: 120_000 }).toBe(0);
  await expect(page.getByText("Undoing that import.")).toHaveCount(0);
  await expect(page.getByText("1 film logged")).toBeVisible();
  expect(await logsOf("sana")).toBe(1);
  await page.goto("/profile/log");
  await expect(page.getByRole("region", { name: "Your log" }).getByRole("heading", { name: "Her own film 1" })).toBeVisible();

  // The log this browser may hold from before was never opened: not by the import, the reload or the undo.
  expect(opened).not.toContain("my-logs");
});

test("a request the server fails is reported, Try again sends only what failed, and a failed undo can be tried again", async ({ page }) => {
  test.setTimeout(120_000);
  const films = await addFilms(930_000, 120, "Another made-up film");
  const file = madeUpDownload(films, 120);
  await join(page, "teodor@example.com", "/import");

  const down = { status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } };
  // The second of the three requests fails.
  let requests = 0;
  await page.route(BATCH_ROUTE, (route) => (++requests === 2 ? route.fulfill(down) : route.fallback()));
  await chooseFile(page, file);
  await page.getByRole("button", { name: "Keep these films" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "70 of 120 logs are in your account." })).toBeVisible();
  await expect(page.getByText("50 logs aren’t saved yet.")).toBeVisible();
  // Nothing claims the whole file is in.
  await expect(page.getByText("120 films are in your log.")).toHaveCount(0);
  expect(await logsOf("teodor")).toBe(70);

  // Trying again sends the fifty that failed, and not the seventy that are saved.
  await page.unroute(BATCH_ROUTE);
  const sent = batchesSent(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("120 films are in your log.")).toBeVisible();
  await expect(page.getByText("Your log is kept in your account.")).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0].postDataJSON().add).toHaveLength(50);
  expect(await logsOf("teodor")).toBe(120);

  // An undo the server fails part of says so, and leaves the button.
  requests = 0;
  await page.route(BATCH_ROUTE, (route) => (++requests === 1 ? route.fulfill(down) : route.fallback()));
  await page.getByRole("button", { name: "Undo this import" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "The undo didn’t finish. Some of what that import added is still in your account. Try again." })).toBeVisible();
  await expect(page.getByText("That import is undone.")).toHaveCount(0);
  expect(await logsOf("teodor")).toBe(50);

  await page.unroute(BATCH_ROUTE);
  await page.getByRole("button", { name: "Undo this import" }).click();
  await expect(page.getByText("That import is undone. What it added is gone, and nothing else was touched.")).toBeVisible();
  expect(await logsOf("teodor")).toBe(0);
});

test("an undo does not start, and says so, while the account cannot be read after a failed import", async ({ page }) => {
  test.setTimeout(120_000);
  const films = await addFilms(940_000, 120, "A third made-up film");
  const file = madeUpDownload(films, 120);
  await join(page, "wilma@example.com", "/import");
  await chooseFile(page, file);

  // The second of the three requests gets no answer at all, so the third is not sent, and after it the account
  // cannot be read again: what the account holds is then not known to this page.
  const LOGS_READ = /\/api\/v1\/me\/logs(\?.*)?$/;
  let requests = 0;
  await page.route(BATCH_ROUTE, (route) => (++requests === 2 ? route.abort() : route.fallback()));
  await page.route(LOGS_READ, (route) =>
    route.request().method() === "GET" ? route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } }) : route.fallback(),
  );
  await page.getByRole("button", { name: "Keep these films" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "50 of 120 logs are in your account." })).toBeVisible();
  expect(await importedLogsOf("wilma")).toBe(50);

  // Undo, while the read still fails: nothing is removed, nothing is called undone, and the button stays.
  const sent = batchesSent(page);
  await page.getByRole("button", { name: "Undo this import" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Your log didn’t load, so nothing was undone. Try again." })).toBeVisible();
  await expect(page.getByText("That import is undone.")).toHaveCount(0);
  expect(sent).toHaveLength(0);
  expect(await importedLogsOf("wilma")).toBe(50);

  // Once the account can be read, the same button takes the fifty back.
  await page.unroute(LOGS_READ);
  await page.unroute(BATCH_ROUTE);
  await page.getByRole("button", { name: "Undo this import" }).click();
  await expect(page.getByText("That import is undone. What it added is gone, and nothing else was touched.")).toBeVisible();
  expect(await importedLogsOf("wilma")).toBe(0);
  expect(await logsOf("wilma")).toBe(0);
});
