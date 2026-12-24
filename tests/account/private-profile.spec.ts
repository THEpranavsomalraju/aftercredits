import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins and visitors' reads are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these
// tests uses a made-up address of its own, so one file cannot use up another's.
const ADDRESS = "203.0.113.47";
test.use({ extraHTTPHeaders: { "x-real-ip": ADDRESS } });

// The switch on the Account page that hides a person's profile, favourites and lists from visitors who are not
// signed in (#321). See playwright.account.config.ts. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const SWITCH = "Hide my profile from people without an account";
const ROUTE = "/api/v1/me/profile/visitors";

/** Makes an account on the join page, chooses a username (the first part of the email), and lands on `next`. */
async function join(page: Page, email: string, name: string, next: string) {
  await page.goto(`/join?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(next);
}

/** A browser of its own, with nobody signed in until it joins. */
async function another(browser: Browser): Promise<Page> {
  return (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ADDRESS } })).newPage();
}

/** Gives a person a log with a review, a favourite and a public list. Gives the list's id. */
async function fill(username: string): Promise<string> {
  const [{ id }] = await sql`select id from profiles where username = ${username}`;
  const [{ id: film }] = await sql`insert into films (tmdb_id, title, year) values (943001, 'Lantern Ferry', 1968)
    on conflict (tmdb_id) do update set title = excluded.title returning id`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review) values (${id}, ${film}, '2026-12-12', 4, 'The crossing takes the whole film, and it should.')`;
  await sql`insert into favourites (user_id, film_id, position) values (${id}, ${film}, 0)`;
  const [{ id: list }] = await sql`insert into lists (user_id, name, only_me) values (${id}, 'Films on water', false) returning id`;
  await sql`insert into list_films (list_id, film_id, position, note) values (${list}, ${film}, 0, '')`;
  return list as string;
}

const main = (page: Page) => page.getByRole("main");
const hiddenInDatabase = async (username: string) => (await sql`select hidden_from_visitors from profiles where username = ${username}`)[0].hidden_from_visitors;

/** What a visitor is given at an address: the status, the tab's title and the page's main part. */
async function seenAt(page: Page, path: string) {
  const answer = await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return { status: answer!.status(), title: await page.title(), main: await main(page).innerHTML() };
}

test("a person hides their profile from visitors without an account, signed-in readers still see it, and turning it off brings it back", async ({ page, browser }) => {
  await join(page, "priv_mara@example.com", "Mara Lindqvist", "/profile/account");
  const list = await fill("priv_mara");
  const hers = ["/@priv_mara", "/people/priv_mara", `/@priv_mara/lists/${list}`];

  // Off until she turns it on, and a visitor opens her page.
  await expect(main(page).getByRole("heading", { level: 3, name: "Privacy" })).toBeVisible();
  const hide = page.getByRole("switch", { name: SWITCH });
  await expect(hide).not.toBeChecked();
  expect(await hiddenInDatabase("priv_mara")).toBe(false);

  const visitor = await another(browser);
  await visitor.goto("/@priv_mara");
  await expect(visitor.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();
  await expect(main(visitor).getByText("Lantern Ferry").first()).toBeVisible();
  await visitor.goto(`/@priv_mara/lists/${list}`);
  await expect(visitor.getByRole("heading", { level: 2, name: "Films on water" })).toBeVisible();
  const nobody = await seenAt(visitor, "/@priv_nobody_has_this");
  expect(nobody.title).toContain("Person not found");
  expect(nobody.main).toContain("That person isn’t here");

  // On: it saves as it is changed, and is still on after the page is opened again.
  const saved = page.waitForResponse((response) => response.url().endsWith(ROUTE) && response.request().method() === "PUT");
  await hide.click();
  const answer = await saved;
  expect(answer.status()).toBe(200);
  expect(await answer.json()).toEqual({ hiddenFromVisitors: true });
  await expect(hide).toBeChecked();
  expect(await hiddenInDatabase("priv_mara")).toBe(true);
  await page.reload();
  await expect(page.getByRole("switch", { name: SWITCH })).toBeChecked();

  // A visitor now gets, at each of her addresses, exactly what a username nobody has gives.
  for (const path of hers) {
    expect(await seenAt(visitor, path), path).toEqual(nobody);
    expect(await visitor.content(), path).not.toMatch(/Mara Lindqvist|Lantern Ferry|Films on water|The crossing takes/);
  }
  expect(await seenAt(visitor, `/@priv_nobody_has_this/lists/${list}`)).toEqual(nobody);

  // A signed-in reader sees her page, her favourite and her list as before.
  const reader = await another(browser);
  await join(reader, "priv_tess@example.com", "Tess", "/@priv_mara");
  await expect(reader.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();
  await expect(main(reader).getByRole("heading", { level: 2, name: "Favourites" })).toBeVisible();
  await expect(main(reader).getByText("The crossing takes the whole film, and it should.")).toBeVisible();
  await reader.goto(`/@priv_mara/lists/${list}`);
  await expect(reader.getByRole("heading", { level: 2, name: "Films on water" })).toBeVisible();
  for (const route of ["/favourites", "/lists", "/logs", "/reviews"]) {
    expect((await reader.request.get(`/api/v1/people/priv_mara${route}`)).status(), route).toBe(200);
  }

  // Nobody can turn another person's switch: the reader's own request changes the reader's row only.
  const theirs = await reader.request.put(ROUTE, { data: { hiddenFromVisitors: false, username: "priv_mara" } });
  expect(theirs.status()).toBe(400);
  expect((await reader.request.put(ROUTE, { data: { hiddenFromVisitors: true } })).status()).toBe(200);
  expect(await hiddenInDatabase("priv_tess")).toBe(true);
  expect(await hiddenInDatabase("priv_mara")).toBe(true);
  // And a visitor cannot turn anything.
  expect((await visitor.request.put(ROUTE, { data: { hiddenFromVisitors: false } })).status()).toBe(401);
  expect(await hiddenInDatabase("priv_mara")).toBe(true);

  // Her own profile opens as it did.
  await page.goto("/profile");
  await expect(page.getByText("@priv_mara").first()).toBeVisible();

  // Off again: the page is back for a visitor at once.
  await page.goto("/profile/account");
  const turnedOff = page.waitForResponse((response) => response.url().endsWith(ROUTE) && response.request().method() === "PUT");
  await page.getByRole("switch", { name: SWITCH }).click();
  expect(await (await turnedOff).json()).toEqual({ hiddenFromVisitors: false });
  await expect(page.getByRole("switch", { name: SWITCH })).not.toBeChecked();
  await visitor.goto("/@priv_mara");
  await expect(visitor.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();
  await visitor.goto(`/@priv_mara/lists/${list}`);
  await expect(visitor.getByRole("heading", { level: 2, name: "Films on water" })).toBeVisible();

  await visitor.context().close();
  await reader.context().close();
});

test("a switch that didn't save goes back and says so, and the promises page says the switch exists", async ({ page }) => {
  await join(page, "priv_sol@example.com", "Sol Ferreira", "/profile/account");
  const hide = page.getByRole("switch", { name: SWITCH });
  await page.route(`**${ROUTE}`, (route) => route.abort());
  await hide.click();
  await expect(main(page).getByRole("alert")).toHaveText("That didn’t save. Try again.");
  await expect(hide).not.toBeChecked();
  expect(await hiddenInDatabase("priv_sol")).toBe(false);

  await page.unroute(`**${ROUTE}`);
  const saved = page.waitForResponse((response) => response.url().endsWith(ROUTE) && response.request().method() === "PUT");
  await hide.click();
  expect((await saved).status()).toBe(200);
  await expect(hide).toBeChecked();
  await expect(main(page).getByRole("alert")).toHaveCount(0);
  expect(await hiddenInDatabase("priv_sol")).toBe(true);

  await page.goto("/promises");
  await expect(page.getByText("Part of your profile can be seen without an account, unless you turn that off.")).toBeVisible();
});
