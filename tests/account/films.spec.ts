import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// The Films page for a signed-in person: the films they saved under "Want to watch" are not on it (#309). They
// are on the profile. With accounts and a database: see playwright.account.config.ts. Every person and film is made up.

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

/** Waits for the page under the heading. These tests run with no TMDB token, so it says "Films didn’t load." there. */
const arrived = (page: Page) => expect(page.getByLabel("Loading films")).toHaveCount(0);

test("the Films page has no row of the person's saved films, with a search or without", async ({ page }) => {
  await join(page, "nour_films@example.com", "/films");
  await saveFilms("nour_films", 940_001, 3);

  for (const address of ["/films", "/films?q=anything"]) {
    await page.goto(address);
    await arrived(page);
    await expect(page.getByRole("heading", { name: "Films", level: 1 })).toBeVisible();
    await expect(page.getByText("Want to watch")).toHaveCount(0);
    await expect(page.getByText("Saved film")).toHaveCount(0);
    expect(await page.content()).not.toContain("Saved film");
  }

  // They are still on the profile.
  await page.goto("/profile/want-to-watch");
  await expect(page.getByRole("link", { name: /Saved film 3/ }).first()).toBeVisible();
});
