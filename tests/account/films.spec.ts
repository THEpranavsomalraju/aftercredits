import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// The Films page for a signed-in person: the films they saved under "Want to watch" are its first layer, and nobody
// else's ever are. With accounts and a database: see playwright.account.config.ts. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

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

/** Saves `count` made-up films for a person, as if they had pressed "Want to watch" on each, the last one latest. */
async function saveFilms(username: string, firstTmdbId: number, count: number) {
  const rows = Array.from({ length: count }, (_, n) => ({ tmdb_id: firstTmdbId + n, title: `Saved film ${n + 1}`, year: 1960 + n }));
  await sql`insert into films ${sql(rows)} on conflict (tmdb_id) do nothing`;
  await sql`
    insert into saved_films (user_id, film_id, saved_at)
    select profiles.id, films.id, now() - make_interval(mins => ${firstTmdbId + count}::int - films.tmdb_id)
    from profiles, films
    where profiles.username = ${username} and films.tmdb_id between ${firstTmdbId} and ${firstTmdbId + count - 1}`;
}

/**
 * Waits for the page under the heading. These tests run with no TMDB token, so it may say "Films didn’t load."
 * there: what a person saved comes from the database and is shown either way.
 */
const arrived = (page: Page) => expect(page.getByLabel("Loading films")).toHaveCount(0);

const wantToWatch = (page: Page) => page.getByRole("region", { name: "Want to watch" });

test("a person's saved films are the first layer of the Films page, newest first", async ({ page }) => {
  await join(page, "nour_films@example.com", "/films");
  // Nothing saved yet: no layer, and nothing in its place.
  await arrived(page);
  await expect(wantToWatch(page)).toHaveCount(0);

  await saveFilms("nour_films", 940_001, 3);
  await page.reload();
  const films = wantToWatch(page).getByRole("link");
  await expect(films).toHaveCount(3);
  await expect(films.first()).toHaveAccessibleName("Saved film 3 (1962)");
  // The layers come in order, so the saved films are above every film.
  const headings = await page.getByRole("heading", { level: 2 }).allTextContents();
  expect(headings.indexOf("Want to watch")).toBe(0);

  // Each poster opens its film.
  await films.first().click();
  await expect(page).toHaveURL("/films/tmdb-940003");
});

test("the row holds what fits and says how many there are in all", async ({ page }) => {
  await join(page, "idris_films@example.com", "/films");
  await saveFilms("idris_films", 941_001, 9);
  await page.reload();
  await expect(wantToWatch(page).getByRole("listitem")).toHaveCount(7);
  await expect(wantToWatch(page).getByText("9 films")).toBeVisible();
});

test("a search puts the films that fit in the layer's place", async ({ page }) => {
  await join(page, "wren_films@example.com", "/films");
  await saveFilms("wren_films", 942_001, 2);
  await page.reload();
  await expect(wantToWatch(page)).toBeVisible();
  await page.goto("/films?q=anything");
  await arrived(page);
  await expect(wantToWatch(page)).toHaveCount(0);
});

test("nobody is shown another person's saved films", async ({ page }) => {
  await join(page, "tomas_films@example.com", "/films");
  await saveFilms("tomas_films", 943_001, 2);
  await page.reload();
  await expect(wantToWatch(page)).toBeVisible();

  await page.context().clearCookies();
  await join(page, "greta_films@example.com", "/films");
  await arrived(page);
  await expect(wantToWatch(page)).toHaveCount(0);
  await expect(page.getByText("Saved film")).toHaveCount(0);
});
