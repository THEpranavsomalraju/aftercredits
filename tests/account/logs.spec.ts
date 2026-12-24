import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.15" } });

// A person's logs where they are kept in the account, with accounts and a database. See playwright.account.config.ts.
// Every test uses people and films of its own, because they share one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/**
 * Puts a made-up film in the database, as if somebody had opened it before. This copy of the site has no TMDB
 * token, so it cannot fetch a film, and a log can only point at a film the database has.
 */
async function addFilm(tmdbId: number, title: string): Promise<string> {
  await sql`insert into films (tmdb_id, title, year) values (${tmdbId}, ${title}, 2019) on conflict (tmdb_id) do nothing`;
  return `/films/tmdb-${tmdbId}`;
}

async function signIn(page: Page, email: string, path: string) {
  // A signed-out person who opens a page is sent to /join, which remembers it.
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

/** Opens the log window on a film's page and fills it in. */
async function fillInLog(page: Page, review: string) {
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByLabel("Your review").fill(review);
}

const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true }).click();
const yourLog = (page: Page) => page.getByRole("region", { name: "Your log" });

type Touch = { what: string; path: string };

/**
 * Records everything a page does to the logs this browser stored: each time it opens their database, each transaction
 * with its mode, each read, write and delete, and each write to the old import's key. From before the first script,
 * on every page of the context. What the test's own helpers below do is left out.
 */
async function watchBrowser(context: BrowserContext): Promise<Touch[]> {
  const touched: Touch[] = [];
  await context.exposeBinding("browserTouched", (source, what: string) => void touched.push({ what, path: new URL(source.page.url()).pathname }));
  await context.addInitScript(() => {
    const page = window as unknown as { browserTouched: (what: string) => Promise<void>; testIsLooking?: boolean };
    const tell = (what: string) => {
      if (!page.testIsLooking) void page.browserTouched(what);
    };
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...rest) {
      // The site keeps other things in IndexedDB (a file held across sign-in). Only the logs' database is watched.
      if (name === "my-logs") tell(`open ${name}`);
      return open.call(this, name, ...rest);
    };
    const deleteDatabase = IDBFactory.prototype.deleteDatabase;
    IDBFactory.prototype.deleteDatabase = function (name, ...rest) {
      tell(`delete database ${name}`);
      return deleteDatabase.call(this, name, ...rest);
    };
    const transaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (stores, mode, ...rest) {
      if (this.name === "my-logs") tell(`transaction ${mode ?? "readonly"}`);
      return transaction.call(this, stores, mode, ...rest);
    };
    for (const name of ["get", "getAll", "getAllKeys", "openCursor", "put", "add", "delete", "clear"] as const) {
      const real = IDBObjectStore.prototype[name] as (...given: unknown[]) => unknown;
      (IDBObjectStore.prototype[name] as unknown) = function (this: IDBObjectStore, ...given: unknown[]) {
        if (this.transaction.db.name === "my-logs") tell(name);
        return real.apply(this, given);
      };
    }
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "imported-films:v1") tell("write old import");
      return setItem.call(this, key, value);
    };
    const removeItem = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (key === "imported-films:v1") tell("write old import");
      return removeItem.call(this, key);
    };
  });
  return touched;
}

/** Keeps logs in this browser the way lib/logs/store.ts kept them before accounts did. */
async function plant(page: Page, logs: unknown[]) {
  await page.evaluate((kept) => {
    (window as unknown as { testIsLooking?: boolean }).testIsLooking = true;
    return new Promise<void>((resolve) => {
      const request = indexedDB.open("my-logs", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("logs");
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("logs", "readwrite");
        transaction.objectStore("logs").put(kept, "all");
        transaction.oncomplete = () => {
          database.close();
          (window as unknown as { testIsLooking?: boolean }).testIsLooking = false;
          resolve();
        };
      };
    });
  }, logs);
}

/** What this browser kept under the logs' own key, read the way lib/logs/store.ts keeps it. */
function logsInThisBrowser(): Promise<unknown> {
  const page = window as unknown as { testIsLooking?: boolean };
  page.testIsLooking = true;
  return new Promise((resolve) => {
    const request = indexedDB.open("my-logs", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("logs");
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction("logs").objectStore("logs").get("all");
      read.onsuccess = () => {
        database.close();
        page.testIsLooking = false;
        resolve(read.result);
      };
    };
  });
}

