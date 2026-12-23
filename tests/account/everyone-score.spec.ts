import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { EVERYONE_MIN_RATINGS, EVERYONE_START_RATINGS } from "../../lib/config";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.12" } });

// The Everyone score on a film page, worked out from ratings in the database (#192). See playwright.account.config.ts.
// The films and the people who rated them are put straight into the database, because no screen saves a log there yet.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** A film TMDB would know by `tmdbId`, released long ago, with a TMDB average of 3.5 stars. */
async function addFilm(tmdbId: number, title: string): Promise<string> {
  const facts = { tmdbRating: { average: 7, votes: 4000 } };
  const [{ id }] = await sql`
    insert into films (tmdb_id, title, year, release_date, facts)
    values (${tmdbId}, ${title}, 1975, '1975-03-07', ${sql.json(facts)}) returning id`;
  return id;
}

/** A person with ten rated films behind them, so their rating counts in full, who gives `film` this rating. */
async function addRating(film: string, rating: number, more: { onlyMe?: boolean } = {}): Promise<void> {
  const [{ id: who }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  await sql`insert into profiles (id) values (${who})`;
  await sql`
    insert into logs (user_id, film_id, rating, received_at)
    select ${who}, id, (tmdb_id - 880000) * 0.5, now() - interval '60 days' from films where tmdb_id between 880001 and 880010`;
  await sql`
    insert into logs (user_id, film_id, rating, only_me, received_at)
    values (${who}, ${film}, ${rating}, ${more.onlyMe ?? false}, now() - interval '30 days')`;
}

async function signIn(page: Page, email: string, path: string) {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Do this later" }).click();
}

/** What a film scores when exactly the minimum number of people give it 4.5: TMDB's 3.5 counted in, then theirs. */
const AT_MINIMUM = ((EVERYONE_START_RATINGS * 3.5 + EVERYONE_MIN_RATINGS * 4.5) / (EVERYONE_START_RATINGS + EVERYONE_MIN_RATINGS)).toFixed(1);

test.beforeAll(async () => {
  await sql`insert into films (tmdb_id, title) select 880000 + n, 'Filler ' || n from generate_series(1, 10) n on conflict do nothing`;
});

test("a film with enough ratings shows its own score, the count, and the ratings behind it", async ({ page }) => {
  const film = await addFilm(880101, "Enough Ratings");
  // A private rating counts, as one number.
  await addRating(film, 4.5, { onlyMe: true });
  for (let more = 1; more < EVERYONE_MIN_RATINGS; more++) await addRating(film, 4.5);

  await signIn(page, "score-one@example.com", "/films/tmdb-880101");
  await expect(page.getByRole("heading", { name: "Enough Ratings" })).toBeVisible();
  const score = page.getByRole("button", { name: `Everyone score ${AT_MINIMUM}. See how the ratings spread` });
  await expect(score).toBeVisible();
  await expect(page.getByText(`from ${EVERYONE_MIN_RATINGS} ratings`)).toBeVisible();
  await expect(page.getByText("TMDB’s average, until enough people rate it here")).toHaveCount(0);

  await score.click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByText("One rating per person. The score starts at TMDB’s average, and each rating moves it.")).toBeVisible();
});

test("a film one rating under the minimum still shows TMDB’s average, named as TMDB’s, and no chart", async ({ page }) => {
  const film = await addFilm(880102, "Too Few Ratings");
  for (let more = 1; more < EVERYONE_MIN_RATINGS; more++) await addRating(film, 0.5);

  await signIn(page, "score-two@example.com", "/films/tmdb-880102");
  await expect(page.getByRole("heading", { name: "Too Few Ratings" })).toBeVisible();
  await expect(page.getByText("TMDB’s average, until enough people rate it here")).toBeVisible();
  await expect(page.getByText("3.5", { exact: true })).toBeVisible();
  await expect(page.getByText(/from \d+ ratings/)).toHaveCount(0);
  // Nothing opens a chart of so few ratings, and none of them is in the page.
  await expect(page.getByRole("button", { name: /See how/ })).toHaveCount(0);
});

test("the log window shows the film’s score beside a new rating, and says the rating counts", async ({ page }) => {
  const film = await addFilm(880103, "Logged Here");
  for (let more = 0; more < EVERYONE_MIN_RATINGS; more++) await addRating(film, 4.5);

  await signIn(page, "score-three@example.com", "/films/tmdb-880103");
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();

  const window = page.getByRole("dialog");
  await expect(window.getByText("Your rating counts toward the Everyone score.")).toBeVisible();
  await expect(window.getByText(AT_MINIMUM, { exact: true })).toBeVisible();
  await expect(window.getByText("Logs don’t count toward any score yet.")).toHaveCount(0);

  // The rating is in the database, where the score is worked out from.
  const [{ ratings }] = await sql`select count(*)::int as ratings from logs where film_id = ${film} and rating is not null`;
  expect(ratings).toBe(EVERYONE_MIN_RATINGS + 1);
});
