import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import postgres from "postgres";

// A person's own lists where they are kept in the account, in a real browser against a real database. See
// playwright.account.config.ts. Every test uses people and films of its own, because they share one database.
// Every person, film and list is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const LISTS_ROUTE = "**/api/v1/me/lists**";

// Sign-ins are counted by the network address they come from ("sign-in" in RATE_LIMITS), so every spec in this
// folder comes from a made-up address of its own. A second browser a test opens needs the same header.
const FROM_ELSEWHERE = { "x-real-ip": "203.0.113.35" };
test.use({ extraHTTPHeaders: FROM_ELSEWHERE });

/**
 * Puts a made-up film in the database, as if somebody had opened it before. This copy of the site has no TMDB
 * token, so it cannot fetch a film, and a list can only hold a film the database has.
 */
async function addFilm(tmdbId: number, title: string): Promise<string> {
  await sql`insert into films (tmdb_id, title, year, release_date) values (${tmdbId}, ${title}, 2019, '2019-05-25') on conflict (tmdb_id) do nothing`;
  return `/films/tmdb-${tmdbId}`;
}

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

/** What a browser held from before accounts kept lists: somebody's list, perhaps not this person's. */
const LEFT_IN_BROWSER = JSON.stringify([
  {
    id: "5b1d2c3e-0000-4000-8000-00000000be4e",
    name: "Somebody else’s secret list",
    description: "Not for this person’s eyes",
    ranked: false,
    createdAt: "2026-01-05T10:00:00.000Z",
    updatedAt: "2026-01-05T10:00:00.000Z",
    entries: [{ film: { filmId: "tmdb-1", title: "A film only they listed", inCatalogue: false, tmdbId: 1 }, note: "A note only they wrote", addedAt: "2026-01-05T10:00:00.000Z" }],
  },
]);

/**
 * Puts a list in this browser's storage before any page runs, and records every time a page reads, writes or
 * removes the lists' key from then on, on every page of the context.
 */
async function plantAndWatch(context: BrowserContext): Promise<string[]> {
  const touched: string[] = [];
  await context.exposeBinding("listsKeyTouched", (_source, what: string) => void touched.push(what));
  await context.addInitScript((kept) => {
    const KEY = "lists:v1";
    const real = { get: Storage.prototype.getItem, set: Storage.prototype.setItem, remove: Storage.prototype.removeItem };
    if (real.get.call(localStorage, KEY) === null) real.set.call(localStorage, KEY, kept);
    const tell = (what: string) => void (window as unknown as { listsKeyTouched: (what: string) => Promise<void> }).listsKeyTouched(what);
    Storage.prototype.getItem = function (key) {
      if (key === KEY) tell("read");
      return real.get.call(this, key);
    };
    Storage.prototype.setItem = function (key, value) {
      if (key === KEY) tell("write");
      return real.set.call(this, key, value);
    };
    Storage.prototype.removeItem = function (key) {
      if (key === KEY) tell("remove");
      return real.remove.call(this, key);
    };
  }, LEFT_IN_BROWSER);
  return touched;
}

const listsSection = (page: Page) => page.getByRole("region", { name: "Lists" });
const rows = (page: Page) => page.locator("[data-film]").getByRole("heading");
/** Resolves with the answer to the next write of a list. */
const nextWrite = (page: Page, method: string) =>
  page.waitForResponse((response) => response.url().includes("/api/v1/me/lists") && response.request().method() === method);

const listsOf = (username: string) =>
  sql`select lists.id, name, description, ranked, only_me from lists join profiles on profiles.id = user_id where username = ${username} order by name`;
const filmsOf = (listId: string) =>
  sql`select title, position, note from list_films join films on films.id = film_id where list_id = ${listId} order by position`;

