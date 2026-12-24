import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.238" } });

// On a film, reviews by people the reader follows come first, across every page of them (#238).
// See playwright.account.config.ts. Every person and film here is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const FILM = 985001;
const FILM_PATH = `/films/tmdb-${FILM}`;
/** The first page of a film's reviews holds this many (REVIEWS_PAGE_SIZE in lib/config.ts). */
const PAGE = 20;
/** Everyone else's reviews: one more than a page, so the followed writer's old ones are on the second page when newest first. */
const OTHERS = PAGE + 1;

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

/** A person who never opens a browser: an account and a username. */
async function addPerson(username: string): Promise<string> {
  const [{ id }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  await sql`insert into profiles (id, username) values (${id}, ${username})`;
  return id;
}

/** A public review of the film by that person, watched on a day of November 2026. */
async function addReview(person: string, day: number, review: string) {
  await sql`
    insert into logs (user_id, film_id, watched_on, rating, review)
    select ${person}, id, ${`2026-11-${String(day).padStart(2, "0")}`}, 4, ${review} from films where tmdb_id = ${FILM}`;
}

/** Follows a person through the route, from the reader's own signed-in page, the way the Follow button does. */
async function followByRoute(page: Page, username: string, method: "PUT" | "DELETE" = "PUT"): Promise<number> {
  return page.evaluate(
    async ([name, how]) => {
      const { person } = (await (await fetch("/api/v1/me/following")).json()) as { person: string };
      return (await fetch(`/api/v1/people/${name}/follow`, { method: how, headers: { "X-Signed-In-As": person } })).status;
    },
    [username, method],
  );
}

const reviews = (page: Page) => page.locator("#reviews").getByRole("article");
/** The usernames of the reviews on screen, top to bottom. */
const writers = (page: Page) => reviews(page).evaluateAll((all) => all.map((one) => one.querySelector("a[href^='/@']")?.textContent ?? ""));
const newestSwitch = (page: Page) => page.getByRole("button", { name: "Newest" });

test("reviews by people the reader follows come first on a film, over every page, and only for that reader", async ({ page, browser }) => {
  await sql`insert into films (tmdb_id, title, year) values (${FILM}, 'Salt Meridian', 2021) on conflict (tmdb_id) do nothing`;
  // Ada wrote twice, long ago. Twenty-one others wrote after her, one a day, so hers are the two oldest.
  const ada = await addPerson("ff_ada");
  await addReview(ada, 1, "Ada on the salt flats, the first time.");
  await addReview(ada, 2, "Ada on the salt flats, again.");
  for (let n = 1; n <= OTHERS; n++) await addReview(await addPerson(`ff_writer_${n}`), 2 + n, `What writer ${n} made of the salt flats.`);
  /** Everyone else, newest first. */
  const others = Array.from({ length: OTHERS }, (_, at) => `ff_writer_${OTHERS - at}`);

  // A reader who follows nobody gets plain newest first, with nothing to switch and nobody marked.
  await join(page, "ff_reader@example.com", FILM_PATH);
  await expect(reviews(page)).toHaveCount(PAGE);
  expect(await writers(page)).toEqual(others.slice(0, PAGE));
  await expect(newestSwitch(page)).toHaveCount(0);
  await expect(page.locator("#reviews").getByText("Following")).toHaveCount(0);

  // They follow Ada. On the next read her two reviews lead, newest of the two first, and are the only ones marked.
  expect(await followByRoute(page, "ff_ada")).toBe(201);
  await page.reload();
  await expect(reviews(page)).toHaveCount(PAGE);
  expect(await writers(page)).toEqual(["ff_ada", "ff_ada", ...others.slice(0, PAGE - 2)]);
  await expect(reviews(page).nth(0)).toContainText("Ada on the salt flats, again.");
  await expect(reviews(page).nth(0).getByText("Following")).toBeVisible();
  await expect(reviews(page).nth(1).getByText("Following")).toBeVisible();
  await expect(page.locator("#reviews").getByText("Following")).toHaveCount(2);

  // The next page goes on from there: everyone else, and every review is on screen exactly once.
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(reviews(page)).toHaveCount(OTHERS + 2);
  expect(await writers(page)).toEqual(["ff_ada", "ff_ada", ...others]);
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);

  // "Newest" is plain newest first, with pages of its own: Ada's are the last two, on its second page.
  await newestSwitch(page).click();
  await expect(newestSwitch(page)).toHaveAttribute("aria-pressed", "true");
  await expect(reviews(page)).toHaveCount(PAGE);
  expect(await writers(page)).toEqual(others.slice(0, PAGE));
  await page.getByRole("button", { name: "Show more" }).click();
  await expect(reviews(page)).toHaveCount(OTHERS + 2);
  expect(await writers(page)).toEqual([...others, "ff_ada", "ff_ada"]);
  await expect(reviews(page).last().getByText("Following")).toBeVisible();
  // And back to the order made for them, as it was.
  await newestSwitch(page).click();
  await expect(newestSwitch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await writers(page)).toEqual(["ff_ada", "ff_ada", ...others]);

  // The answers that carry a reader's own order are never kept by anything in between.
  const answer = await page.request.get(`/api/v1/films/tmdb-${FILM}/reviews`);
  expect(answer.headers()["cache-control"]).toBe("private, no-store");

  // Another reader, who follows nobody, gets newest first. Nothing they are sent says anyone follows Ada.
  const other = await (await browser.newContext()).newPage();
  await join(other, "ff_other_reader@example.com", FILM_PATH);
  await expect(reviews(other)).toHaveCount(PAGE);
  expect(await writers(other)).toEqual(others.slice(0, PAGE));
  await expect(newestSwitch(other)).toHaveCount(0);
  await other.getByRole("button", { name: "Show more" }).click();
  await expect(reviews(other)).toHaveCount(OTHERS + 2);
  expect(await writers(other)).toEqual([...others, "ff_ada", "ff_ada"]);
  await expect(other.locator("#reviews").getByText("Following")).toHaveCount(0);
  for (const order of ["", "?order=newest"]) {
    const sent = await (await other.request.get(`/api/v1/films/tmdb-${FILM}/reviews${order}`)).text();
    expect(sent).not.toContain("followed");
  }

  // Unfollowing puts the first reader's order back on the next read.
  expect(await followByRoute(page, "ff_ada", "DELETE")).toBe(200);
  await page.reload();
  await expect(reviews(page)).toHaveCount(PAGE);
  expect(await writers(page)).toEqual(others.slice(0, PAGE));
  await expect(newestSwitch(page)).toHaveCount(0);
  await expect(page.locator("#reviews").getByText("Following")).toHaveCount(0);
});
