import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { CARD_MIN_FILMS, SEEN_CANON } from "../../lib/config";
import { madeUpLog } from "../../lib/card/test-log";

// The home page of a new account, "Seen any of these?" (#336). See playwright.account.config.ts.
// Every test uses people of its own, because they share one database. Every person and film is made up.
//
// This copy of the site is built as the live site is, so it shows no made-up film of its own. With no TMDB token,
// as on GitHub, the rows kept by hand show the films the database has, so these tests put made-up films in it
// under ids from "The usual canon". On a laptop whose .env.local has a token the other rows are there as well,
// with TMDB's films, and the tests ask for neither.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.94" } });

const TITLES = ["Harbour Lights", "The Long Ferry", "Paper Orchard", "Night Signal", "A Room in Winter", "Salt and Glass", "The Second Tide", "Lamp Street"];
/** The made-up films, each under an id of the canon. Films from before 1980, which no other row can hold. */
const FILMS = TITLES.map((title, index) => ({ tmdb_id: SEEN_CANON[index], title, year: 1950 + index }));

test.beforeAll(async () => {
  await sql`insert into films ${sql(FILMS)} on conflict (tmdb_id) do nothing`;
});

/** Signs a new person in and gives them a username. A signed-out "/" is the first visitor's page, so Home is reached from /join. */
async function join(page: Page, username: string, path = "/") {
  await page.goto(path === "/" ? "/join" : path);
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
}

/** Follows a person through the route, from the person's own signed-in page, the way the Follow button does. */
async function followByRoute(page: Page, username: string): Promise<number> {
  return page.evaluate(async (name) => {
    const { person } = (await (await fetch("/api/v1/me/following")).json()) as { person: string };
    return (await fetch(`/api/v1/people/${name}/follow`, { method: "PUT", headers: { "X-Signed-In-As": person } })).status;
  }, username);
}

const heading = (page: Page) => page.getByRole("heading", { level: 1, name: "Seen any of these?" });
const canon = (page: Page) => page.getByRole("region", { name: "The usual canon" });
const ratedLast = (page: Page) => page.getByRole("region", { name: "Rated last" });
const MADE_UP = /Made-up films|A Quiet Orbit|Low Tide Motel|Loved this week|Loved by|Mara Quill/;
const logsOf = (username: string) =>
  sql<{ rating: number | null; review: string; watched_on: string | null; tmdb_id: number }[]>`
    select logs.rating::float8 as rating, logs.review, logs.watched_on, films.tmdb_id from logs
    join films on films.id = logs.film_id join profiles on profiles.id = logs.user_id where username = ${username}`;

