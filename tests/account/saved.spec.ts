import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.20" } });

// "Want to watch" where it is kept in the account, with accounts and a database. See playwright.account.config.ts.
// Every test uses people and films of its own, because they share one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const SAVED_KEY = "want-to-watch:v1";

/**
 * Puts a made-up film in the database, as if somebody had opened it before. This copy of the site has no TMDB
 * token, so it cannot fetch a film, and a saved film can only point at a film the database has.
 */
async function addFilm(tmdbId: number, title: string): Promise<string> {
  await sql`insert into films (tmdb_id, title, year, runtime, release_date) values (${tmdbId}, ${title}, 2019, 101, '2019-05-25') on conflict (tmdb_id) do nothing`;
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

/** The TMDB ids of the films a person has under Want to watch, as the database holds them. */
async function savedBy(username: string): Promise<number[]> {
  const rows = await sql`
    select films.tmdb_id from saved_films join films on films.id = saved_films.film_id
    where saved_films.user_id = (select id from profiles where username = ${username}) order by films.tmdb_id`;
  return rows.map((row) => row.tmdb_id as number);
}

const wantToWatch = (page: Page) => page.getByRole("button", { name: "Want to watch", exact: true });
const section = (page: Page) => page.getByRole("region", { name: "Want to watch", exact: true });
/** All of Want to watch, on its own screen beside the profile's side column. The profile has a row of the newest. */
const ALL = "/profile/want-to-watch";
/** A film on that screen: each has its own way out. */
const onTheList = (page: Page, title: string) => section(page).getByRole("button", { name: `Remove ${title} from Want to watch` });

/**
 * Records every time a page reads, writes or removes the list this browser kept, or clears its storage. From
 * before the first script, on every page of the context. What the test itself does to plant and check is left out.
 */
async function watchBrowser(context: BrowserContext): Promise<string[]> {
  const touched: string[] = [];
  await context.exposeBinding("savedTouched", (source, what: string) => void touched.push(`${what} on ${new URL(source.page.url()).pathname}`));
  await context.addInitScript((key) => {
    const page = window as unknown as { savedTouched: (what: string) => Promise<void>; testIsLooking?: boolean };
    for (const name of ["getItem", "setItem", "removeItem"] as const) {
      const real = Storage.prototype[name] as (...given: string[]) => unknown;
      (Storage.prototype[name] as unknown) = function (this: Storage, ...given: string[]) {
        if (given[0] === key && !page.testIsLooking) void page.savedTouched(name);
        return real.apply(this, given);
      };
    }
    const clear = Storage.prototype.clear;
    Storage.prototype.clear = function () {
      void page.savedTouched("clear");
      return clear.call(this);
    };
  }, SAVED_KEY);
  return touched;
}

/** What this browser holds under the list's key, read without the watcher counting it. */
function keptInThisBrowser(page: Page): Promise<string | null> {
  return page.evaluate((key) => {
    const looking = window as unknown as { testIsLooking?: boolean };
    looking.testIsLooking = true;
    const kept = localStorage.getItem(key);
    looking.testIsLooking = false;
    return kept;
  }, SAVED_KEY);
}

test("a saved film is there after a reload and in a second browser, and the list this browser kept is never read, written or shown", async ({ page, context, browser }) => {
  const film = await addFilm(960001, "A Long Way Round");
  // Somebody saved a film in this browser before accounts kept the list. It may not be this person.
  await page.goto("/join");
  const kept = JSON.stringify([{ filmId: "tmdb-960099", tmdbId: 960099, title: "Somebody Else’s Film", inCatalogue: false, year: 2001, savedAt: "2026-01-02T10:00:00.000Z" }]);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SAVED_KEY, kept]);
  const touched = await watchBrowser(context);

  await join(page, "greta@example.com", film);
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "false");
  await wantToWatch(page).click();
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => savedBy("greta")).toEqual([960001]);

  await page.reload();
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "true");

  // The profile shows the one film the account holds, and nothing of what the browser kept.
  await page.goto("/profile");
  await expect(section(page).getByRole("link", { name: "A Long Way Round" })).toBeVisible();
  await expect(page.getByText("Somebody Else’s Film")).toHaveCount(0);
  // Its row links to all of it, at its own address.
  await section(page).getByRole("link", { name: /^All of Want to watch, 1\sfilm$/ }).click();
  await expect(page).toHaveURL(ALL);
  await expect(onTheList(page, "A Long Way Round")).toBeVisible();
  await expect(section(page)).toContainText("1\u00a0film");
  await expect(page.getByText("Somebody Else’s Film")).toHaveCount(0);
  await page.goto("/profile/account");
  await expect(page.getByText("Your log, profile, Want to watch and lists are kept in your account.")).toBeVisible();
  // So does the import screen, which lays a file over the list.
  await page.goto("/import");
  await expect(page.getByRole("heading", { name: "Import your films" })).toBeVisible();

  // Another browser that has never seen this person.
  const elsewhere = await (await browser.newContext()).newPage();
  await signIn(elsewhere, "greta@example.com", ALL);
  await expect(onTheList(elsewhere, "A Long Way Round")).toBeVisible();

  // Taken off there, it is gone here after a reload, and from the database.
  await onTheList(elsewhere, "A Long Way Round").click();
  await expect(section(elsewhere).getByText("Nothing here yet.")).toBeVisible();
  // With nothing on it, the profile leaves the section out (#271).
  await elsewhere.goto("/profile");
  await expect(elsewhere.getByRole("region", { name: "Lists" })).toBeVisible();
  await expect(section(elsewhere)).toHaveCount(0);
  await expect.poll(() => savedBy("greta")).toEqual([]);
  await page.goto(film);
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "false");

  // Not once did a page touch what this browser kept, and it is exactly as it was.
  expect(touched).toEqual([]);
  expect(await keptInThisBrowser(page)).toBe(kept);
});

