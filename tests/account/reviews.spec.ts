import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.19" } });

// Reading other people's reviews where they are kept in the database. See playwright.account.config.ts.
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

const NOT_HERE = "That review isn’t here";

test("one person's public review is read by another, and their private ones are not, on the film or by address", async ({ page, browser }) => {
  const film = await addFilm(920001, "Mirror Lake");

  // Vera writes a review anyone may read, in the log window.
  await join(page, "vera@example.com", film);
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByLabel("Your review").fill("The lake is the only honest character.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();

  // And she has two more logs of it: one whose words she kept private, and one that is only hers.
  // The first is from the same day, so only the second is an earlier log.
  const [{ id: open, user_id: vera, film_id: filmRow, watched_on: sameDay }] = await sql`
    select id, user_id, film_id, watched_on::text from logs where review = 'The lake is the only honest character.'`;
  const [{ id: keptPrivate }] = await sql`
    insert into logs (user_id, film_id, watched_on, rating, review, review_private, watched_with)
    values (${vera}, ${filmRow}, ${sameDay}, 2, 'Words I kept to myself.', true, 'Ingrid from work') returning id`;
  const [{ id: onlyMe }] = await sql`
    insert into logs (user_id, film_id, watched_on, rating, review, only_me)
    values (${vera}, ${filmRow}, '2026-10-01', 1, 'Nobody may know I saw this.', true) returning id`;

  // Wim is someone else, in a browser that has never seen her.
  const wim = await (await browser.newContext()).newPage();
  await join(wim, "wim@example.com", film);
  const reviews = wim.locator("section", { has: wim.getByRole("heading", { name: "Reviews" }) });
  await expect(reviews.getByText("The lake is the only honest character.")).toBeVisible();
  await expect(reviews.getByText("vera", { exact: true })).toBeVisible();
  // Neither private one is anywhere on the page, and nor is who she watched with. A private earlier log does
  // not make the public one a rewatch.
  for (const secret of ["Words I kept to myself.", "Nobody may know I saw this.", "Ingrid"]) {
    await expect(wim.getByText(secret)).toHaveCount(0);
  }
  await expect(reviews.getByText("Rewatch")).toHaveCount(0);
  expect(await wim.content()).not.toMatch(/Words I kept to myself|Nobody may know I saw this|Ingrid/);

  // By its address, the public one opens with its words and its writer.
  await wim.getByRole("link", { name: "Read review" }).click();
  await expect(wim).toHaveURL(`/reviews/${open}`);
  await expect(wim.getByRole("heading", { name: "vera" })).toBeVisible();
  // The film's page is kept, hidden, behind this one. The article is the review's own screen.
  await expect(wim.getByRole("article").getByText("The lake is the only honest character.")).toBeVisible();

  // By their addresses, each private one is the page for a review that was never written.
  const never = "00000000-0000-4000-8000-000000000404";
  for (const id of [keptPrivate, onlyMe, never]) {
    await wim.goto(`/reviews/${id}`);
    await expect(wim.getByRole("heading", { name: NOT_HERE })).toBeVisible();
    await expect(wim.getByText(/kept to myself|Nobody may know/)).toHaveCount(0);
    expect(await wim.title()).toBe(await titleOf(wim, never));
  }
  // The routes say the same of all three, byte for byte.
  const answers = await Promise.all([keptPrivate, onlyMe, never].map((id) => wim.request.get(`/api/v1/reviews/${id}`)));
  for (const answer of answers) {
    expect(answer.status()).toBe(404);
    expect(await answer.text()).toBe(await answers[2].text());
  }
  const listed = await (await wim.request.get("/api/v1/films/tmdb-920001/reviews")).text();
  expect(listed).toContain("The lake is the only honest character.");
  expect(listed).not.toMatch(/kept to myself|Nobody may know|Ingrid/);

  // Vera still reads her own private review at its address.
  await page.goto(`/reviews/${keptPrivate}`);
  await expect(page.getByText("Words I kept to myself.")).toBeVisible();

  // She makes the public one private. Wim's very next look does not have it: nothing kept a copy.
  await page.goto(`/reviews/${open}`);
  await page.getByRole("button", { name: "Make this review private" }).click();
  await expect(page.getByRole("button", { name: "Publish this review" })).toBeVisible();
  await expect.poll(async () => (await sql`select review_private from logs where id = ${open}`)[0].review_private).toBe(true);

  await wim.goto(film);
  await expect(wim.getByText("No reviews yet")).toBeVisible();
  await expect(wim.getByText("The lake is the only honest character.")).toHaveCount(0);
  await wim.goto(`/reviews/${open}`);
  await expect(wim.getByRole("heading", { name: NOT_HERE })).toBeVisible();
});

/** The title of the page for one review, in a tab of its own so the page being tested stays where it is. */
async function titleOf(page: Page, reviewId: string): Promise<string> {
  const other = await page.context().newPage();
  await other.goto(`/reviews/${reviewId}`);
  await expect(other.getByRole("heading", { name: NOT_HERE })).toBeVisible();
  const title = await other.title();
  await other.close();
  return title;
}

test("a film with more reviews than one page holds shows the rest when asked", async ({ page }) => {
  const film = await addFilm(920002, "Twenty-Three Views");
  // Twenty-three writers, each with a username and one public review.
  await sql`
    with people as (
      insert into auth.users (id) select gen_random_uuid() from generate_series(1, 23) returning id
    ), named as (
      insert into profiles (id, username)
      select id, 'viewer_' || row_number() over () from people returning id, username
    )
    insert into logs (user_id, film_id, watched_on, rating, review)
    select id, (select id from films where tmdb_id = 920002), date '2026-12-01' + substring(username from 8)::int, 4, 'View number ' || substring(username from 8) || ' of the film.'
    from named`;

  await join(page, "yara@example.com", film);
  // Newest first: the first page ends twenty reviews down.
  await expect(page.getByText("View number 23 of the film.")).toBeVisible();
  await expect(page.getByText("View number 4 of the film.")).toBeVisible();
  await expect(page.getByText("View number 3 of the film.")).toHaveCount(0);

  await page.getByRole("button", { name: "Show more" }).click();
  await expect(page.getByText("View number 3 of the film.")).toBeVisible();
  await expect(page.getByText("View number 1 of the film.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show more" })).toHaveCount(0);
  await expect(page.getByText(/^View number \d+ of the film\.$/)).toHaveCount(23);
});