test("making a list, adding films, a new order, a note and deleting are each still there after a reload and in a second browser, and the browser's own lists are never touched", async ({ page, context, browser }) => {
  const [orbit, motel, harbour] = await Promise.all([addFilm(970_001, "A Quiet Orbit"), addFilm(970_002, "Motel Hours"), addFilm(970_003, "Harbour Lights")]);
  const touched = await plantAndWatch(context);
  await join(page, "lena_lists@example.com", "/profile");
  await expect(listsSection(page).getByText("No lists yet")).toBeVisible();

  // Make a list, on the profile.
  await listsSection(page).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill("Night films");
  await page.getByLabel("Description (optional)").fill("For after midnight");
  let saved = nextWrite(page, "POST");
  await page.getByRole("button", { name: "Create list" }).click();
  expect((await saved).status()).toBe(201);
  await expect(listsSection(page).getByRole("link", { name: /Night films/ })).toBeVisible();
  const [made] = await listsOf("lena_lists");
  expect(made).toMatchObject({ name: "Night films", description: "For after midnight", ranked: false, only_me: true });

  // Add three films, each from its own page.
  for (const [path, title] of [[orbit, "A Quiet Orbit"], [motel, "Motel Hours"], [harbour, "Harbour Lights"]]) {
    await page.goto(path);
    await page.getByRole("button", { name: "Add to a list" }).click();
    saved = nextWrite(page, "PUT");
    await page.getByRole("checkbox", { name: "Night films" }).check();
    expect((await saved).status()).toBe(200);
    await expect(page.getByRole("button", { name: "In 1 list" })).toBeVisible();
    expect((await filmsOf(made.id)).at(-1)?.title).toBe(title);
  }

  // After a reload the list comes from the account, with its films in the order they were added.
  await page.goto(`/lists/${made.id}`);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Night films" })).toBeVisible();
  await expect(page.getByText("For after midnight")).toBeVisible();
  await expect(rows(page)).toHaveText(["A Quiet Orbit", "Motel Hours", "Harbour Lights"]);

  // A new order, a note, and one film taken out.
  saved = nextWrite(page, "PUT");
  await page.getByRole("button", { name: "Move Harbour Lights up" }).click();
  await saved;
  await page.getByRole("button", { name: "Add a note on Motel Hours" }).click();
  await page.getByLabel("Why is this film in the list?").fill("The neon");
  saved = nextWrite(page, "PUT");
  await page.getByRole("button", { name: "Save note" }).click();
  await saved;
  saved = nextWrite(page, "PUT");
  await page.getByRole("button", { name: "Remove A Quiet Orbit from the list" }).click();
  expect((await saved).status()).toBe(200);
  expect(await filmsOf(made.id)).toEqual([
    { title: "Harbour Lights", position: 0, note: "" },
    { title: "Motel Hours", position: 1, note: "The neon" },
  ]);

  // The name and the ranking.
  await page.getByRole("button", { name: "Edit list" }).click();
  await page.getByRole("dialog", { name: "Edit list" }).getByLabel("Name", { exact: true }).fill("Night films, ranked");
  await page.getByRole("checkbox", { name: "Ranked" }).check();
  saved = nextWrite(page, "PATCH");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).status()).toBe(200);

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Night films, ranked" })).toBeVisible();
  await expect(rows(page)).toHaveText(["Harbour Lights", "Motel Hours"]);
  await expect(page.getByText("The neon")).toBeVisible();
  await expect(page.getByText("2 films, ranked")).toBeVisible();

  // The same person in a browser that has never seen this one.
  const second = await (await browser.newContext({ extraHTTPHeaders: FROM_ELSEWHERE })).newPage();
  await signIn(second, "lena_lists@example.com", `/lists/${made.id}`);
  await expect(second.getByRole("heading", { level: 1, name: "Night films, ranked" })).toBeVisible();
  await expect(rows(second)).toHaveText(["Harbour Lights", "Motel Hours"]);
  await expect(second.getByText("The neon")).toBeVisible();
  await second.goto("/profile");
  await expect(listsSection(second).getByRole("link", { name: /Night films, ranked/ })).toBeVisible();

  // No screen offers to show a list to anyone else: the window that edits a list has one choice, the ranking.
  await page.getByRole("button", { name: "Edit list" }).click();
  await expect(page.getByRole("dialog").getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByRole("dialog").getByRole("checkbox", { name: "Ranked" })).toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect((await listsOf("lena_lists"))[0].only_me).toBe(true);

  // Deleting it, and the profile it goes back to does not show it again.
  await page.getByRole("button", { name: "Delete list" }).click();
  saved = nextWrite(page, "DELETE");
  await page.getByRole("dialog").getByRole("button", { name: "Delete list" }).click();
  expect((await saved).status()).toBe(200);
  await expect(page).toHaveURL("/profile");
  await expect(listsSection(page).getByText("No lists yet")).toBeVisible();
  expect(await listsOf("lena_lists")).toHaveLength(0);
  expect(await sql`select 1 from list_films where list_id = ${made.id}`).toHaveLength(0);
  await second.reload();
  await expect(listsSection(second).getByText("No lists yet")).toBeVisible();
  await second.goto(`/lists/${made.id}`);
  await expect(second.getByRole("heading", { level: 1, name: "This list wasn’t found" })).toBeVisible();

  // What this browser held from before was never read, written or removed, and none of it reached a page.
  expect(touched).toEqual([]);
  await page.goto("/profile");
  await expect(listsSection(page).getByText("No lists yet")).toBeVisible();
  await expect(page.getByText("Somebody else’s secret list")).toHaveCount(0);
  await page.goto("/lists/5b1d2c3e-0000-4000-8000-00000000be4e");
  await expect(page.getByRole("heading", { level: 1, name: "This list wasn’t found" })).toBeVisible();
  await expect(page.getByText(/secret list|only they/)).toHaveCount(0);
  // And it is still there, exactly as it was left.
  expect(await page.evaluate(() => localStorage.getItem("lists:v1"))).toBe(LEFT_IN_BROWSER);
});

