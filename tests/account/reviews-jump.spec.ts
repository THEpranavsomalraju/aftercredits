import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.62" } });

// The links that lead to a film's reviews (#349): "Read reviews" in the log window once a review is saved, and
// "All reviews of" and "All thoughts on" under a review. Each opens the film's page on the reviews, with the right
// tab showing and the keyboard on it, and never at the top of the page. See playwright.account.config.ts.
// This copy has no key for the model, so nothing is ever sent to the review check: a check is put in the table as
// the check itself would store it.
// Every test uses people and films of its own, because they share one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** Puts a made-up film in the database, as if somebody had opened it before. This copy has no TMDB token. */
async function addFilm(tmdbId: number, title: string): Promise<string> {
  await sql`insert into films (tmdb_id, title, year) values (${tmdbId}, ${title}, 2019) on conflict (tmdb_id) do nothing`;
  return `/films/tmdb-${tmdbId}`;
}

/** Signs a new person in and gives them a username, which is the first part of their email. */
async function join(page: Page, email: string, path: string) {
  // A signed-out person who opens a page is sent to /join, which remembers it.
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
}

/** A person who never opens a browser: an account, a username, and one log of a film with these words. Gives the log's id. */
async function addWriter(username: string, tmdbId: number, review: string): Promise<string> {
  const [{ id: person }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  await sql`insert into profiles (id, username) values (${person}, ${username})`;
  const [{ id }] = await sql`
    insert into logs (user_id, film_id, watched_on, rating, review)
    select ${person}, id, '2026-12-01', 4, ${review} from films where tmdb_id = ${tmdbId}
    returning id`;
  return id;
}

/** Stores that the check found nothing but the film in a log's words, as the check itself stores it. That text sits in Thoughts. */
async function putInThoughts(logId: string) {
  await sql`
    insert into review_checks (log_id, prompt_version, model, text_hash, status,
      about_film, about_film_quote, reaction, reaction_quote, specific, specific_quote, not_watched, not_watched_quote, passes)
    select id, 'made-up', 'made-up', encode(sha256(convert_to(review, 'UTF8')), 'hex'), 'checked',
      true, review, false, null, false, null, false, null, false
    from logs where id = ${logId}`;
}

/**
 * A film with enough written about it that its reviews start below the first screen: eight reviews and two
 * thoughts. Gives the film's address, and the id of one review and one thought.
 */
async function addBusyFilm(tmdbId: number, title: string, people: string) {
  const film = await addFilm(tmdbId, title);
  const reviews: string[] = [];
  for (let n = 1; n <= 8; n++) {
    reviews.push(await addWriter(`${people}_r${n}`, tmdbId, `Review ${n} of ${title}.\n\nIt has a second paragraph, about the ending.\n\nAnd a third, about the sound.`));
  }
  const thoughts: string[] = [];
  for (let n = 1; n <= 2; n++) {
    thoughts.push(await addWriter(`${people}_t${n}`, tmdbId, `thought ${n} lol`));
    await putInThoughts(thoughts[n - 1]);
  }
  return { film, review: reviews[0], thought: thoughts[0] };
}

/** Writes a review of the film on screen in the log window, and leaves the window on "Saved to your log". */
async function writeReview(page: Page, words: string) {
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByLabel("Your review").fill(words);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
}

const tab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Film sections" }).getByRole("tab", { name });
const panel = (page: Page, name: "Reviews" | "Thoughts") => page.getByRole("tabpanel", { name });

/** The page is on the film's reviews: this tab is selected, holds the keyboard, and is on screen, and the page is not at its top. */
async function expectOnTab(page: Page, name: RegExp) {
  await expect(tab(page, name)).toHaveAttribute("aria-selected", "true");
  await expect(tab(page, name)).toBeFocused();
  await expect(tab(page, name)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
}

test("“Read reviews” in the log window opens the reviews with your own on top, and not the top of the page", async ({ page }) => {
  const { film } = await addBusyFilm(962001, "Salt Meridian", "rj_a");
  const words = "The crossing at night is the best stretch of it. I held my breath.";

  // She is on the film's page, at its top, and publishes a review.
  await join(page, "rj_mara@example.com", film);
  await expect(tab(page, /^Reviews/)).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await writeReview(page, words);

  await page.getByRole("dialog").getByRole("link", { name: "Read reviews" }).click();
  await expect(page).toHaveURL(film);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expectOnTab(page, /^Reviews/);
  // The section sits just under the top of the window, and her own review is the first thing in it.
  expect((await page.locator("#reviews").boundingBox())!.y).toBeLessThan(100);
  await expect(panel(page, "Reviews").getByRole("article").first()).toContainText(words);
  await expect(panel(page, "Reviews").getByText(words)).toBeInViewport();

  // A `#reviews` typed at the end of the address does the same, on a phone too.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${film}#reviews`);
  await expectOnTab(page, /^Reviews/);
  expect((await tab(page, /^Reviews/).boundingBox())!.y).toBeLessThan(200);
});

test("“Read reviews” pressed while the film's page shows Thoughts goes to Reviews, where a new review sits", async ({ page }) => {
  const { film } = await addBusyFilm(962002, "Low Winter Sun Road", "rj_b");
  const words = "The petrol station scene carries the film. I loved it.";

  await join(page, "rj_tess@example.com", `${film}?tab=thoughts`);
  await expect(tab(page, /^Thoughts/)).toHaveAttribute("aria-selected", "true");
  await writeReview(page, words);

  await page.getByRole("dialog").getByRole("link", { name: "Read reviews" }).click();
  await expect(page).toHaveURL(film);
  await expectOnTab(page, /^Reviews/);
  await expect(panel(page, "Reviews").getByText(words)).toBeInViewport();
  await expect(panel(page, "Thoughts")).toBeHidden();

  // A press on a tab still changes the address.
  await tab(page, /^Thoughts/).click();
  await expect(page).toHaveURL(`${film}?tab=thoughts`);
  await expect(tab(page, /^Thoughts/)).toHaveAttribute("aria-selected", "true");

  // The same address opened from another page, on a phone: the tab is clear of the bar at the bottom of the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/films");
  await page.goto(`${film}#reviews`);
  await expectOnTab(page, /^Reviews/);
  expect((await tab(page, /^Reviews/).boundingBox())!.y).toBeLessThan(200);
});

test("“All reviews of” and “All thoughts on” under a review open the film on that tab, at the reviews", async ({ page }) => {
  const { film, review, thought } = await addBusyFilm(962003, "The Quiet Ferry", "rj_c");

  await join(page, "rj_ines@example.com", `/reviews/${review}`);
  await page.getByRole("link", { name: "All reviews of The Quiet Ferry" }).click();
  await expect(page).toHaveURL(film);
  await expectOnTab(page, /^Reviews/);
  expect((await page.locator("#reviews").boundingBox())!.y).toBeLessThan(100);

  await page.goto(`/reviews/${thought}`);
  await page.getByRole("link", { name: "All thoughts on The Quiet Ferry" }).click();
  await expect(page).toHaveURL(`${film}?tab=thoughts`);
  await expectOnTab(page, /^Thoughts/);
  await expect(panel(page, "Thoughts").getByText("thought 1 lol")).toBeInViewport();
  await expect(panel(page, "Reviews")).toBeHidden();
});

test("a film with no tabs opens on its Reviews heading", async ({ page }) => {
  const film = await addFilm(962004, "Paper Lanterns at Noon");
  let review = "";
  for (let n = 1; n <= 8; n++) {
    review = await addWriter(`rj_d_r${n}`, 962004, `Review ${n} of the lanterns.\n\nIt has a second paragraph, about the ending.\n\nAnd a third, about the sound.`);
  }

  await join(page, "rj_joss@example.com", `/reviews/${review}`);
  await page.getByRole("link", { name: "All reviews of Paper Lanterns at Noon" }).click();
  await expect(page).toHaveURL(film);
  const heading = page.getByRole("heading", { name: "Reviews", exact: true });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});
