import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.61" } });

// The review check where people see it (#44): the two tabs on a film, what the writer alone is shown, the appeal
// and the admins' screen. See playwright.account.config.ts. This copy has no key for the model, so nothing is
// ever sent: each check is put in the table as the check itself would store it.
// Every test uses people and films of its own, because they share one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** The one admin this file signs in as. See ADMINS in playwright.account.config.ts. */
const ADMIN_EMAIL = "appeals_admin@example.com";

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
async function addWriter(username: string, tmdbId: number, review: string, columns: { review_private?: boolean; rating?: number } = {}): Promise<string> {
  const [{ id: person }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  await sql`insert into profiles (id, username) values (${person}, ${username})`;
  const [{ id }] = await sql`
    insert into logs (user_id, film_id, watched_on, rating, review, review_private)
    select ${person}, id, '2026-12-01', ${columns.rating ?? 4}, ${review}, ${columns.review_private ?? false} from films where tmdb_id = ${tmdbId}
    returning id`;
  return id;
}

/** Writes a review of the film on screen in the log window, and gives its log's id. */
async function writeReview(page: Page, words: string): Promise<string> {
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByLabel("Your review").fill(words);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  const [{ id }] = await sql`select id from logs where review = ${words}`;
  return id;
}

type Found = { film?: string | null; reaction?: string | null; specific?: string | null; notWatched?: string | null };

/** Stores what the check found in a log's words as they are now, as the check itself stores it. Null is a no. */
async function check(logId: string, found: Found) {
  const { film = null, reaction = null, specific = null, notWatched = null } = found;
  await sql`
    insert into review_checks (log_id, prompt_version, model, text_hash, status,
      about_film, about_film_quote, reaction, reaction_quote, specific, specific_quote, not_watched, not_watched_quote, passes)
    select id, 'made-up', 'made-up', encode(sha256(convert_to(review, 'UTF8')), 'hex'), 'checked',
      ${film !== null}, ${film}, ${reaction !== null}, ${reaction}, ${specific !== null}, ${specific}, ${notWatched !== null}, ${notWatched},
      ${film !== null && reaction !== null && specific !== null}
    from logs where id = ${logId}`;
}

const tabs = (page: Page) => page.getByRole("tablist", { name: "Film sections" });
const panel = (page: Page, name: "Reviews" | "Thoughts") => page.getByRole("tabpanel", { name });

test("a film's texts sit in two tabs: Reviews, with whatever is not checked yet, and Thoughts, and a link can point at Thoughts", async ({ page }) => {
  const film = await addFilm(961001, "Glass Harbour");
  const passes = await addWriter("rt_ansel", 961001, "The harbour at dawn is the best shot of the year. I was floored.");
  await check(passes, { film: "The harbour at dawn", reaction: "I was floored", specific: "best shot of the year" });
  const thought = await addWriter("rt_bea", 961001, "boats lol");
  await check(thought, { film: "boats" });
  await addWriter("rt_cato", 961001, "Not checked yet, and here all the same.");
  const hidden = await addWriter("rt_dov", 961001, "Words nobody else may read.", { review_private: true });
  await check(hidden, { film: "Words" });

  await join(page, "rt_reader@example.com", film);
  await expect(tabs(page).getByRole("tab", { name: "Reviews 2" })).toHaveAttribute("aria-selected", "true");
  await expect(tabs(page).getByRole("tab", { name: "Thoughts 1" })).toHaveAttribute("aria-selected", "false");
  await expect(panel(page, "Reviews").getByText("I was floored.")).toBeVisible();
  await expect(panel(page, "Reviews").getByText("Not checked yet, and here all the same.")).toBeVisible();
  await expect(page.getByText("boats lol")).toBeHidden();

  // The other tab, and the address follows it.
  await tabs(page).getByRole("tab", { name: "Thoughts 1" }).click();
  await expect(page).toHaveURL(`${film}?tab=thoughts`);
  await expect(panel(page, "Thoughts").getByText("boats lol")).toBeVisible();
  await expect(page.getByText("I was floored.")).toBeHidden();
  await tabs(page).getByRole("tab", { name: "Reviews 2" }).click();
  await expect(page).toHaveURL(film);

  // A link to Thoughts opens on Thoughts.
  await page.goto(`${film}?tab=thoughts`);
  await expect(tabs(page).getByRole("tab", { name: "Thoughts 1" })).toHaveAttribute("aria-selected", "true");
  await expect(panel(page, "Thoughts").getByText("boats lol")).toBeVisible();

  // The private one is in neither tab, and nowhere in what the browser was sent.
  expect(await page.content()).not.toContain("Words nobody else may read.");

  // On its own screen a thought leads back to Thoughts, and says nothing about the check to a reader.
  await panel(page, "Thoughts").getByRole("link", { name: "Read review" }).click();
  await expect(page).toHaveURL(`/reviews/${thought}`);
  await expect(page.getByRole("article").getByText("boats lol")).toBeVisible();
  await expect(page.getByText(/In Thoughts|In Reviews|It doesn’t|This is a review/)).toHaveCount(0);
  expect(await page.content()).not.toMatch(/It doesn’t|Refers to the film/);
});

test("a film with nothing in Thoughts has one section called Reviews, and no empty tab", async ({ page }) => {
  const film = await addFilm(961002, "Paper Orchard");
  const passes = await addWriter("rt_edda", 961002, "The orchard fire scene undid me.");
  await check(passes, { film: "The orchard", reaction: "undid me", specific: "fire scene" });
  await addWriter("rt_fio", 961002, "Waiting for the check.");

  await join(page, "rt_reader_two@example.com", film);
  await expect(page.getByRole("heading", { name: "Reviews", exact: true })).toBeVisible();
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByText("Thoughts")).toHaveCount(0);
  await expect(page.getByText("The orchard fire scene undid me.")).toBeVisible();
  await expect(page.getByText("Waiting for the check.")).toBeVisible();
  // An address that asks for Thoughts shows the reviews, not an empty tab.
  await page.goto(`${film}?tab=thoughts`);
  await expect(page.getByText("The orchard fire scene undid me.")).toBeVisible();
});