/** The whole log, and the Account screen, which has the card about logs this browser holds from before. Each is beside the profile's side column, at its own address. */
const LOG = "/profile/log";
const ACCOUNT = "/profile/account";

/** Looks for a film in the whole log, in a tab of its own, so the page under test stays as it is. */
async function logHas(page: Page, title: string) {
  const tab = await page.context().newPage();
  await tab.goto(LOG);
  await expect(yourLog(tab).getByRole("heading", { name: title }).first()).toBeVisible();
  await tab.close();
}

/** The same, for a log with nothing in it. */
async function logIsEmpty(page: Page) {
  const tab = await page.context().newPage();
  await tab.goto(LOG);
  await expect(yourLog(tab).getByText("Nothing logged yet")).toBeVisible();
  await tab.close();
}

/** The card about logs this browser holds from before. */
const leftHere = (page: Page) => page.getByRole("region", { name: "Logs in this browser" });
/** The line that shows once the server has said where the log is kept. The card, when there is one, is drawn by then. */
const logIsRead = (page: Page) => expect(page.getByText("Your log, profile, Want to watch and lists are kept in your account.")).toBeVisible();
/** The requests that write logs to the account in one go: what a move sends. */
function watchBatches(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/me/logs/batch")) sent.push(request.postData() ?? "");
  });
  return sent;
}
const logsOf = (username: string) => sql`select count(*)::int as logs from logs where user_id = (select id from profiles where username = ${username})`;

test("a logged film is there after a reload, and in a second browser", async ({ page, browser }) => {
  const film = await addFilm(910001, "A Quiet Orbit");
  await join(page, "ines@example.com", film);

  await fillInLog(page, "Slow, and right to be.");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  // The film's own page shows the rating behind the window.
  await expect(page.getByRole("heading", { name: "Your rating" })).toBeVisible();

  await page.goto(ACCOUNT);
  await expect(page.getByText("Your log, profile, Want to watch and lists are kept in your account.")).toBeVisible();
  // The profile leads with it, and the whole log has it.
  await page.goto("/profile");
  await expect(page.getByRole("region", { name: "Recently watched" }).getByText("A Quiet Orbit").first()).toBeVisible();
  await page.goto(LOG);
  await expect(yourLog(page).getByRole("heading", { name: "A Quiet Orbit" })).toBeVisible();
  await page.reload();
  await expect(yourLog(page).getByRole("heading", { name: "A Quiet Orbit" })).toBeVisible();

  // The review is the text that was typed, on its own screen.
  await yourLog(page).getByRole("link", { name: /Reviewed/ }).click();
  await expect(page.getByText("Slow, and right to be.")).toBeVisible();

  // Another browser that has never seen this person.
  const elsewhere = await (await browser.newContext()).newPage();
  await signIn(elsewhere, "ines@example.com", LOG);
  await expect(yourLog(elsewhere).getByRole("heading", { name: "A Quiet Orbit" })).toBeVisible();
  // The database holds one log, as this person's.
  expect(await sql`select review from logs where film_id = (select id from films where tmdb_id = 910001)`).toEqual([{ review: "Slow, and right to be." }]);
});

