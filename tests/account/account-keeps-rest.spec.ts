import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Favourites, double bills and calls are kept in the person's account (#229): made in one browser, they are there
// in another, and nothing of them is put in a browser's storage. A call is the person's alone.
// See playwright.account.config.ts. Every person and film is made up.

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
const ADDRESS = { "x-real-ip": "203.0.113.129" };
test.use({ extraHTTPHeaders: ADDRESS });

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const LOVED = { tmdbId: 985_001, title: "A Film Kept Everywhere", year: 1971 };
const SECOND = { tmdbId: 985_002, title: "The Film It Plays With", year: 1974 };
const CALLED = { tmdbId: 985_003, title: "A Film Not Seen Yet", year: 1982 };
const LINE = "Two rooms nobody leaves.";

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

const favourites = (page: Page) => page.getByRole("region", { name: "Favourites" });
const doubleBills = (page: Page) => page.getByRole("region", { name: "Double bills" });
const record = (page: Page) => page.getByRole("region", { name: "On the record" });
const favourite = (page: Page) => page.getByRole("button", { name: /favourites/ });
const bill = (page: Page) => doubleBills(page).getByRole("listitem", { name: `${LOVED.title} and ${SECOND.title}` });

/** Resolves once the account has answered a write under `path` with "saved". */
const saved = (page: Page, path: string) =>
  page.waitForResponse((response) => new URL(response.url()).pathname === `/api/v1/me/${path}` && response.request().method() !== "GET" && response.ok());

/** Everything this browser keeps under the keys the three were kept under before the account kept them. */
const keptInBrowser = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((key) => /^(favourites|double-bills|record):v1/.test(key)));