test("only the writer sees what the check found; they appeal once, a person moves the text to Reviews, and nobody else is shown any of it", async ({ page, browser }) => {
  const film = await addFilm(961003, "Lantern Tide");
  const words = "Lantern Tide. The lighthouse keeper. Hm.";

  // Ines writes a review. While it is not checked her own screen says nothing about a check.
  await join(page, "rt_ines@example.com", film);
  const review = await writeReview(page, words);
  await page.goto(`/reviews/${review}`);
  await expect(page.getByRole("heading", { name: "Your review" })).toBeVisible();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "The review check" })).toHaveCount(0);

  // The check lands: no reaction found. She sees where it sits and one sentence on why, and none of the
  // check's questions or the words it quoted for them, on the screen or from the route.
  await check(review, { film: "Lantern Tide", specific: "The lighthouse keeper" });
  await page.reload();
  const hers = page.getByRole("region", { name: "The review check" });
  await expect(hers.getByRole("heading", { name: "In Thoughts" })).toBeVisible();
  await expect(hers.getByText("It doesn’t say what you thought or felt.")).toBeVisible();
  await expect(hers.getByText(/“|Not found|Refers to the film|Points to something/)).toHaveCount(0);
  await expect(hers.getByRole("link", { name: "How this is checked" })).toHaveAttribute("href", "/promises#review-check");
  expect(await (await page.request.get(`/api/v1/me/logs/${review}/review-check`)).json()).toEqual({
    check: { sits: "thoughts", why: "no-reaction", appeal: null, notWatched: null },
    waiting: false,
  });

  // On the film's page her text is in Thoughts, and not in Reviews. (This copy has no film source, so her own
  // screen has no link to a film that is not in the made-up catalogue: the address is opened instead.)
  await page.goto(`${film}?tab=thoughts#reviews`);
  await expect(panel(page, "Thoughts").getByText(words)).toBeVisible();
  await expect(tabs(page).getByRole("tab", { name: "Thoughts 1" })).toBeVisible();

  // Joss reads it. He is shown the words and nothing of the check, on the page or from the route.
  const joss = await (await browser.newContext()).newPage();
  await join(joss, "rt_joss@example.com", `/reviews/${review}`);
  await expect(joss.getByRole("article").getByText(words)).toBeVisible();
  await expect(joss.getByRole("region", { name: "The review check" })).toHaveCount(0);
  await expect(joss.getByText(/In Thoughts|It doesn’t|This is a review|Not found/)).toHaveCount(0);
  const never = "00000000-0000-4000-8000-000000000404";
  for (const [method, path] of [["get", ""], ["post", "/appeal"], ["post", "/watched"]] as const) {
    const [his, missing] = await Promise.all([review, never].map((id) => joss.request[method](`/api/v1/me/logs/${id}/review-check${path}`)));
    expect(his.status()).toBe(404);
    expect(await his.text()).toBe(await missing.text());
  }
  // Nor may he read or decide appeals: the admins' screen and routes are not there for him.
  expect((await joss.request.get("/admin/appeals")).status()).toBe(404);
  expect((await joss.request.get("/api/v1/admin/review-appeals")).status()).toBe(404);
  expect((await joss.request.post(`/api/v1/admin/review-appeals/${review}`, { data: { ruling: "moved" } })).status()).toBe(404);
  expect(await sql`select 1 from review_appeals`).toHaveLength(0);

  // She says it is a review. That asks a person, and moves nothing.
  await page.goto(`/reviews/${review}`);
  await hers.getByRole("button", { name: "This is a review" }).click();
  await expect(hers.getByText("Asked. A person will read it.")).toBeVisible();
  await expect(hers.getByRole("button", { name: "This is a review" })).toHaveCount(0);
  await expect(hers.getByRole("heading", { name: "In Thoughts" })).toBeVisible();
  expect(await sql`select status from review_appeals where log_id = ${review}`).toEqual([{ status: "open" }]);
  // Asked once: a second request saves nothing new.
  expect((await page.request.post(`/api/v1/me/logs/${review}/review-check/appeal`)).status()).toBe(200);
  expect(await sql`select status from review_appeals`).toHaveLength(1);

  // The admin reads it on their screen, with the text and what the check found, and moves it.
  const admin = await (await browser.newContext()).newPage();
  await join(admin, ADMIN_EMAIL, "/admin/appeals");
  await expect(admin.getByRole("heading", { name: "Appeals" })).toBeVisible();
  const appeal = admin.getByRole("listitem").filter({ hasText: words });
  await expect(appeal.getByRole("link", { name: "Lantern Tide" })).toBeVisible();
  await expect(appeal.getByText("@rt_ines")).toBeVisible();
  await expect(appeal.getByText("“Lantern Tide”")).toBeVisible();
  await expect(appeal.getByText("“The lighthouse keeper”")).toBeVisible();
  await expect(appeal.getByText("Says what they thought or felt")).toBeVisible();
  await expect(appeal.getByText("Not found")).toHaveCount(1);
  await appeal.getByRole("button", { name: "Move to Reviews" }).click();
  await expect(admin.getByText("No open appeals")).toBeVisible();
  expect(await sql`select status from review_appeals where log_id = ${review}`).toEqual([{ status: "moved" }]);

  // She is told, and the film has nothing left in Thoughts: her text is in Reviews, for Joss too.
  await page.reload();
  await expect(hers.getByRole("heading", { name: "In Reviews" })).toBeVisible();
  await expect(hers.getByText("A person read it and moved it to Reviews.")).toBeVisible();
  await joss.goto(film);
  await expect(joss.getByRole("tablist")).toHaveCount(0);
  await expect(joss.getByText(words)).toBeVisible();

  // A new check of the same words that says Thoughts again does not undo the person's ruling.
  await sql`update review_checks set prompt_version = 'a-newer-one', checked_at = now() where log_id = ${review}`;
  await joss.reload();
  await expect(joss.getByRole("tablist")).toHaveCount(0);
  await expect(joss.getByText(words)).toBeVisible();
});

