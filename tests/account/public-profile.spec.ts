import { createHmac } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins and visitors' reads are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these
// tests uses a made-up address of its own, so one file cannot use up another's.
const ADDRESS = "203.0.113.44";
test.use({ extraHTTPHeaders: { "x-real-ip": ADDRESS } });

// The public parts of a person's profile, at /@username, for a visitor who is not signed in (#297). See
// playwright.account.config.ts. Every test uses people and films of its own, because they share one database.
// Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** Signs in on the join page as it stands, and chooses a username (the first part of the email) when asked. */
async function signIn(page: Page, email: string, name = "Someone") {
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Makes an account for someone who is only read in a test: a browser of their own, signed in once. Gives their id. */
async function person(browser: Browser, email: string, name?: string): Promise<string> {
  const theirs = await (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ADDRESS } })).newPage();
  await theirs.goto("/join?next=%2Fpeople");
  await signIn(theirs, email, name);
  await expect(theirs).toHaveURL("/people");
  await theirs.context().close();
  const [{ id }] = await sql`select id from profiles where username = ${email.split("@")[0]}`;
  return id as string;
}

/** Puts a made-up film in the database, as if somebody had opened it before. This copy has no TMDB token. */
async function addFilm(tmdbId: number, title: string, year: number): Promise<string> {
  const [{ id }] = await sql`insert into films (tmdb_id, title, year) values (${tmdbId}, ${title}, ${year})
    on conflict (tmdb_id) do update set title = excluded.title returning id`;
  return id as string;
}

/** What a person keeps to themselves, in a test's data. None of it may reach a visitor's browser. */
const SECRETS = /Nobody is to know she saw this|Words she kept to herself|Ingrid from work|second-date|Prism Cinema|At the Prism|The Hidden Reel|Only I see this list/;
/** What only a signed-in reader's page says. None of it may be in a visitor's. */
const SIGNED_IN_ONLY = /films? logged|Whole log|Mara’s log|You and Mara|Mara on film|Thank|Not for me|Following|Log a film|Copy link/;

const LONG_REVIEW =
  "The lake keeps every secret but its own. " +
  "It holds each scene a beat longer than you expect and trusts you to stay, and mostly that is earned. ".repeat(8) +
  "The last shot is the one I went back for.";

/** A person with one of everything: what anyone may see, and every kind of thing nobody else may. Gives the id of her public list. */
async function fill(id: string, firstTmdbId: number): Promise<string> {
  const titles = ["Mirror Lake", "Paper Harbour", "Quarry Light", "Open Witness", "Salt and Telegraph", "Room and Mirror", "The Hidden Reel"];
  const films: string[] = [];
  for (const [at, title] of titles.entries()) films.push(await addFilm(firstTmdbId + at, title, 1970 + at));
  const [lake, harbour, quarry, witness, salt, room, hidden] = films;

  await sql`update profiles set pronouns = 'she/her', about = 'Projectionist. Mostly things made before I was born.', link = 'https://mara.example/writing' where id = ${id}`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, watched_with, tags, place, details_line) values
    (${id}, ${lake}, '2026-12-10', 4.5, ${LONG_REVIEW}, 'Ingrid from work', ${["second-date"]}, 'Prism Cinema', 'At the Prism, with Ingrid'),
    (${id}, ${harbour}, '2026-11-02', 3, '', 'Ingrid from work', ${["second-date"]}, 'Prism Cinema', 'At the Prism, with Ingrid'),
    (${id}, ${witness}, '2025-03-01', 5, '', null, ${[] as string[]}, null, null),
    (${id}, ${salt}, '2024-07-07', 2.5, '', null, ${[] as string[]}, null, null)`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, spoilers) values (${id}, ${quarry}, '2026-10-05', 4, 'He never left the quarry at all.', true)`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, review_private) values (${id}, ${room}, '2026-09-09', 2, 'Words she kept to herself.', true)`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, only_me) values (${id}, ${hidden}, '2026-12-20', 1, 'Nobody is to know she saw this.', true)`;
  await sql`insert into favourites (user_id, film_id, position) values (${id}, ${witness}, 0), (${id}, ${lake}, 1)`;
  const [{ id: open }] = await sql`insert into lists (user_id, name, description, only_me) values (${id}, 'Films I have projected', 'Every print, in the order I ran them.', false) returning id`;
  await sql`insert into list_films (list_id, film_id, position, note) values (${open}, ${lake}, 0, 'The reel change comes too soon.'), (${open}, ${salt}, 1, '')`;
  const [{ id: closed }] = await sql`insert into lists (user_id, name, only_me) values (${id}, 'Only I see this list', true) returning id`;
  await sql`insert into list_films (list_id, film_id, position, note) values (${closed}, ${hidden}, 0, '')`;
  return open as string;
}