test("the log this browser kept before is counted, and never shown, copied or deleted", async ({ page, context }) => {
  const film = await addFilm(910002, "Halogen");
  // Somebody logged a film in this browser before accounts kept logs. It may not be this person.
  await page.goto("/join");
  const kept = [{ id: "from-before", film: { filmId: "tmdb-555", tmdbId: 555, title: "Somebody Else’s Film", year: 2001 }, watchedOn: "2026-01-02", rating: 5, text: "", loggedAt: "2026-01-02T10:00:00.000Z" }];
  await plant(page, kept);
  // And an import from longer ago left films under the older key.
  const olderImport = JSON.stringify([{ tmdbId: 556, title: "An Older Import", year: 1999, rating: 4, importId: "an-old-import", importedAt: "2025-02-03T10:00:00.000Z" }]);
  await page.evaluate((films) => localStorage.setItem("imported-films:v1", films), olderImport);

  const touched = await watchBrowser(context);
  const batches = watchBatches(page);
  await join(page, "jonas@example.com", film);
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();

  // Every screen that draws logs: the film, the profile and its screens, a review, the import screen, home.
  for (const path of ["/profile", LOG, ACCOUNT, "/import", "/", "/films", film]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Log a film" })).toBeVisible();
    if (path === LOG) await expect(yourLog(page).getByRole("heading", { name: "Halogen" })).toBeVisible();
    // The Account screen and the import screen say how many there are and the newest day one was watched. Nothing else.
    if (path === ACCOUNT || path === "/import") {
      await expect(leftHere(page)).toContainText("This browser holds 2\u00a0logs from before accounts kept them. The newest was watched on 2 January 2026.");
      expect(await leftHere(page).innerText()).not.toMatch(/Somebody|Older|★|5 stars|1999|2001/);
    }
    await expect(page.getByText("Somebody Else’s Film")).toHaveCount(0);
    await expect(page.getByText("An Older Import")).toHaveCount(0);
  }
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your rating" })).toBeVisible();

  // Only the two screens with the card opened the browser's log, each time for one read, and nothing was written.
  expect(new Set(touched.filter(({ what }) => what === "open my-logs").map(({ path }) => path))).toEqual(new Set([ACCOUNT, "/import"]));
  expect(new Set(touched.map(({ what }) => what))).toEqual(new Set(["open my-logs", "transaction readonly", "get"]));
  expect(touched.filter(({ what }) => what === "get")).toHaveLength(2);
  // What the browser kept is exactly as it was.
  expect(await page.evaluate(() => localStorage.getItem("imported-films:v1"))).toBe(olderImport);
  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);
  // And none of it reached the account.
  expect(batches).toEqual([]);
  expect(await sql`select count(*)::int as logs from logs where film_id in (select id from films where tmdb_id in (555, 556))`).toEqual([{ logs: 0 }]);
});

test("a save the server refuses keeps the form as it was, says so, and can be tried again", async ({ page }) => {
  const film = await addFilm(910003, "Pears in Winter");
  await join(page, "kofi@example.com", film);

  const refused = "The site didn’t answer. Nothing was changed. Try again.";
  await page.route("**/api/v1/me/logs", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: refused } }) : route.fallback(),
  );
  await fillInLog(page, "The last shot earns the whole film.");
  await page.getByLabel("Where and how you watched it").fill("at Prism Cinema with Maya");
  await save(page);

  // Still the form, with everything as the person left it, and the reason.
  const window = page.getByRole("dialog");
  await expect(window.getByRole("alert")).toHaveText(refused);
  await expect(window.getByRole("heading", { name: "Pears in Winter" })).toBeVisible();
  await expect(window.getByRole("radio", { name: "4 stars" })).toBeChecked();
  await expect(window.getByLabel("Your review")).toHaveValue("The last shot earns the whole film.");
  await expect(window.getByLabel("Where and how you watched it")).toHaveValue("at Prism Cinema with Maya");
  // Nothing claims it is logged: not the page behind the window, and not the database.
  await expect(page.getByRole("heading", { name: "Your rating" })).toHaveCount(0);
  expect(await sql`select count(*)::int as logs from logs where film_id = (select id from films where tmdb_id = 910003)`).toEqual([{ logs: 0 }]);

  // A reload loses nothing either: the unfinished log comes back.
  await page.reload();
  await page.getByRole("button", { name: "Log this film" }).click();
  await expect(window.getByLabel("Your review")).toHaveValue("The last shot earns the whole film.");
  await expect(window.getByLabel("Where and how you watched it")).toHaveValue("at Prism Cinema with Maya");
  await expect(window.getByRole("radio", { name: "4 stars" })).toBeChecked();

  // The same press works once the server answers.
  await page.unroute("**/api/v1/me/logs");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  // The line is kept as written, and the server sorted it into the columns.
  expect(
    await sql`select review, details_line, how_watched, place, watched_with from logs where film_id = (select id from films where tmdb_id = 910003)`,
  ).toEqual([
    {
      review: "The last shot earns the whole film.",
      details_line: "at Prism Cinema with Maya",
      how_watched: "cinema",
      place: "Prism Cinema",
      watched_with: "Maya",
    },
  ]);
});