test("a change to a list is saved when the person opens another page before it has left the browser", async ({ page }) => {
  const [tide, glass] = await Promise.all([addFilm(970_021, "Slow Tide"), addFilm(970_022, "Glass Hour")]);
  await join(page, "dara_lists@example.com", "/profile");
  await listsSection(page).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill("Leaving");
  let saved = nextWrite(page, "POST");
  await page.getByRole("button", { name: "Create list" }).click();
  await saved;
  const [made] = await listsOf("dara_lists");
  for (const path of [tide, glass]) {
    await page.goto(path);
    await page.getByRole("button", { name: "Add to a list" }).click();
    saved = nextWrite(page, "PUT");
    await page.getByRole("checkbox", { name: "Leaving" }).check();
    await saved;
  }
  await page.goto(`/lists/${made.id}`);
  await expect(rows(page)).toHaveText(["Slow Tide", "Glass Hour"]);

  // The save waits in the browser, as it does on a slow connection, until the person is on another page.
  let nowSend = () => {};
  const onAnotherPage = new Promise<void>((resolve) => (nowSend = resolve));
  let nowHeld = () => {};
  const held = new Promise<void>((resolve) => (nowHeld = resolve));
  await page.route(LISTS_ROUTE, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    nowHeld();
    await onAnotherPage;
    // A request the browser gave up when the page went cannot be sent on. Then nothing is saved, and the test says so below.
    await route.continue().catch(() => {});
  });
  await page.getByRole("button", { name: "Move Glass Hour up" }).click();
  // The list shows the change at once.
  await expect(rows(page)).toHaveText(["Glass Hour", "Slow Tide"]);
  await held;
  await page.goto("/films");
  await expect(page).toHaveURL("/films");
  nowSend();

  await expect.poll(async () => (await filmsOf(made.id)).map((film) => film.title)).toEqual(["Glass Hour", "Slow Tide"]);
  await page.unroute(LISTS_ROUTE);
  await page.goto(`/lists/${made.id}`);
  await expect(rows(page)).toHaveText(["Glass Hour", "Slow Tide"]);
});