/** The page is no wider than the screen, and nothing a person reads is set smaller than 12 pixels. */
async function expectFits(page: Page) {
  const { wider, smallest } = await page.evaluate(() => {
    let smallest = 100;
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (!walker.currentNode.textContent?.trim() || !parent || parent.closest(".sr-only") || parent.getClientRects().length === 0) continue;
      smallest = Math.min(smallest, parseFloat(getComputedStyle(parent).fontSize));
    }
    return { wider: document.documentElement.scrollWidth - window.innerWidth, smallest };
  });
  expect(wider).toBeLessThanOrEqual(0);
  expect(smallest).toBeGreaterThanOrEqual(12);
}

const main = (page: Page) => page.getByRole("main");

for (const width of [390, 1440, 2560]) {
  test(`a signed-out visitor reads a person's public parts at ${width} pixels, nothing else, and Follow leads to sign-in and back`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const name = `pub_mara_${width}`;
    const mara = await person(browser, `${name}@example.com`, "Mara Lindqvist");
    const list = await fill(mara, 940000 + width * 10);
    const address = `/@${name}`;

    // Signed out, the address opens, and stays as it was typed.
    const answer = await page.goto(address);
    await expect(page).toHaveURL(address);
    expect(answer!.status()).toBe(200);
    // It is kept by nobody between two visitors, and search engines are asked not to list it.
    expect(answer!.headers()["cache-control"]).toMatch(/private/);
    expect(answer!.headers()["cache-control"]).toMatch(/no-store/);
    expect(answer!.headers()["x-robots-tag"]).toBe("noindex");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

    await expect(page).toHaveTitle(new RegExp(`Mara Lindqvist \\(@${name}\\)`));
    await expect(page.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();
    await expect(main(page).getByText(`@${name} · she/her`)).toBeVisible();
    await expect(main(page).getByText("Projectionist. Mostly things made before I was born.")).toBeVisible();
    await expect(main(page).getByRole("link", { name: "mara.example/writing" })).toHaveAttribute("rel", "noopener nofollow");

    // The public sections, in order, and none of the rest.
    await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(
      width >= 1024 ? ["Favourites", "Recently watched", "Reviews", "Lists"] : ["Recently watched", "Favourites", "Reviews", "Lists"],
    );
    await expect(page.locator("body")).not.toContainText(SIGNED_IN_ONLY);
    // No links of the signed-in site, and no menu.
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "More" })).toHaveCount(0);
    await expect(page.getByRole("banner").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/join?next=${encodeURIComponent(address)}`);

    // What she watched lately: the newest five with a day, and never the one that is only hers.
    const recent = page.getByRole("region", { name: "Recently watched" });
    await expect(recent.getByRole("listitem")).toHaveCount(5);
    await expect(recent).toContainText("Mirror Lake");
    await expect(recent).not.toContainText("The Hidden Reel");

    // Nothing on the page leads to a page that needs an account: no film and no review is a link.
    await expect(page.locator('a[href^="/films"], a[href^="/reviews"], a[href*="/log"], a[href*="/shared"], a[href="/people"], a[href^="/profile"]')).toHaveCount(0);

    // Her reviews are read where they stand. A long one opens in place, and a spoiler stays covered until asked for.
    const reviews = page.getByRole("region", { name: "Reviews" });
    await expect(reviews.getByRole("article")).toHaveCount(2);
    await expect(reviews.getByText("This review contains spoilers.")).toBeVisible();
    await expect(reviews.getByText("He never left the quarry at all.")).toHaveCount(0);
    const words = reviews.getByText(/^The lake keeps every secret but its own\./);
    const cut = () => words.evaluate((element) => element.scrollHeight > element.clientHeight + 1);
    expect(await cut()).toBe(true);
    await reviews.getByRole("button", { name: /^Read review/ }).click();
    expect(await cut()).toBe(false);
    await expect(reviews.getByRole("button", { name: /^Read review/ })).toHaveCount(0);
    await reviews.getByRole("button", { name: /Read anyway/ }).click();
    await expect(reviews.getByText("He never left the quarry at all.")).toBeVisible();
    // A review short enough to read whole has no button.
    await expect(reviews.getByRole("button")).toHaveCount(0);

    // Nothing she keeps to herself is in the page at all, shown or not.
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);

    // Her public list opens, as text. Her private one is the same not-found as a list nobody has.
    const lists = page.getByRole("region", { name: "Lists" });
    await expect(lists.getByRole("listitem")).toHaveCount(1);
    await lists.getByRole("link", { name: /Films I have projected/ }).click();
    await expect(page).toHaveURL(`${address}/lists/${list}`);
    await expect(page.getByRole("heading", { level: 2, name: "Films I have projected" })).toBeVisible();
    await expect(main(page).getByText("Every print, in the order I ran them.")).toBeVisible();
    await expect(main(page).getByText("The reel change comes too soon.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Films I have projected" }).getByRole("listitem")).toHaveText([/Mirror Lake/, /Salt and Telegraph/]);
    await expect(page.locator('a[href^="/films"]')).toHaveCount(0);
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);
    await main(page).getByRole("link", { name: "Mara’s profile" }).click();
    await expect(page).toHaveURL(address);

    const [{ id: closed }] = await sql`select id from lists where user_id = ${mara} and only_me`;
    const notFound = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("That person isn’t here");
      await expect(main(page).getByRole("link")).toHaveCount(0);
      return { title: await page.title(), main: await main(page).innerHTML() };
    };
    const nobody = await notFound("/@pub_nobody_has_this");
    expect(nobody.title).toContain("Person not found");
    for (const path of [`${address}/lists/${closed}`, `${address}/lists/00000000-0000-4000-8000-000000000000`, `/@pub_nobody_has_this/lists/${list}`, "/@not a username!", "/people/pub_nobody_has_this"]) {
      expect(await notFound(path), path).toEqual(nobody);
    }
    await expectFits(page);

    // Everything else under her name still needs an account, and so does every route about her.
    for (const path of [`${address}/log`, `${address}/log?year=2026`, `${address}/shared`, `/people/${name}/log`, "/people", `/visitor/people/${name}`]) {
      const got = await page.goto(path);
      if (path.startsWith("/visitor")) expect(got!.status(), path).toBe(404);
      else await expect(page, path).toHaveURL(`/join?next=${encodeURIComponent(path)}`);
      expect(await page.content(), path).not.toContain("Mirror Lake");
    }
    for (const route of ["", "/logs", "/reviews", "/lists", "/favourites", "/shared"]) {
      expect((await page.request.get(`/api/v1/people/${name}${route}`)).status(), route).toBe(401);
    }

    // The plain address is the same page. Follow is a link to sign-in, which comes back here.
    await page.goto(`/people/${name}`);
    await expect(page.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();
    await page.goto(address);
    const visitorsPage = await page.content();
    await main(page).getByRole("link", { name: /^Follow/ }).click();
    await expect(page).toHaveURL(`/join?next=${encodeURIComponent(address)}`);
    await expectFits(page);
    await signIn(page, `pub_tess_${width}@example.com`, "Tess");
    await expect(page).toHaveURL(address);

    // Signed in, the same address is the whole page, as it always was.
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "People" })).toHaveAttribute("aria-current", "page");
    await expect(main(page).getByText("6 films logged")).toBeVisible();
    await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(
      width >= 1024 ? ["Favourites", "Recently watched", "Reviews", "Lists", "Mara’s log"] : ["Recently watched", "Favourites", "Reviews", "Lists", "Mara’s log"],
    );
    await expect(main(page).getByRole("link", { name: "Whole log" }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Reviews" }).getByRole("link", { name: "Read review" }).first()).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    // Nothing was followed by coming back: the real button is here, and it is hers to press.
    const follow = page.getByRole("button", { name: new RegExp(`^Follow\\s+${name}$`) });
    await expect(follow).toHaveAttribute("aria-pressed", "false");
    const saved = page.waitForResponse((response) => response.url().endsWith(`/api/v1/people/${name}/follow`) && response.request().method() === "PUT");
    await follow.click();
    expect((await saved).status()).toBe(201);
    await expect(page.getByRole("button", { name: new RegExp(`^Following\\s+${name}$`) })).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("button", { name: new RegExp(`^Following\\s+${name}$`) })).toBeVisible();

    // One address, two readers, turn about: the visitor never gets the reader's page, nor the reader the visitor's.
    const visitor = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ADDRESS } });
    for (let turn = 0; turn < 3; turn++) {
      const asReader = await page.request.get(address);
      const asVisitor = await visitor.request.get(address);
      const readers = await asReader.text();
      const visitors = await asVisitor.text();
      expect(readers).toContain("Whole log");
      expect(readers).toContain("Following");
      expect(visitors).not.toMatch(/ logged|Whole log|Following|Log a film/);
      expect(visitors).not.toContain(`pub_tess_${width}`);
      expect(visitors).not.toMatch(SECRETS);
      expect(visitors).toContain("Mirror Lake");
      expect(asVisitor.headers()["cache-control"]).toMatch(/private.*no-store/);
      expect(asVisitor.headers()["x-robots-tag"]).toBe("noindex");
      expect(asReader.headers()["x-robots-tag"]).toBeUndefined();
    }
    // And what the visitor gets now is what they got before anyone signed in.
    const again = await visitor.newPage();
    await again.setViewportSize({ width, height: 1000 });
    await again.goto(address);
    await expect(again.getByRole("heading", { level: 2 })).toHaveCount(4);
    await expect(again.locator("body")).not.toContainText(SIGNED_IN_ONLY);
    expect(visitorsPage).not.toMatch(/ logged|Whole log/);
    await visitor.close();
  });
}

test("a person with nothing public gets an honest page, and a review made private is gone from the next visit", async ({ page, browser }) => {
  const sol = await person(browser, "pub_sol@example.com", "Sol Ferreira");
  await page.goto("/@pub_sol");
  await expect(page.getByRole("heading", { level: 1, name: "Sol Ferreira" })).toBeVisible();
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveCount(0);
  await expect(main(page).getByText("Nothing here yet")).toBeVisible();
  await expect(main(page).getByRole("link", { name: /^Follow/ })).toHaveAttribute("href", "/join?next=%2F%40pub_sol");
  await expect(main(page).getByRole("link", { name: "Create account" })).toHaveAttribute("href", "/join?next=%2F%40pub_sol");

  const film = await addFilm(941001, "Kitchen and Orchard", 1992);
  await sql`insert into logs (user_id, film_id, watched_on, rating, review) values (${sol}, ${film}, '2026-12-18', 3.5, 'Warm, and a little too pleased with itself.')`;
  await page.reload();
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["Recently watched", "Reviews"]);
  await expect(main(page).getByText("Warm, and a little too pleased with itself.")).toBeVisible();
  await expect(main(page).getByText("Nothing here yet")).toHaveCount(0);

  await sql`update logs set review_private = true where user_id = ${sol}`;
  await page.reload();
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["Recently watched"]);
  expect(await page.content()).not.toContain("Warm, and a little too pleased");

  await sql`update logs set only_me = true where user_id = ${sol}`;
  await page.reload();
  await expect(main(page).getByText("Nothing here yet")).toBeVisible();
  expect(await page.content()).not.toContain("Kitchen and Orchard");
});

test("sign-in from a person's page never leads to another website", async ({ page, browser }) => {
  await person(browser, "pub_ida@example.com", "Ida Marsh");
  for (const [at, next] of ["//evil.example/@pub_ida", "https://evil.example/@pub_ida", "/\\evil.example/@pub_ida"].entries()) {
    const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ADDRESS } });
    const theirs = await context.newPage();
    await theirs.goto(`/join?next=${encodeURIComponent(next)}`);
    await signIn(theirs, `pub_wary_${at}@example.com`);
    // Home, on this site.
    await expect(theirs).toHaveURL("/");
    await context.close();
  }
  // The real address comes back to her page.
  await page.goto("/join?next=%2F%40pub_ida");
  await signIn(page, "pub_trusting@example.com");
  await expect(page).toHaveURL("/@pub_ida");
  await expect(page.getByRole("heading", { level: 1, name: "Ida Marsh" })).toBeVisible();
});

test("an address that opens too many public pages is told to wait, and another address is not", async ({ browser }) => {
  await person(browser, "pub_wren@example.com", "Wren Castellanos");
  const busy = "203.0.113.45";
  // The count is kept under a hash of the address (lib/limits/who.ts). This puts the address far past any limit.
  const key = createHmac("sha256", process.env.TEST_DATABASE_URL!).update(`address:${busy}`).digest("base64url");
  await sql`insert into rate_limits (name, key, count, expires_at) values ('people-read-signed-out', ${key}, 1000000, now() + interval '5 minutes')
    on conflict (name, key) do update set count = excluded.count, expires_at = excluded.expires_at`;

  const theirs = await (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": busy } })).newPage();
  for (const path of ["/@pub_wren", "/@pub_nobody_has_this"]) {
    await theirs.goto(path);
    await expect(theirs.getByRole("main")).toContainText(/That’s too many in a short time\. Try again in /);
    expect(await theirs.content()).not.toContain("Wren Castellanos");
  }
  await theirs.context().close();

  const other = await (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "203.0.113.46" } })).newPage();
  await other.goto("/@pub_wren");
  await expect(other.getByRole("heading", { level: 1, name: "Wren Castellanos" })).toBeVisible();
  await other.context().close();
});