test("the details line is saved as written, sorted by the server, and what was moved by hand is kept", async ({ page }) => {
  const film = await addFilm(910021, "Glass Harbour");
  await join(page, "zdenka@example.com", film);

  await page.getByRole("button", { name: "Log this film" }).click();
  const window = page.getByRole("dialog");
  await window.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await window.getByLabel("Where and how you watched it").fill("Netflix, Sam’s place with my dad again");
  // Leaving the line shows what was understood. "Sam’s place" has no "at", so it is a note until it is moved.
  await window.getByLabel("Your review").fill("Long, and worth it.");
  await window.getByRole("button", { name: "Sam’s place, version note. Change" }).click();
  await window.getByRole("menuitemradio", { name: "Where" }).click();
  await expect(window.getByRole("button", { name: "at Sam’s place. Change" })).toBeVisible();
  await window.getByRole("checkbox", { name: "Mark as spoiler" }).check();
  await save(page);

  await expect(window.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await expect(window.getByText("Netflix; Sam’s place; With my dad; Rewatch")).toBeVisible();
  expect(
    await sql`select details_line, how_watched, cut, version_note, place, watched_with, rewatch, spoilers from logs where film_id = (select id from films where tmdb_id = 910021)`,
  ).toEqual([
    {
      details_line: "Netflix, Sam’s place with my dad again",
      how_watched: null,
      cut: null,
      version_note: "Netflix",
      place: "Sam’s place",
      watched_with: "my dad",
      rewatch: true,
      spoilers: true,
    },
  ]);
});

test("a save that gets no answer is sent again with the same id, and is saved once", async ({ page }) => {
  const film = await addFilm(910004, "Low Tide");
  await join(page, "lena@example.com", film);

  // The first try reaches the server, and its answer is lost on the way back.
  let tries = 0;
  await page.route("**/api/v1/me/logs", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    tries++;
    if (tries > 1) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  expect(tries).toBe(2);
  expect(await sql`select count(*)::int as logs from logs where film_id = (select id from films where tmdb_id = 910004)`).toEqual([{ logs: 1 }]);
});

test("a log that could not be read says so, never shows an empty log, and can be tried again", async ({ page }) => {
  const film = await addFilm(910005, "The Long Field");
  await join(page, "mirek@example.com", film);
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();

  await page.route("**/api/v1/me/logs", (route) => route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } }));
  // The profile says so where the years would be, and counts nothing.
  await page.goto("/profile");
  await expect(yourLog(page).getByText("Your log didn’t load.")).toBeVisible();
  await expect(page.getByText("Nothing logged yet")).toHaveCount(0);
  await expect(page.getByText(/logged,/)).toHaveCount(0);
  // So does the whole log.
  await page.goto(LOG);
  await expect(yourLog(page).getByText("Your log didn’t load.")).toBeVisible();
  await expect(page.getByText("Nothing logged yet")).toHaveCount(0);

  await page.unroute("**/api/v1/me/logs");
  await yourLog(page).getByRole("button", { name: "Try again" }).click();
  await expect(yourLog(page).getByRole("heading", { name: "The Long Field" })).toBeVisible();
});

test("two people on one browser never see each other's log", async ({ page }) => {
  const film = await addFilm(910006, "Salt Road");
  await join(page, "nadia@example.com", film);
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await page.goto(LOG);
  await expect(yourLog(page).getByRole("heading", { name: "Salt Road" })).toBeVisible();
  await page.goto(ACCOUNT);
  await page.getByRole("button", { name: "Sign out" }).click();

  await join(page, "omar@example.com", LOG);
  await expect(page.getByText("@omar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit profile" })).toBeVisible();
  await expect(yourLog(page).getByText("Nothing logged yet")).toBeVisible();
  await expect(page.getByText("Salt Road")).toHaveCount(0);
  await page.goto("/profile");
  await expect(yourLog(page).getByText("Nothing logged yet")).toBeVisible();
  await expect(page.getByText("Salt Road")).toHaveCount(0);
});