test("a writer whose text reads as not watched is shown their own words and “I watched it”, which is saved at once", async ({ page }) => {
  const film = await addFilm(961004, "Quiet Engine");
  const words = "Quiet Engine. Fell asleep ten minutes in, the engine room hum did it. Loved the hum.";
  await join(page, "rt_kit@example.com", film);
  const review = await writeReview(page, words);
  await check(review, { film: "Quiet Engine", reaction: "Loved the hum", specific: "the engine room hum", notWatched: "Fell asleep ten minutes in" });

  await page.goto(`/reviews/${review}`);
  const hers = page.getByRole("region", { name: "The review check" });
  await expect(hers.getByText("“Fell asleep ten minutes in” reads as not watching it, so your rating isn’t in the Everyone score.")).toBeVisible();
  await expect(hers.getByRole("heading", { name: "In Reviews" })).toBeVisible();
  // The one phrase read that way is the only one of hers the check repeats.
  await expect(hers.getByText(/Loved the hum|the engine room hum|Not found/)).toHaveCount(0);

  await hers.getByRole("button", { name: "I watched it" }).click();
  await expect(hers.getByText(/reads as not watching it/)).toHaveCount(0);
  await expect(hers.getByRole("button", { name: "I watched it" })).toHaveCount(0);
  expect(await sql`select 1 as said from review_watched where log_id = ${review}`).toEqual([{ said: 1 }]);
  // It holds after a reload, and the rest of what she is shown is as it was.
  await page.reload();
  await expect(hers.getByRole("heading", { name: "In Reviews" })).toBeVisible();
  await expect(hers.getByText(/reads as not watching it/)).toHaveCount(0);
});