test("a favourite, a double bill and a call made in one browser are there in another, and a call is shown to nobody else", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const rows = [LOVED, SECOND, CALLED].map((film) => ({ tmdb_id: film.tmdbId, title: film.title, year: film.year, release_date: `${film.year}-05-25`, runtime: 95 }));
  await sql`insert into films ${sql(rows)} on conflict (tmdb_id) do nothing`;
  // This copy of the site has no TMDB token, so the search for the second film is answered here, as TMDB answers.
  await page.route("**/api/v1/films?**", (route) =>
    route.fulfill({ json: { films: [{ id: `tmdb-${SECOND.tmdbId}`, title: SECOND.title, year: SECOND.year, director: "", tmdbId: SECOND.tmdbId }], more: false } }),
  );

  // In the first browser: a favourite and a double bill from one film's page, and a call from another's.
  await join(page, "nell_keeps@example.com", `/films/tmdb-${LOVED.tmdbId}`);
  let answer = saved(page, "favourites");
  await favourite(page).click();
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "true");
  await answer;

  answer = saved(page, "double-bills");
  await page.getByRole("button", { name: "Pair this film" }).click();
  const window = page.getByRole("dialog", { name: "Programme a double bill" });
  await window.getByRole("button", { name: `${SECOND.title}, ${SECOND.year}` }).click();
  await window.getByRole("textbox", { name: "What links them?" }).fill(LINE);
  await window.getByRole("button", { name: "Add double bill" }).click();
  await expect(page.getByText("Paired with")).toContainText(SECOND.title);
  await answer;

  await page.goto(`/films/tmdb-${CALLED.tmdbId}`);
  answer = saved(page, "record/batch");
  await page.getByRole("button", { name: "Call it" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await expect(page.getByText(/^Called /)).toBeVisible();
  await answer;
  // The account has them, as hers.
  const [kept] = await sql`
    select (select count(*)::int from favourites where user_id = profiles.id) as favourites,
      (select count(*)::int from double_bills where user_id = profiles.id) as bills,
      (select mine::float from record_entries where user_id = profiles.id) as call
    from profiles where username = 'nell_keeps'`;
  expect(kept).toEqual({ favourites: 1, bills: 1, call: 4 });
  // And this browser keeps none of them.
  expect(await keptInBrowser(page)).toEqual([]);

  // In a second browser, which has never seen her: all three are on her profile and on the films' pages.
  const second = await (await browser.newContext({ extraHTTPHeaders: ADDRESS })).newPage();
  await signIn(second, "nell_keeps@example.com", "/profile");
  await expect(favourites(second).getByText(LOVED.title)).toBeVisible();
  await expect(bill(second)).toBeVisible();
  await expect(bill(second).getByText(LINE)).toBeVisible();
  await expect(record(second).getByText(CALLED.title)).toBeVisible();
  await second.goto(`/films/tmdb-${LOVED.tmdbId}`);
  await expect(favourite(second)).toHaveAttribute("aria-pressed", "true");
  await expect(second.getByText("Paired with")).toContainText(SECOND.title);
  await second.goto(`/films/tmdb-${CALLED.tmdbId}`);
  await expect(second.getByText(/^Called /)).toBeVisible();
  await expect(second.getByRole("radio", { name: "4 stars" })).toBeChecked();
  expect(await keptInBrowser(second)).toEqual([]);

  // What she changes there is what the first browser shows when it looks again: the call is taken to 2 stars,
  // and the favourite is taken off.
  answer = saved(second, "record/batch");
  await second.getByRole("radio", { name: "2 stars" }).check({ force: true });
  await answer;
  await second.goto(`/films/tmdb-${LOVED.tmdbId}`);
  answer = saved(second, "favourites");
  await favourite(second).click();
  await expect(favourite(second)).toHaveAttribute("aria-pressed", "false");
  await answer;
  await page.reload();
  await expect(page.getByRole("radio", { name: "2 stars" })).toBeChecked();
  await page.goto("/profile");
  await expect(bill(page)).toBeVisible();
  await expect(record(page).getByText(CALLED.title)).toBeVisible();
  await expect(favourites(page).getByText(LOVED.title)).toHaveCount(0);

  // She makes the film a favourite again, for the next part.
  await second.goto(`/films/tmdb-${LOVED.tmdbId}`);
  answer = saved(second, "favourites");
  await favourite(second).click();
  await answer;

  // Another person reads her profile: her favourite is there, as part of the profile. Her call is not, anywhere,
  // and nothing she can ask for answers with it.
  const theirs = await (await browser.newContext({ extraHTTPHeaders: ADDRESS })).newPage();
  await join(theirs, "otto_reads@example.com", "/profile");
  await theirs.goto("/@nell_keeps");
  await expect(theirs.getByRole("heading", { level: 1, name: "Someone" })).toBeVisible();
  await expect(theirs.getByText(LOVED.title).first()).toBeVisible();
  await expect(theirs.getByText(CALLED.title)).toHaveCount(0);
  await expect(theirs.getByText("On the record")).toHaveCount(0);
  const asked = await theirs.evaluate(async () => {
    const texts: string[] = [];
    for (const route of ["/api/v1/me/record", "/api/v1/me/record?person=nell_keeps", "/api/v1/me/double-bills?username=nell_keeps", "/api/v1/people/nell_keeps/favourites"]) {
      texts.push(await (await fetch(route)).text());
    }
    return texts;
  });
  expect(JSON.parse(asked[0])).toMatchObject({ keptIn: "account", entries: [] });
  expect(JSON.parse(asked[1])).toMatchObject({ keptIn: "account", entries: [] });
  expect(JSON.parse(asked[2])).toMatchObject({ keptIn: "account", bills: [] });
  expect(asked.join("\n")).not.toContain(CALLED.title);
  // And his own profile holds nothing of hers.
  await theirs.goto("/profile");
  await expect(theirs.getByText("@otto_reads")).toBeVisible();
  await expect(favourites(theirs)).toBeVisible();
  await expect(theirs.getByText(LOVED.title)).toHaveCount(0);
  await expect(theirs.getByText(CALLED.title)).toHaveCount(0);
  await second.context().close();
  await theirs.context().close();
});