test("a log changed after a save whose answer was lost is saved as the form holds it", async ({ page }) => {
  const film = await addFilm(910007, "Glass Harbour");
  await join(page, "petra@example.com", film);

  // Every try reaches the server, and every answer is lost on the way back. The first try saves the log.
  await page.route("**/api/v1/me/logs", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await fillInLog(page, "First thoughts.");
  await save(page);
  const window = page.getByRole("dialog");
  await expect(window.getByRole("alert")).toHaveText("The site didn’t answer, so this may not be saved. Check your connection and try again.");
  expect(await sql`select review from logs where film_id = (select id from films where tmdb_id = 910007)`).toEqual([{ review: "First thoughts." }]);

  // The person changes the form and saves again. The account already holds a log with this id.
  await page.unroute("**/api/v1/me/logs");
  await window.getByRole("radio", { name: "2 stars" }).check({ force: true });
  await window.getByLabel("Your review").fill("On reflection, no.");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();

  // One log, and it says what the form said at the second press.
  expect(await sql`select review, rating::float as rating from logs where film_id = (select id from films where tmdb_id = 910007)`).toEqual([
    { review: "On reflection, no.", rating: 2 },
  ]);
  await page.goto(LOG);
  await yourLog(page).getByRole("link", { name: /Reviewed/ }).click();
  await expect(page.getByText("On reflection, no.")).toBeVisible();
});

test("a tab forgets one person's log when another person signs in from a second tab", async ({ page, context }) => {
  const film = await addFilm(910008, "Night Ferry");
  await join(page, "quinn@example.com", film);
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await page.goto(LOG);
  await expect(yourLog(page).getByRole("heading", { name: "Night Ferry" })).toBeVisible();

  // In a second tab of the same browser, the first person signs out and another signs in.
  const second = await context.newPage();
  await second.goto(ACCOUNT);
  await second.getByRole("button", { name: "Sign out" }).click();
  await join(second, "rosa@example.com", "/profile");
  await expect(second.getByText("@rosa")).toBeVisible();

  // The first tab was open all along. When it is looked at again, the first person's log is not on it.
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(yourLog(page).getByRole("heading", { name: "Night Ferry" })).toHaveCount(0);
  // The other person's log is read in its place, and it is empty.
  await expect(yourLog(page).getByText("Your log didn’t load.")).toHaveCount(0);
});

// The card for logs a browser holds from before accounts kept them. Section 5 of #21.

const before = (n: number, tmdbId: number, title: string, more: object = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  film: { filmId: `tmdb-${tmdbId}`, tmdbId, title, year: 2019 },
  watchedOn: "2025-11-0" + ((n % 9) + 1),
  rating: 4,
  text: "",
  loggedAt: "2025-11-10T10:00:00.000Z",
  ...more,
});

