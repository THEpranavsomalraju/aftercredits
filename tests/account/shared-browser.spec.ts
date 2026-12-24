import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// What one person keeps is never shown to the next person who signs in on the same browser (#284): their calls
// ("On the record") and their favourites. With a database both are in the person's account (#229), and what a
// browser kept under the plain key before that is left where it was. See playwright.account.config.ts. Every
// person and film is made up.

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.84" } });

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const FILM = { tmdbId: 984_001, title: "A Film Called Early", year: 1971 };
const FILM_PAGE = `/films/tmdb-${FILM.tmdbId}`;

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

async function signOut(page: Page) {
  await page.goto("/profile/account");
  await page.getByRole("button", { name: "Sign out" }).click();
}

const record = (page: Page) => page.getByRole("region", { name: "On the record" });
const favourites = (page: Page) => page.getByRole("region", { name: "Favourites" });
const madeCall = (page: Page) => page.getByText(/^Called /);
const favourite = (page: Page) => page.getByRole("button", { name: /favourites/ });

test("one person's calls and favourites are not shown to the next person who signs in on the same browser", async ({ page }) => {
  test.setTimeout(120_000);
  await sql`insert into films ${sql({ tmdb_id: FILM.tmdbId, title: FILM.title, year: FILM.year, release_date: "1971-05-25", runtime: 95 })} on conflict (tmdb_id) do nothing`;
  // Something a browser kept before the account kept calls. Nobody can say whose it is.
  const before = JSON.stringify([{ film: { filmId: "tmdb-984002", tmdbId: 984_002, title: "Kept Before Anyone" }, mine: 2, madeAt: "2026-12-01T10:00:00.000Z" }]);

  await join(page, "agnes_shares@example.com", FILM_PAGE);
  await page.evaluate((kept) => localStorage.setItem("record:v1", kept), before);
  await page.getByRole("button", { name: "Call it" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await expect(madeCall(page)).toBeVisible();
  await favourite(page).click();
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "true");
  await page.goto("/profile");
  await expect(record(page).getByText(FILM.title)).toBeVisible();
  await expect(favourites(page).getByText(FILM.title)).toBeVisible();
  await expect(page.getByText("Kept Before Anyone")).toHaveCount(0);
  await signOut(page);

  await join(page, "bram_shares@example.com", "/profile");
  await expect(page.getByText("@bram_shares")).toBeVisible();
  await expect(favourites(page)).toBeVisible();
  await expect(page.getByText(FILM.title)).toHaveCount(0);
  await expect(page.getByText("Kept Before Anyone")).toHaveCount(0);
  // The film page offers him a call of his own, and the film is not among his favourites.
  await page.goto(FILM_PAGE);
  await expect(page.getByRole("button", { name: "Call it" })).toBeVisible();
  await expect(madeCall(page)).toHaveCount(0);
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "false");
  await signOut(page);

  // Hers are still hers when she comes back, and what was kept under no id is where it was.
  await signIn(page, "agnes_shares@example.com", "/profile");
  await expect(record(page).getByText(FILM.title)).toBeVisible();
  await expect(favourites(page).getByText(FILM.title)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("record:v1"))).toBe(before);
});
