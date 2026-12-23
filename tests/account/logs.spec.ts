import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";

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

/** What this browser kept under the logs' own key, read the way lib/logs/store.ts keeps it. */
function logsInThisBrowser(): Promise<unknown> {
  return new Promise((resolve) => {
    const request = indexedDB.open("my-logs", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("logs");
    request.onsuccess = () => {
      const database = request.result;
      const read = database.transaction("logs").objectStore("logs").get("all");
      read.onsuccess = () => {
        database.close();
        resolve(read.result);
      };
    };
  });
}

test("a logged film is there after a reload, and in a second browser", async ({ page, browser }) => {
  const film = await addFilm(910001, "A Quiet Orbit");
  await join(page, "ines@example.com", film);

  await fillInLog(page, "Slow, and right to be.");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  // The film's own page shows the rating behind the window.
  await expect(page.getByRole("heading", { name: "Your rating" })).toBeVisible();

  await page.goto("/profile");
  await expect(yourLog(page).getByRole("heading", { name: "A Quiet Orbit" })).toBeVisible();
  await page.reload();
  await expect(yourLog(page).getByRole("heading", { name: "A Quiet Orbit" })).toBeVisible();
  await expect(page.getByText("Your log and profile are kept in your account.")).toBeVisible();

  // The review is the text that was typed, on its own screen.
  await yourLog(page).getByRole("link", { name: /Reviewed/ }).click();
  await expect(page.getByText("Slow, and right to be.")).toBeVisible();

  // Another browser that has never seen this person.
  const elsewhere = await (await browser.newContext()).newPage();
  await signIn(elsewhere, "ines@example.com", "/profile");
  await expect(yourLog(elsewhere).getByRole("heading", { name: "A Quiet Orbit" })).toBeVisible();
  // The database holds one log, as this person's.
  expect(await sql`select review from logs where film_id = (select id from films where tmdb_id = 910001)`).toEqual([{ review: "Slow, and right to be." }]);
});

test("the log this browser kept before is never opened, shown, copied or deleted", async ({ page, context }) => {
  const film = await addFilm(910002, "Halogen");
  // Somebody logged a film in this browser before accounts kept logs. It may not be this person.
  await page.goto("/join");
  const kept = [{ id: "from-before", film: { filmId: "tmdb-555", tmdbId: 555, title: "Somebody Else’s Film", year: 2001 }, watchedOn: "2026-01-02", rating: 5, text: "", loggedAt: "2026-01-02T10:00:00.000Z" }];
  await page.evaluate((logs) => {
    return new Promise<void>((resolve) => {
      const request = indexedDB.open("my-logs", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("logs");
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("logs", "readwrite");
        transaction.objectStore("logs").put(logs, "all");
        transaction.oncomplete = () => {
          database.close();
          resolve();
        };
      };
    });
  }, kept);
  // And an import from longer ago left films under the older key.
  const olderImport = JSON.stringify([{ tmdbId: 556, title: "An Older Import", year: 1999, rating: 4 }]);
  await page.evaluate((films) => localStorage.setItem("imported-films:v1", films), olderImport);

  const opened = await watchIndexedDb(context);
  await join(page, "jonas@example.com", film);
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();

  // Every screen that draws logs: the film, the profile, a review, the import screen, home.
  for (const path of ["/profile", "/import", "/", "/films", film]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Log a film" })).toBeVisible();
    if (path === "/profile") await expect(yourLog(page).getByRole("heading", { name: "Halogen" })).toBeVisible();
    await expect(page.getByText("Somebody Else’s Film")).toHaveCount(0);
    await expect(page.getByText("An Older Import")).toHaveCount(0);
  }
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your rating" })).toBeVisible();

  expect(opened).not.toContain("my-logs");
  // What the browser kept is exactly as it was. Looking opens the database, so it comes after the check above.
  expect(await page.evaluate(() => localStorage.getItem("imported-films:v1"))).toBe(olderImport);
  expect(await page.evaluate(logsInThisBrowser)).toEqual(kept);
  // And none of it reached the account.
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
  await page.getByRole("button", { name: "Add details" }).click();
  await page.getByLabel("Where").fill("Prism Cinema");
  await save(page);

  // Still the form, with everything as the person left it, and the reason.
  const window = page.getByRole("dialog");
  await expect(window.getByRole("alert")).toHaveText(refused);
  await expect(window.getByRole("heading", { name: "Pears in Winter" })).toBeVisible();
  await expect(window.getByRole("radio", { name: "4 stars" })).toBeChecked();
  await expect(window.getByLabel("Your review")).toHaveValue("The last shot earns the whole film.");
  await expect(window.getByLabel("Where")).toHaveValue("Prism Cinema");
  // Nothing claims it is logged: not the page behind the window, and not the database.
  await expect(page.getByRole("heading", { name: "Your rating" })).toHaveCount(0);
  expect(await sql`select count(*)::int as logs from logs where film_id = (select id from films where tmdb_id = 910003)`).toEqual([{ logs: 0 }]);

  // A reload loses nothing either: the unfinished log comes back.
  await page.reload();
  await page.getByRole("button", { name: "Log this film" }).click();
  await expect(window.getByLabel("Your review")).toHaveValue("The last shot earns the whole film.");
  await expect(window.getByRole("radio", { name: "4 stars" })).toBeChecked();

  // The same press works once the server answers.
  await page.unroute("**/api/v1/me/logs");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  expect(await sql`select review, place from logs where film_id = (select id from films where tmdb_id = 910003)`).toEqual([
    { review: "The last shot earns the whole film.", place: "Prism Cinema" },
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
  await page.goto("/profile");
  await expect(yourLog(page).getByText("Your log didn’t load.")).toBeVisible();
  await expect(page.getByText("Nothing logged yet")).toHaveCount(0);
  await expect(page.getByText(/logged,/)).toHaveCount(0);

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
  await page.goto("/profile");
  await expect(yourLog(page).getByRole("heading", { name: "Salt Road" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  await join(page, "omar@example.com", "/profile");
  await expect(page.getByText("@omar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit profile" })).toBeVisible();
  await expect(yourLog(page).getByRole("heading", { name: "Salt Road" })).toHaveCount(0);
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
  await page.goto("/profile");
  await yourLog(page).getByRole("link", { name: /Reviewed/ }).click();
  await expect(page.getByText("On reflection, no.")).toBeVisible();
});

test("a tab forgets one person's log when another person signs in from a second tab", async ({ page, context }) => {
  const film = await addFilm(910008, "Night Ferry");
  await join(page, "quinn@example.com", film);
  await fillInLog(page, "");
  await save(page);
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await page.goto("/profile");
  await expect(yourLog(page).getByRole("heading", { name: "Night Ferry" })).toBeVisible();

  // In a second tab of the same browser, the first person signs out and another signs in.
  const second = await context.newPage();
  await second.goto("/profile");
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