test("the card shows a count and no title, and arrives with the person’s log", async ({ page, context }) => {
  await addFilm(950001, "Paper Lanterns");
  await addFilm(950002, "The Understudy");
  await page.goto("/join");
  await plant(page, [before(1, 950001, "Paper Lanterns", { text: "Words nobody has been asked about." }), before(2, 950002, "The Understudy")]);
  const touched = await watchBrowser(context);
  const batches = watchBatches(page);
  // Notes, in the very pass of drawing that first says where the log is kept, whether the card is in it.
  await context.addInitScript(() => {
    new MutationObserver((_changes, watcher) => {
      if (!document.body.innerText.includes("kept in your account")) return;
      (window as unknown as { cardCameWithLog: boolean }).cardCameWithLog = document.querySelector('[aria-label="Logs in this browser"]') !== null;
      watcher.disconnect();
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await join(page, "sunniva@example.com", ACCOUNT);

  await expect(leftHere(page)).toHaveText(/^This browser holds 2\u00a0logs from before accounts kept them\. The newest was watched on 3 November 2025\. If they’re yours, add them to your account\./);
  await expect(leftHere(page).getByRole("button")).toHaveText(["Add them to my account", "They’re not mine"]);
  // It arrives quietly: it does not take the keyboard.
  await expect(leftHere(page)).not.toBeFocused();
  // And a machine finds nothing on it that would stop someone using it.
  const { violations } = await new AxeBuilder({ page }).include('[aria-label="Logs in this browser"]').analyze();
  expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical").map(({ id }) => id)).toEqual([]);
  // No title, rating or word of a review, on the card or anywhere on the page.
  await expect(page.getByText("Paper Lanterns")).toHaveCount(0);
  await expect(page.getByText("The Understudy")).toHaveCount(0);
  await expect(page.getByText("Words nobody has been asked about.")).toHaveCount(0);
  await logIsEmpty(page);
  // The page did not move a second time to make room for it: it was drawn in the same pass as the line it follows.
  expect(await page.evaluate(() => (window as unknown as { cardCameWithLog: boolean }).cardCameWithLog)).toBe(true);

  // One read to count, nothing written, nothing sent.
  expect(touched.map(({ what }) => what)).toEqual(["open my-logs", "transaction readonly", "get"]);
  expect(batches).toEqual([]);
  expect(await logsOf("sunniva")).toEqual([{ logs: 0 }]);
});

test("“They’re not mine” leaves the browser’s logs as they are, and the card does not return", async ({ page, context }) => {
  await addFilm(950003, "Night Bus North");
  await page.goto("/join");
  const kept = [before(3, 950003, "Night Bus North"), before(4, 950003, "Night Bus North", { watchedOn: "2025-12-24" })];
  await plant(page, kept);
  const touched = await watchBrowser(context);
  const batches = watchBatches(page);
  await join(page, "tomas@example.com", ACCOUNT);

  await leftHere(page).getByRole("button", { name: "They’re not mine" }).click();
  await expect(leftHere(page)).toHaveCount(0);
  // Nothing more was read than the count, and nothing was written, deleted or sent.
  expect(touched.map(({ what }) => what)).toEqual(["open my-logs", "transaction readonly", "get"]);
  expect(batches).toEqual([]);

  // The card does not return, here or on the import screen, and the browser's log is not even counted again.
  touched.length = 0;
  await page.reload();
  await logIsRead(page);
  await expect(leftHere(page)).toHaveCount(0);
  await page.goto("/import");
  await expect(page.getByText("Then each film’s rating")).toBeVisible();
  await expect(leftHere(page)).toHaveCount(0);
  expect(touched).toEqual([]);

  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);
  expect(await logsOf("tomas")).toEqual([{ logs: 0 }]);
});

test("“Add them” puts the logs in the account once, and the copy stays in the browser until “Delete the copy”", async ({ page, context }) => {
  await addFilm(950004, "Salt and Ember");
  await addFilm(950005, "A Borrowed Coat");
  await addFilm(950006, "Low Sun");
  await page.goto("/join");
  const kept = [
    // The words end in spaces the server trims. The account then holds the log all the same.
    before(5, 950004, "Salt and Ember", { text: "Kept to myself.  \n", unpublished: true, onlyMe: true, loggedAt: "2024-03-04T05:06:07.000Z" }),
    before(6, 950005, "A Borrowed Coat", { importId: "00000000-0000-4000-8000-00000000aaaa", rating: 2.5 }),
  ];
  await plant(page, kept);
  // A film an older import kept has no id of its own that the account can take.
  const olderImport = JSON.stringify([{ tmdbId: 950006, title: "Low Sun", rating: 3, watchedOn: "2023-07-08", importId: "an-old-import", importedAt: "2023-09-09T10:00:00.000Z" }]);
  await page.evaluate((films) => localStorage.setItem("imported-films:v1", films), olderImport);
  const touched = await watchBrowser(context);
  const batches = watchBatches(page);
  await join(page, "uma@example.com", ACCOUNT);

  const card = leftHere(page);
  await expect(card).toContainText("This browser holds 3\u00a0logs");
  expect(batches).toEqual([]);
  await card.getByRole("button", { name: "Add them to my account" }).click();
  await expect(card).toContainText("3 added to your account.");
  await expect(card).toContainText("Delete the copy in this browser?");
  // The button that was pressed is gone, and the keyboard is still on the card.
  await expect(card).toBeFocused();

  // They are the person's own logs now, each as it was: when it was logged, its privacy, its import.
  await logHas(page, "Salt and Ember");
  const saved = () => sql`
    select f.title, l.rating::float as rating, l.review, l.only_me, l.review_private, l.watched_on::text as watched_on,
      to_char(l.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS') as made, l.import_id is not null as imported
    from logs l join films f on f.id = l.film_id
    where l.user_id = (select id from profiles where username = 'uma') order by f.title`;
  const moved = [
    { title: "A Borrowed Coat", rating: 2.5, review: "", only_me: false, review_private: false, watched_on: "2025-11-07", made: "2025-11-10T10:00:00", imported: true },
    { title: "Low Sun", rating: 3, review: "", only_me: false, review_private: false, watched_on: "2023-07-08", made: "2023-09-09T10:00:00", imported: true },
    { title: "Salt and Ember", rating: 4, review: "Kept to myself.", only_me: true, review_private: true, watched_on: "2025-11-06", made: "2024-03-04T05:06:07", imported: false },
  ];
  expect(await saved()).toEqual(moved);
  expect(await sql`select id::text from logs where id = '00000000-0000-4000-8000-000000000005'`).toHaveLength(1);

  // The copy is still in this browser: it was read, and never written.
  expect(touched.some(({ what }) => ["put", "add", "delete", "clear", "write old import", "transaction readwrite", "delete database my-logs"].includes(what))).toBe(false);
  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);
  expect(await page.evaluate(() => localStorage.getItem("imported-films:v1"))).toBe(olderImport);

  // Pressed a second time, after a reload, it adds nothing more.
  await page.reload();
  await expect(card).toContainText("This browser holds 3\u00a0logs");
  batches.length = 0;
  await card.getByRole("button", { name: "Add them to my account" }).click();
  await expect(card).toContainText("3 were already there.");
  expect(batches).toEqual([]);
  expect(await saved()).toEqual(moved);
  expect(touched.some(({ what }) => ["put", "add", "delete", "clear", "write old import", "transaction readwrite"].includes(what))).toBe(false);
  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);

  // Only the second yes deletes the copy.
  await card.getByRole("button", { name: "Delete the copy" }).click();
  await expect(card).toHaveText("The copy in this browser is deleted.");
  expect(await page.evaluate(logsInThisBrowser)).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem("imported-films:v1"))).toBeNull();
  expect(await saved()).toEqual(moved);

  await page.reload();
  await logIsRead(page);
  await expect(card).toHaveCount(0);
  await logHas(page, "Low Sun");
});