test("a save the account refuses is taken back off the screen, and the reason is shown", async ({ page }) => {
  const film = await addFilm(960002, "The Night Ferry");
  await join(page, "hollis@example.com", film);
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "false");

  // The server refuses, a moment later, as it does for a list that is full.
  let answer: () => void = () => {};
  const asked = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/v1/me/saved/960002", async (route) => {
    await asked;
    await route.fulfill({ status: 409, json: { error: "Want to watch is full. Remove a film first." } });
  });
  await wantToWatch(page).click();
  // It shows at once, and nothing says why yet.
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("alert").filter({ hasText: "Want to watch" })).toHaveCount(0);

  answer();
  await expect(page.getByRole("alert").filter({ hasText: "Want to watch is full. Remove a film first." })).toBeVisible();
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await savedBy("hollis")).toEqual([]);

  // A request that gets no answer does not say saved either.
  await page.unroute("**/api/v1/me/saved/960002");
  await page.route("**/api/v1/me/saved/960002", (route) => route.abort());
  await wantToWatch(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The site didn’t answer, so this may not be saved." })).toBeVisible();
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "false");

  // Once the server takes it, the line goes and the film stays saved.
  await page.unroute("**/api/v1/me/saved/960002");
  await wantToWatch(page).click();
  await expect.poll(() => savedBy("hollis")).toEqual([960002]);
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("alert").filter({ hasText: "didn’t answer" })).toHaveCount(0);
});

test("a list that did not load says so with a way to try again, and is never shown as empty", async ({ page }) => {
  const film = await addFilm(960003, "Salt Road");
  await join(page, "marit@example.com", film);
  await wantToWatch(page).click();
  await expect.poll(() => savedBy("marit")).toEqual([960003]);

  await page.route("**/api/v1/me/saved", (route) => route.abort());
  // The profile's row says so, and so does the list's own screen.
  await page.goto("/profile");
  await expect(section(page).getByText("Want to watch didn’t load.")).toBeVisible();
  await page.goto(ALL);
  await expect(section(page).getByText("Want to watch didn’t load.")).toBeVisible();
  await expect(section(page).getByText("Nothing here yet.")).toHaveCount(0);
  await expect(onTheList(page, "Salt Road")).toHaveCount(0);

  await page.unroute("**/api/v1/me/saved");
  await section(page).getByRole("button", { name: "Try again" }).click();
  await expect(onTheList(page, "Salt Road")).toBeVisible();
  await expect(section(page).getByText("Want to watch didn’t load.")).toHaveCount(0);
});