test("a refused write is taken back with the reason, and lists that did not load say so with a way to try again", async ({ page }) => {
  const film = await addFilm(970_010, "Paper Moonlight");
  await join(page, "omar_lists@example.com", "/profile");
  await listsSection(page).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill("Kept");
  const made = nextWrite(page, "POST");
  await page.getByRole("button", { name: "Create list" }).click();
  await made;

  // The server refuses the next new list. It shows at once, and is gone again with the reason once the answer is in.
  const refusal = "You have as many lists as an account holds. Delete one first.";
  await page.route(LISTS_ROUTE, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.fulfill({ status: 409, json: { error: refusal } });
  });
  await listsSection(page).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill("Refused");
  await page.getByRole("button", { name: "Create list" }).click();
  await expect(listsSection(page).getByRole("link", { name: /Refused/ })).toBeVisible();
  // The window stays as it was written, with the reason by its button, and the reason is still there once it is closed.
  const refused = page.getByRole("dialog", { name: "New list" });
  await expect(refused.getByRole("alert")).toHaveText(refusal);
  await expect(refused.getByRole("textbox", { name: "Name" })).toHaveValue("Refused");
  await refused.getByRole("button", { name: "Cancel" }).click();
  await expect(listsSection(page).getByRole("alert")).toHaveText(refusal);
  await expect(listsSection(page).getByRole("link", { name: /Refused/ })).toHaveCount(0);
  await expect(listsSection(page).getByRole("link", { name: /Kept/ })).toBeVisible();
  expect((await listsOf("omar_lists")).map((list) => list.name)).toEqual(["Kept"]);
  await page.unroute(LISTS_ROUTE);

  // A film that cannot be added: the tick is taken back, in the window, with the server's line.
  await page.goto(film);
  await page.route(LISTS_ROUTE, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    await route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } });
  });
  await page.getByRole("button", { name: "Add to a list" }).click();
  await page.getByRole("checkbox", { name: "Kept" }).check();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("The site didn’t answer. Nothing was changed. Try again.");
  await expect(page.getByRole("checkbox", { name: "Kept" })).not.toBeChecked();
  expect(await sql`select 1 from list_films join lists on lists.id = list_id where name = 'Kept'`).toHaveLength(0);
  await page.unroute(LISTS_ROUTE);

  // The account cannot be read: no lists are shown, and never "No lists yet".
  await page.route(LISTS_ROUTE, (route) => route.abort());
  await page.goto("/profile");
  await expect(listsSection(page).getByText("Your lists didn’t load.")).toBeVisible();
  await expect(listsSection(page).getByText("No lists yet")).toHaveCount(0);
  await expect(listsSection(page).getByRole("button", { name: "New list" })).toHaveCount(0);
  await page.unroute(LISTS_ROUTE);
  await listsSection(page).getByRole("button", { name: "Try again" }).click();
  await expect(listsSection(page).getByRole("link", { name: /Kept/ })).toBeVisible();
  await expect(listsSection(page).getByText("Your lists didn’t load.")).toHaveCount(0);
});