test("a move that stops part of the way says how many were saved, deletes nothing, and then sends only the rest", async ({ page, context }) => {
  await addFilm(950007, "Sixty Evenings");
  await page.goto("/join");
  // More than one request's worth: sixty viewings of one film, a day apart.
  const kept = Array.from({ length: 60 }, (_, at) => before(100 + at, 950007, "Sixty Evenings", { watchedOn: new Date(Date.UTC(2025, 0, 1 + at)).toISOString().slice(0, 10) }));
  await plant(page, kept);
  const touched = await watchBrowser(context);
  await join(page, "viktor@example.com", ACCOUNT);

  // The first request is saved. The second gets no answer.
  let requests = 0;
  await page.route("**/api/v1/me/logs/batch", (route) => (++requests === 2 ? route.abort() : route.fallback()));
  const card = leftHere(page);
  await card.getByRole("button", { name: "Add them to my account" }).click();
  await expect(card.getByRole("alert")).toHaveText("50 added to your account. 10\u00a0logs didn’t save. They’re still in this browser.");
  await expect(card.getByText("Delete the copy in this browser?")).toHaveCount(0);
  await expect(card.getByRole("button")).toHaveText(["Try again"]);
  expect(await logsOf("viktor")).toEqual([{ logs: 50 }]);

  const sent = watchBatches(page);
  await card.getByRole("button", { name: "Try again" }).click();
  // All sixty were added by this card. None of them was "already there".
  await expect(card.getByRole("status")).toHaveText("60 added to your account.");
  await expect(card).toContainText("Delete the copy in this browser?");
  // Only the ten that were missing were sent.
  expect(sent).toHaveLength(1);
  expect((JSON.parse(sent[0]) as { add: unknown[] }).add).toHaveLength(10);
  expect(await logsOf("viktor")).toEqual([{ logs: 60 }]);

  // Through all of it the browser's copy was only read.
  expect(touched.some(({ what }) => ["put", "add", "delete", "clear", "transaction readwrite"].includes(what))).toBe(false);
  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);
});