test("logging a film takes it off Want to watch in the account", async ({ page }) => {
  const film = await addFilm(960004, "Low Tide");
  await join(page, "caspian@example.com", film);
  await wantToWatch(page).click();
  await expect.poll(() => savedBy("caspian")).toEqual([960004]);

  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await expect.poll(() => savedBy("caspian")).toEqual([]);
});

test("an import of a made-up download with Want to watch puts its films in the account, and undo takes exactly those out", async ({ page }) => {
  const own = await addFilm(960010, "Her Own Pick");
  for (const n of [1, 2, 3]) await addFilm(960010 + n, `From The File ${n}`);
  // Our own download, with nothing in it but three films saved for later. Each keeps the moment it was saved.
  const wanted = [1, 2, 3].map((n) => ({ filmId: `tmdb-${960010 + n}`, tmdbId: 960010 + n, title: `From The File ${n}`, inCatalogue: true, year: 2019, savedAt: `2026-03-0${n}T10:00:00.000Z` }));
  const text = JSON.stringify({ formatVersion: 1, exportedAt: "2026-12-20T10:00:00.000Z", logs: [], wantToWatch: wanted });

  await join(page, "linnea@example.com", own);
  await wantToWatch(page).click();
  await expect.poll(() => savedBy("linnea")).toEqual([960010]);

  await page.goto("/import");
  await page.locator('input[type="file"]').setInputFiles({ name: "halation.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.getByRole("button", { name: "Put these back" }).click();
  await expect(page.getByText("3 films are in Want to watch.")).toBeVisible();
  await expect(page.getByText("Your log and Want to watch are kept in your account.")).toBeVisible();
  // Not in this browser, so the line that names what this browser keeps has nothing to say.
  await expect(page.getByText("kept in this browser")).toHaveCount(0);
  expect(await savedBy("linnea")).toEqual([960010, 960011, 960012, 960013]);
  // The moment each was saved is the file's.
  const moments = await sql`
    select to_char(saved_at at time zone 'UTC', 'YYYY-MM-DD') as day from saved_films join films on films.id = saved_films.film_id
    where films.tmdb_id in (960011, 960012, 960013) order by films.tmdb_id`;
  expect(moments.map((row) => row.day)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03"]);

  await page.getByRole("button", { name: "Undo this import" }).click();
  await expect(page.getByText("That import is undone.")).toBeVisible();
  // Said only once the server has answered, so the database already holds exactly what she saved herself.
  expect(await savedBy("linnea")).toEqual([960010]);
  await page.goto(ALL);
  await expect(onTheList(page, "Her Own Pick")).toBeVisible();
  await expect(section(page)).toContainText("1\u00a0film");
});

test("a film saved just before the page is left is in the account", async ({ page }) => {
  const film = await addFilm(960_020, "Saved On The Way Out");
  const next = await addFilm(960_021, "The Page After");
  await join(page, "sunniva_leaves@example.com", film);
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "false");

  // The request is slow to leave the browser, as on a poor connection, and she opens another page before it has.
  let left = () => {};
  const hasLeft = new Promise<void>((done) => (left = done));
  await page.route("**/api/v1/me/saved/*", async (route) => {
    if (route.request().method() === "PUT") await hasLeft;
    await route.continue().catch(() => {});
  });
  await wantToWatch(page).click();
  // The button says saved before the account has answered.
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "true");
  await page.goto(next);
  left();

  // The browser sends it all the same, so the film is saved.
  await expect.poll(() => savedBy("sunniva_leaves")).toEqual([960_020]);
  await page.goto(film);
  await expect(wantToWatch(page)).toHaveAttribute("aria-pressed", "true");
});