test("a made-up download with lists puts them in the account, only for their owner, and undo removes exactly those", async ({ page }) => {
  await Promise.all([addFilm(970_020, "Salt Road"), addFilm(970_021, "The Long Field"), addFilm(970_022, "Winter Ferry")]);
  const entry = (tmdbId: number, title: string, note = "") => ({
    film: { filmId: `tmdb-${tmdbId}`, title, inCatalogue: true, year: 2019, tmdbId },
    note,
    addedAt: "2026-11-02T09:00:00.000Z",
  });
  const list = (id: string, name: string, entries: unknown[], ranked = false) => ({
    id,
    name,
    description: name === "Road films" ? "Mostly driving" : "",
    ranked,
    createdAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
    entries,
  });
  const download = {
    formatVersion: 1,
    exportedAt: "2026-12-20T10:00:00.000Z",
    logs: [],
    wantToWatch: [],
    lists: [
      list("6c2e3d4f-0000-4000-8000-00000000a001", "Road films", [entry(970_020, "Salt Road", "The last shot"), entry(970_021, "The Long Field")], true),
      list("6c2e3d4f-0000-4000-8000-00000000a002", "Cold ones", [entry(970_022, "Winter Ferry")]),
    ],
  };

  await join(page, "vera_lists@example.com", "/profile");
  // A list of her own, made before the import. The undo must leave it alone.
  await listsSection(page).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill("Her own list");
  const made = nextWrite(page, "POST");
  await page.getByRole("button", { name: "Create list" }).click();
  await made;

  await page.goto("/import");
  await page.locator('input[type="file"]').setInputFiles({ name: "halation.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(download)) });
  await page.getByRole("button", { name: "Put these back" }).click();
  await expect.poll(async () => (await listsOf("vera_lists")).map((one) => one.name)).toEqual(["Cold ones", "Her own list", "Road films"]);
  const kept = await listsOf("vera_lists");
  // Every list is only its owner's to read.
  expect(kept.map((one) => one.only_me)).toEqual([true, true, true]);
  expect(kept[2]).toMatchObject({ id: "6c2e3d4f-0000-4000-8000-00000000a001", description: "Mostly driving", ranked: true });
  await expect.poll(() => filmsOf(kept[2].id)).toEqual([
    { title: "Salt Road", position: 0, note: "The last shot" },
    { title: "The Long Field", position: 1, note: "" },
  ]);
  await expect.poll(() => filmsOf(kept[0].id)).toEqual([{ title: "Winter Ferry", position: 0, note: "" }]);
  // Nothing says the lists are in this browser: they are not.
  await expect(page.getByText(/lists are kept in this browser/)).toHaveCount(0);

  // After a reload they come from the account.
  await page.goto("/profile");
  await page.reload();
  await expect(listsSection(page).getByRole("link", { name: /Road films/ })).toBeVisible();
  await expect(listsSection(page).getByRole("link", { name: /Cold ones/ })).toBeVisible();

  // Undo, on the Account screen, takes out the two lists the import made, and nothing else.
  await page.goto("/profile/account");
  await page.getByRole("button", { name: "Undo this import" }).click();
  await page.getByRole("button", { name: "Remove them" }).click();
  await expect.poll(async () => (await listsOf("vera_lists")).map((one) => one.name)).toEqual(["Her own list"]);
  await page.goto("/profile");
  await expect(listsSection(page).getByRole("link", { name: /Her own list/ })).toBeVisible();
  await expect(listsSection(page).getByRole("link", { name: /Road films/ })).toHaveCount(0);
  await page.reload();
  await expect(listsSection(page).getByRole("link", { name: /Her own list/ })).toBeVisible();
  await expect(listsSection(page).getByRole("link")).toHaveCount(1);
});

test("the list window names a list and fills it from the search in one save, marks the film the account did not take, and the list's posters and titles open their films", async ({ page, browser }) => {
  await Promise.all([addFilm(970_030, "Glass Harbour"), addFilm(970_031, "Glass Orchard"), addFilm(970_032, "Glass Canal")]);
  // This copy of the site has no TMDB token, so the search is answered here. The last film is one the database
  // does not have and cannot fetch: the account will not take it.
  const found = [[970_030, "Glass Harbour"], [970_031, "Glass Orchard"], [970_032, "Glass Canal"], [970_039, "Glass Nowhere"]] as const;
  await page.route("**/api/v1/films?**", (route) =>
    route.fulfill({ json: { films: found.map(([tmdbId, title]) => ({ id: `tmdb-${tmdbId}`, title, year: 2019, director: "", tmdbId })), more: false } }),
  );
  const press = (title: string) => page.getByRole("dialog").locator("button[aria-pressed]").and(page.getByRole("button", { name: new RegExp(`^${title}`) }));
  const picked = page.getByRole("list", { name: "Films in this list" }).getByRole("button");

  await join(page, "nora_lists@example.com", "/profile");
  await listsSection(page).getByRole("button", { name: "New list" }).click();
  const window = page.getByRole("dialog", { name: "New list" });
  await window.getByRole("textbox", { name: "Name" }).fill("Glass films");
  await window.getByRole("textbox", { name: "Description (optional)" }).fill("Seen through a window");
  await press("Glass Harbour").click();
  await press("Glass Nowhere").click();
  await press("Glass Orchard").click();
  await expect(picked).toHaveCount(3);
  // Nothing is sent until the list is saved.
  expect(await listsOf("nora_lists")).toHaveLength(0);

  // One save: the list, then its films. The film the account did not take is marked, and the window stays.
  const sent = nextWrite(page, "PUT");
  await window.getByRole("button", { name: "Create list" }).click();
  expect((await sent).status()).toBe(200);
  await expect(window.getByRole("button", { name: "Remove Glass Nowhere, 2019, not added" })).toBeVisible();
  await expect(window.getByRole("alert")).toBeVisible();
  await expect(window).toBeVisible();
  const [made] = await listsOf("nora_lists");
  expect(made).toMatchObject({ name: "Glass films", description: "Seen through a window", only_me: true });
  expect((await filmsOf(made.id)).map((film) => film.title)).toEqual(["Glass Harbour", "Glass Orchard"]);

  // Without that film the same button saves and the window closes. No second list is made.
  await window.getByRole("button", { name: "Remove Glass Nowhere, 2019, not added" }).click();
  await window.getByRole("button", { name: "Create list" }).click();
  await expect(window).toBeHidden();
  await expect(listsSection(page).getByRole("alert")).toHaveCount(0);
  expect(await listsOf("nora_lists")).toHaveLength(1);

  // The list's own page: a film's poster and its title each open the film.
  await page.goto(`/lists/${made.id}`);
  await expect(rows(page)).toHaveText(["Glass Harbour", "Glass Orchard"]);
  const row = page.locator("[data-film]").first();
  await expect(row.getByRole("link", { name: "Glass Harbour", exact: true })).toHaveAttribute("href", "/films/tmdb-970030");
  await expect(row.getByRole("link", { name: "Glass Harbour (2019)" })).toHaveAttribute("href", "/films/tmdb-970030");
  await row.getByRole("link", { name: "Glass Harbour (2019)" }).click();
  await expect(page).toHaveURL("/films/tmdb-970030");
  await expect(page.getByRole("heading", { level: 1, name: "Glass Harbour" })).toBeVisible();
  await page.goBack();

  // "Add films" opens the same window on the search. The films already in the list are ticked.
  await page.getByRole("button", { name: "Add films" }).click();
  const editing = page.getByRole("dialog", { name: "Edit list" });
  await expect(page.getByRole("searchbox", { name: "Search films to add" })).toBeFocused();
  await expect(press("Glass Harbour")).toHaveAttribute("aria-pressed", "true");
  await expect(press("Glass Canal")).toHaveAttribute("aria-pressed", "false");
  await press("Glass Canal").click();
  await press("Glass Harbour").click();
  const saved = nextWrite(page, "PUT");
  await editing.getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(editing).toBeHidden();
  await expect(rows(page)).toHaveText(["Glass Orchard", "Glass Canal"]);
  expect((await filmsOf(made.id)).map((film) => film.title)).toEqual(["Glass Orchard", "Glass Canal"]);

  // In a browser that has never seen this one.
  const second = await (await browser.newContext({ extraHTTPHeaders: FROM_ELSEWHERE })).newPage();
  await signIn(second, "nora_lists@example.com", `/lists/${made.id}`);
  await expect(rows(second)).toHaveText(["Glass Orchard", "Glass Canal"]);
});