test("a new account gets the page of films, rates one from a row, is asked what it was going for, and keeps the page after a follow, with a way to what the person they follow watched", async ({ page, browser }) => {
  const [first] = FILMS;
  const othersPage = await (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "203.0.113.94" } })).newPage();
  await join(othersPage, "seen_followed", "/people");

  await join(page, "seen_new");
  await expect(heading(page)).toBeVisible();
  // The import and the card, each in one quiet line, and nothing made up.
  // The top line says what the page is for, with how many films are left, and the import is a link in it.
  await expect(page.getByRole("link", { name: "import your history" })).toHaveAttribute("href", "/import");
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: "to go" })).toHaveText(`${CARD_MIN_FILMS} to go`);
  await expect(page.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toBeVisible();
  await expect(page.getByText(MADE_UP)).toHaveCount(0);
  await expect(page.getByText("Nothing here yet")).toHaveCount(0);
  await expect(ratedLast(page)).toHaveCount(0);

  // Rating a film from a row is the first log. On a laptop the stars lie over the poster under the pointer.
  const stars = canon(page).getByRole("group", { name: `Your rating of ${first.title} (${first.year})` });
  await canon(page).getByRole("button", { name: `Rate ${first.title} (${first.year})` }).hover();
  await stars.getByRole("radio", { name: "4 stars", exact: true }).check({ force: true });

  await expect(ratedLast(page).getByRole("paragraph").filter({ hasText: first.title })).toBeVisible();
  await expect(ratedLast(page).getByRole("status")).toHaveText("Saved");
  await expect(ratedLast(page).getByRole("button", { name: "What was it going for?" })).toBeVisible();
  // It is a log in the account: rated, with no date and nothing written.
  await expect.poll(() => logsOf("seen_new")).toEqual([{ rating: 4, review: "", watched_on: null, tmdb_id: first.tmdb_id }]);

  // The question opens the review box, and what is written is saved on the same log.
  await ratedLast(page).getByRole("button", { name: "What was it going for?" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("textbox").fill("A made-up film about a ferry, and it knew it.");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await logsOf("seen_new")).map((log) => log.review)).toEqual(["A made-up film about a ferry, and it knew it."]);
  await expect(sheet.getByRole("link", { name: "Read review", exact: true })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();

  // After a reload the film is out of the rows, and the page is still theirs.
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await expect(canon(page).getByRole("button", { name: `Rate ${FILMS[1].title} (${FILMS[1].year})` })).toBeVisible();
  await expect(canon(page).getByRole("button", { name: `Rate ${first.title} (${first.year})` })).toHaveCount(0);

  // A follow does not change the page while they have fewer films than Home is made from (#345). It gains one
  // link to what the people they follow watched, and /seen is the same page.
  await expect(page.getByRole("link", { name: "What people you follow watched" })).toHaveCount(0);
  expect(await followByRoute(page, "seen_followed")).toBe(201);
  await page.goto("/");
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(MADE_UP)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "What people you follow watched" })).toHaveAttribute("href", "/people");
  await page.goto("/seen");
  await expect(heading(page)).toBeVisible();
  await expect(canon(page)).toBeVisible();
});

test("on a phone a poster opens a sheet with the stars, and the page has nothing off the side", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-real-ip": "203.0.113.94" } });
  const page = await context.newPage();
  const film = FILMS[2];
  await join(page, "seen_phone");
  await expect(heading(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await canon(page).getByRole("button", { name: `Rate ${film.title} (${film.year})` }).tap();
  const sheet = page.getByRole("dialog");
  const star = sheet.getByRole("radio", { name: "3.5 stars", exact: true });
  await star.check({ force: true });
  await expect(sheet.getByRole("status")).toHaveText("Saved");
  await expect(sheet.getByRole("button", { name: "What was it going for?" })).toBeVisible();
  await expect.poll(() => logsOf("seen_phone")).toEqual([{ rating: 3.5, review: "", watched_on: null, tmdb_id: film.tmdb_id }]);
  await context.close();
});

test("with enough films the page says once that the card is printed, and the rows go on", async ({ page }) => {
  await join(page, "seen_printed", "/profile");
  const [{ id: person }] = await sql<{ id: string }[]>`select id from profiles where username = 'seen_printed'`;
  const { films, logs } = madeUpLog(CARD_MIN_FILMS, { seed: 336 });
  await sql`insert into films ${sql(films.map((film) => ({ id: film.id, title: film.title, year: film.year, accent_hex: film.accent })))} on conflict (id) do nothing`;
  await sql`insert into logs ${sql(logs.map((log) => ({ user_id: person, film_id: log.filmId, rating: log.rating, watched_on: log.watchedOn, created_at: log.loggedAt, updated_at: log.changedAt })))}`;

  // With this many films "/" is their own home (#345), so the rows are at /seen.
  await page.goto("/seen");
  await expect(heading(page)).toBeVisible();
  const news = page.getByRole("region", { name: "You on film" });
  await expect(news.getByText("You on film is printed.")).toBeVisible();
  await expect(news.getByRole("button", { name: "Me on film" })).toBeVisible();
  await expect(page.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toHaveCount(0);
  await expect(canon(page)).toBeVisible();

  // Said once: the next time the page opens it is the rows alone.
  await page.reload();
  await expect(heading(page)).toBeVisible();
  await expect(canon(page)).toBeVisible();
  await expect(page.getByText("You on film is printed.")).toHaveCount(0);
});