test("the favourite button takes no press until the favourites have been read, and then takes the film out", async ({ page }) => {
  await sql`insert into films ${sql({ tmdb_id: 985_020, title: "Read Before Pressed", year: 1968, release_date: "1968-05-25", runtime: 95 })} on conflict (tmdb_id) do nothing`;
  await join(page, "rhea_presses@example.com", "/films/tmdb-985020");
  let answer = saved(page, "favourites");
  await favourite(page).click();
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "true");
  await answer;

  // The account is slow to say what her favourites are. Until it has, the button cannot be pressed.
  let read = () => {};
  const hasRead = new Promise<void>((done) => (read = done));
  await page.route("**/api/v1/me/favourites", async (route) => {
    if (route.request().method() === "GET") await hasRead;
    await route.continue();
  });
  await page.goto("/films/tmdb-985020");
  await expect(favourite(page)).toBeDisabled();
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "false");

  // Once it has, the film is a favourite, and one press takes it out.
  read();
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "true");
  answer = saved(page, "favourites");
  await favourite(page).click();
  await expect(favourite(page)).toHaveAttribute("aria-pressed", "false");
  await answer;
  const [{ count }] = await sql`select count(*)::int from favourites where user_id = (select id from profiles where username = 'rhea_presses')`;
  expect(count).toBe(0);
});

test("what a browser kept before the account kept these is not shown, copied or deleted", async ({ page }) => {
  await sql`insert into films ${sql({ tmdb_id: 985_010, title: "Kept In The Account", year: 1990, release_date: "1990-05-25", runtime: 95 })} on conflict (tmdb_id) do nothing`;
  await join(page, "pia_before@example.com", "/films/tmdb-985010");
  const [{ id }] = await sql`select id from profiles where username = 'pia_before'`;
  // Under the plain keys, and under her own id: where a browser kept them before. Nobody can say whose they are.
  const film = { filmId: "tmdb-985011", tmdbId: 985_011, title: "Kept Before Anyone", inCatalogue: true };
  const before: Record<string, string> = {};
  for (const key of ["favourites:v1", `favourites:v1:${id}`]) before[key] = JSON.stringify([film]);
  for (const key of ["double-bills:v1", `double-bills:v1:${id}`]) {
    before[key] = JSON.stringify([{ id: "bill-one", first: film, second: { ...film, filmId: "tmdb-985012", tmdbId: 985_012, title: "Kept Before, Too" }, line: "From before.", createdAt: "2026-12-01T10:00:00.000Z" }]);
  }
  for (const key of ["record:v1", `record:v1:${id}`]) before[key] = JSON.stringify([{ film: { filmId: film.filmId, tmdbId: film.tmdbId, title: film.title }, mine: 2, madeAt: "2026-12-01T10:00:00.000Z" }]);
  await page.evaluate((kept) => {
    for (const [key, value] of Object.entries(kept)) localStorage.setItem(key, value);
  }, before);

  const answer = saved(page, "favourites");
  await favourite(page).click();
  await answer;
  await page.goto("/profile");
  await expect(favourites(page).getByText("Kept In The Account")).toBeVisible();
  await expect(doubleBills(page).getByRole("button", { name: "Programme a double bill" })).toBeVisible();
  await expect(page.getByText(/Kept Before/)).toHaveCount(0);
  await expect(page.getByText("From before.")).toHaveCount(0);

  // Nothing of it reached her account, and all of it is where it was.
  const [kept] = await sql`
    select (select count(*)::int from favourites where user_id = ${id}) as favourites,
      (select count(*)::int from double_bills where user_id = ${id}) as bills,
      (select count(*)::int from record_entries where user_id = ${id}) as calls`;
  expect(kept).toEqual({ favourites: 1, bills: 0, calls: 0 });
  expect(await page.evaluate((keys) => Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])), Object.keys(before))).toEqual(before);
});