test("a second person on the same browser is asked their own question, and gets none of the first person’s logs", async ({ page }) => {
  await addFilm(950008, "The Ferryman’s Year");
  await page.goto("/join");
  const kept = [before(7, 950008, "The Ferryman’s Year"), before(8, 950008, "The Ferryman’s Year", { watchedOn: "2025-12-25" })];
  await plant(page, kept);

  // The first person says the logs are theirs, and leaves the copy in the browser.
  await join(page, "wanda@example.com", ACCOUNT);
  await leftHere(page).getByRole("button", { name: "Add them to my account" }).click();
  await expect(leftHere(page)).toContainText("2 added to your account.");
  await leftHere(page).getByRole("button", { name: "Leave it" }).click();
  await expect(leftHere(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();

  // The second person is not told the logs are theirs, or that anything was added. They are asked.
  await join(page, "xavier@example.com", ACCOUNT);
  await expect(leftHere(page)).toContainText("This browser holds 2\u00a0logs from before accounts kept them.");
  await expect(leftHere(page)).toContainText("If they’re yours, add them to your account.");
  await expect(page.getByText("The Ferryman’s Year")).toHaveCount(0);
  await logIsEmpty(page);
  expect(await logsOf("xavier")).toEqual([{ logs: 0 }]);

  // Even a yes gives them none of it: the account holds each log once, as the first person's. They are told that
  // much, and nothing about the other account.
  const sent = watchBatches(page);
  await leftHere(page).getByRole("button", { name: "Add them to my account" }).click();
  await expect(leftHere(page).getByRole("status")).toHaveText("These logs are already in another account. They stay in this browser.");
  await expect(leftHere(page)).not.toContainText(/wanda|Someone/i);
  // They were sent once, under their own ids, and not again under new ones.
  expect(sent).toHaveLength(1);
  expect((JSON.parse(sent[0]) as { add: { id: string }[] }).add.map((one) => one.id)).toEqual(kept.map((one) => one.id));
  await expect(page.getByText("The Ferryman’s Year")).toHaveCount(0);
  expect(await logsOf("xavier")).toEqual([{ logs: 0 }]);
  expect(await logsOf("wanda")).toEqual([{ logs: 2 }]);
  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);

  // Nothing is asked of them again once they say so.
  await leftHere(page).getByRole("button", { name: "Don’t ask again" }).click();
  await expect(leftHere(page)).toHaveCount(0);
  await page.reload();
  await logIsRead(page);
  await expect(leftHere(page)).toHaveCount(0);

  // The first person, back again, is not asked a second time.
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, "wanda@example.com", ACCOUNT);
  await logIsRead(page);
  await logHas(page, "The Ferryman’s Year");
  await expect(leftHere(page)).toHaveCount(0);
});

test("a browser that kept no log is left without one", async ({ page, context }) => {
  const touched = await watchBrowser(context);
  await join(page, "ylva@example.com", ACCOUNT);
  await logIsRead(page);
  await expect(leftHere(page)).toHaveCount(0);
  await page.goto("/import");
  await expect(page.getByText("Then each film’s rating")).toBeVisible();

  // Counting did not make the database that opening one would have.
  expect(touched).toEqual([]);
  expect((await page.evaluate(() => indexedDB.databases())).map((database) => database.name)).not.toContain("my-logs");
});

test("a browser that cannot list its databases is still counted, and is not given a database it did not have", async ({ page, context }) => {
  // Older browsers have no indexedDB.databases(). Opening a database that is not there would make it.
  await context.addInitScript(() => {
    delete (IDBFactory.prototype as { databases?: unknown }).databases;
  });
  const touched = await watchBrowser(context);
  await join(page, "zofia@example.com", ACCOUNT);
  await logIsRead(page);
  await expect(leftHere(page)).toHaveCount(0);
  // It had to open to find out, and nothing came of it.
  expect(touched.map(({ what }) => what)).toEqual(["open my-logs"]);
  const isThere = () =>
    page.evaluate(() => {
      (window as unknown as { testIsLooking?: boolean }).testIsLooking = true;
      return new Promise<boolean>((resolve) => {
        const request = indexedDB.open("my-logs");
        let made = false;
        request.onupgradeneeded = () => {
          made = true;
          request.transaction!.abort();
        };
        request.onsuccess = () => {
          request.result.close();
          resolve(true);
        };
        request.onerror = (event) => {
          event.preventDefault();
          resolve(!made);
        };
      });
    });
  expect(await isThere()).toBe(false);

  // With a log from before, the same browser is counted.
  await plant(page, [before(9, 950009, "A Film From Before")]);
  await page.reload();
  await expect(leftHere(page)).toContainText("This browser holds 1\u00a0log from before accounts kept them.");
  await expect(leftHere(page).getByRole("button")).toHaveText(["Add it to my account", "It’s not mine"]);
});