test("a review from the database has the film's real reviews either side, more from its writer, and a thank", async ({ page }) => {
  const film = await addFilm(921003, "Three Rooms");
  await addFilm(921004, "The Other House");
  // Three writers with one public review each, a day apart. Nora did not finish hers and left it unrated.
  // Nora also wrote about another film twice: once for anyone, once only for herself.
  await sql`
    with people as (
      insert into auth.users (id) select gen_random_uuid() from generate_series(1, 3) returning id
    ), named as (
      insert into profiles (id, username)
      select id, (array['lior', 'nora', 'ottilie'])[row_number() over ()] from people returning id, username
    ), about_three_rooms as (
      insert into logs (user_id, film_id, watched_on, rating, did_not_finish, review)
      select id, (select id from films where tmdb_id = 921003),
        date '2026-11-01' + (case username when 'lior' then 3 when 'nora' then 2 else 1 end),
        case username when 'nora' then null else 4 end, username = 'nora', 'What ' || username || ' made of the three rooms.'
      from named
    )
    insert into logs (user_id, film_id, watched_on, rating, review, only_me)
    select id, (select id from films where tmdb_id = 921004), date '2026-10-01' + n, 3,
      case n when 1 then 'Nora on the other house, for anyone.' else 'Nora on the other house, for herself.' end, n = 2
    from named, generate_series(1, 2) as n where username = 'nora'`;
  const [{ id: noras }] = await sql`select id from logs where review = 'What nora made of the three rooms.'`;

  await join(page, "quentin@example.com", film);
  await page.goto(`/reviews/${noras}`);
  const article = page.getByRole("article");
  await expect(article.getByText("What nora made of the three rooms.")).toBeVisible();

  // Newest first, so the newer review is the previous one and the older the next. Nora's own has no rating to draw.
  const others = page.getByRole("navigation", { name: "Other reviews of Three Rooms" });
  await expect(others.getByRole("link", { name: /^Previous review lior/ })).toContainText("What lior made of the three rooms.");
  await expect(others.getByRole("link", { name: /^Next review ottilie/ })).toContainText("What ottilie made of the three rooms.");
  await expect(page.getByRole("link", { name: "All reviews of Three Rooms" })).toBeVisible();

  // More from her: the review anyone may read, and nothing of the one that is only hers.
  const more = page.locator("section", { has: page.getByRole("heading", { name: "More from nora" }) });
  await expect(more.getByRole("link")).toHaveCount(1);
  await expect(more.getByRole("link")).toContainText("The Other House");
  await expect(more.getByRole("link")).toContainText("Nora on the other house, for anyone.");
  expect(await page.content()).not.toContain("for herself");

  // A thank is kept under the review's own id, and "Not for me" sends her reviews last.
  await page.getByRole("button", { name: "Thank nora" }).click();
  await expect(page.getByRole("button", { name: /^Thanked/ })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => localStorage.getItem("appreciations:v1"))).toContain(noras);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: /^Not for me/ }).click();
  await expect(page.getByText("You’ll see fewer reviews from nora.")).toBeVisible();
  await expect(others.getByRole("link", { name: /^Previous review ottilie/ })).toBeVisible();
  await expect(others.getByRole("link", { name: /^Next review/ })).toHaveCount(0);

  // The right arrow key has nowhere to go from the last review. The left one opens the review before it.
  await page.keyboard.press("ArrowLeft");
  await expect(article.getByText("What ottilie made of the three rooms.")).toBeVisible();
});
