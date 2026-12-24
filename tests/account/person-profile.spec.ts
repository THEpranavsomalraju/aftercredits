import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.97" } });

// Another person's profile, at /@username, where people are kept in the database. See playwright.account.config.ts.
// Every test uses people and films of its own, because they share one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** Signs a new person in and gives them a username, which is the first part of their email. Gives their account id. */
async function join(page: Page, email: string, path: string, name = "Someone"): Promise<string> {
  // The join page remembers where the person was going. A person's page (/@username) no longer sends a signed-out
  // visitor there by itself: it has public parts (tests/account/public-profile.spec.ts). Its "Follow" leads here.
  await page.goto(`/join?next=${encodeURIComponent(path)}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
  const [{ id }] = await sql`select id from profiles where username = ${email.split("@")[0]}`;
  return id as string;
}

/** Makes an account for someone who is only read in a test: a browser of their own, signed in once. */
async function person(page: Page, email: string, name?: string): Promise<string> {
  const theirs = await (await page.context().browser()!.newContext({ extraHTTPHeaders: { "x-real-ip": "203.0.113.97" } })).newPage();
  const id = await join(theirs, email, "/people", name);
  await theirs.context().close();
  return id;
}

/** Puts a made-up film in the database, as if somebody had opened it before. This copy has no TMDB token. */
async function addFilm(tmdbId: number, title: string, year: number): Promise<string> {
  const [{ id }] = await sql`insert into films (tmdb_id, title, year) values (${tmdbId}, ${title}, ${year})
    on conflict (tmdb_id) do update set title = excluded.title returning id`;
  return id as string;
}

/** What a person keeps to themselves, in a test's data. None of it may reach another person's browser. */
const SECRETS = /Nobody is to know she saw this|Words she kept to herself|Ingrid from work|second-date|Prism Cinema|At the Prism|The Hidden Reel|Only I see this list/;

/** A person with one of everything: what others may see, and every kind of thing they may not. */
async function fill(id: string, firstTmdbId: number) {
  const titles = ["Mirror Lake", "Paper Harbour", "Quarry Light", "Open Witness", "Salt and Telegraph", "Room and Mirror", "The Hidden Reel"];
  const films: string[] = [];
  for (const [at, title] of titles.entries()) films.push(await addFilm(firstTmdbId + at, title, 1970 + at));
  const [lake, harbour, quarry, witness, salt, room, hidden] = films;

  await sql`update profiles set pronouns = 'she/her', about = 'Projectionist. Mostly things made before I was born.', link = 'https://mara.example/writing' where id = ${id}`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, watched_with, tags, place, details_line) values
    (${id}, ${lake}, '2026-12-10', 4.5, 'The lake keeps every secret but its own.', 'Ingrid from work', ${["second-date"]}, 'Prism Cinema', 'At the Prism, with Ingrid'),
    (${id}, ${harbour}, '2026-11-02', 3, '', 'Ingrid from work', ${["second-date"]}, 'Prism Cinema', 'At the Prism, with Ingrid'),
    (${id}, ${witness}, '2025-03-01', 5, '', null, ${[] as string[]}, null, null),
    (${id}, ${salt}, '2024-07-07', 2.5, '', null, ${[] as string[]}, null, null)`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, spoilers) values (${id}, ${quarry}, '2026-10-05', 4, 'He never left the quarry at all.', true)`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, review_private) values (${id}, ${room}, '2026-09-09', 2, 'Words she kept to herself.', true)`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review, only_me) values (${id}, ${hidden}, '2026-12-20', 1, 'Nobody is to know she saw this.', true)`;
  await sql`insert into favourites (user_id, film_id, position) values (${id}, ${witness}, 0), (${id}, ${lake}, 1)`;
  const [{ id: open }] = await sql`insert into lists (user_id, name, only_me) values (${id}, 'Films I have projected', false) returning id`;
  await sql`insert into list_films (list_id, film_id, position) values (${open}, ${lake}, 0), (${open}, ${salt}, 1)`;
  await sql`insert into lists (user_id, name, only_me) values (${id}, 'Only I see this list', true)`;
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
  test(`a signed-in person reads another's profile and whole log at ${width} pixels, and never what they keep to themselves`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const mara = await person(page, `pp_mara_${width}@example.com`, "Mara Lindqvist");
    await fill(mara, 930000 + width * 10);
    const address = `/@pp_mara_${width}`;

    // Sign-in comes back to the address. The address bar keeps the "@".
    await join(page, `pp_tess_${width}@example.com`, address);
    await expect(page).toHaveTitle(new RegExp(`Mara Lindqvist \\(@pp_mara_${width}\\)`));
    await expect(page.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();
    await expect(main(page).getByText(`@pp_mara_${width} · she/her`)).toBeVisible();
    await expect(main(page).getByText("Projectionist. Mostly things made before I was born.")).toBeVisible();
    await expect(main(page).getByRole("link", { name: "mara.example/writing" })).toHaveAttribute("rel", "noopener nofollow");
    // Six films others may see. The seventh is only hers.
    await expect(main(page).getByText("6 films logged")).toBeVisible();
    // People is the page this is part of.
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "People" })).toHaveAttribute("aria-current", "page");

    // The sections, in order, and none of the owner's own.
    await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(
      width >= 1024 ? ["Favourites", "Recently watched", "Reviews", "Lists", "Mara’s log"] : ["Recently watched", "Favourites", "Reviews", "Lists", "Mara’s log"],
    );
    for (const owners of ["Edit profile", "Account", "Want to watch", "On the record", "Add a film", "New list", "Arrange", "Me on film"]) {
      await expect(main(page).getByText(owners, { exact: true })).toHaveCount(0);
    }
    // No count of who follows or is followed, anywhere.
    await expect(main(page)).not.toContainText(/follow(ers|ing)\b/i);

    const recent = page.getByRole("region", { name: "Recently watched" });
    await expect(recent.getByRole("link", { name: /Mirror Lake/ })).toBeVisible();
    await expect(recent.getByRole("listitem")).toHaveCount(5);

    // Her public review is there as text. The one she marked as a spoiler is covered until asked for.
    const reviews = page.getByRole("region", { name: "Reviews" });
    await expect(reviews.getByText("The lake keeps every secret but its own.")).toBeVisible();
    await expect(reviews.getByText("This review contains spoilers.")).toBeVisible();
    await expect(reviews.getByText("He never left the quarry at all.")).toHaveCount(0);
    await reviews.getByRole("button", { name: /Read anyway/ }).click();
    await expect(reviews.getByText("He never left the quarry at all.")).toBeVisible();
    await expect(reviews.getByRole("article")).toHaveCount(2);

    const lists = page.getByRole("region", { name: "Lists" });
    await expect(lists.getByText("Films I have projected")).toBeVisible();
    await expect(lists.getByText("2 films")).toBeVisible();

    const log = page.getByRole("region", { name: "Mara’s log" });
    await expect(log.getByRole("link", { name: /2026/ })).toContainText("4 films");
    await expect(log.getByRole("listitem")).toHaveCount(3);

    // Nothing she keeps to herself is in the page at all, shown or not.
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);

    // The whole log, at its own address, and one year of it.
    await log.getByRole("link", { name: "Whole log" }).click();
    await expect(page).toHaveURL(`${address}/log`);
    await expect(page.getByRole("heading", { name: "Mara’s log" })).toBeVisible();
    const rows = page.getByRole("region", { name: "Mara’s log" }).getByRole("heading", { level: 4 });
    await expect(rows).toHaveText(["Mirror Lake", "Paper Harbour", "Quarry Light", "Room and Mirror", "Open Witness", "Salt and Telegraph"]);
    // The log whose words she kept private is a log like any other, and says nothing of the words.
    await expect(page.getByRole("link", { name: /Reviewed/ })).toHaveCount(2);
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);

    await page.getByRole("navigation", { name: "Year watched" }).getByRole("link", { name: "2025" }).click();
    await expect(page).toHaveURL(`${address}/log?year=2025`);
    await expect(rows).toHaveText(["Open Witness"]);
    await expect(main(page).getByText("1 film watched in 2025")).toBeVisible();

    // Back to the profile, and the plain address still works.
    await main(page).getByRole("link", { name: "Mara’s profile" }).click();
    await expect(page).toHaveURL(address);
    await page.goto(`/people/pp_mara_${width}`);
    await expect(page.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();

    // Nor does anything she can ask the site by hand give them away.
    const asked = await page.evaluate(async (name) => {
      const texts: string[] = [];
      for (const route of ["logs", "logs?year=2026", "reviews", "lists", "favourites"]) texts.push(await (await fetch(`/api/v1/people/${name}/${route}`)).text());
      return texts.join("\n");
    }, `pp_mara_${width}`);
    expect(asked).toContain("Mirror Lake");
    expect(asked).not.toMatch(SECRETS);
  });
}

test("a person with almost nothing, and one with nothing at all, get an honest page", async ({ page }) => {
  const sol = await person(page, "pp_sol@example.com", "Sol Ferreira");
  const film = await addFilm(931001, "Kitchen and Orchard", 1992);
  await sql`insert into logs (user_id, film_id, watched_on, rating) values (${sol}, ${film}, '2026-12-18', 3.5)`;
  await person(page, "pp_ines@example.com", "Ines Aubert");

  await join(page, "pp_reads_empty@example.com", "/@pp_sol");
  await expect(main(page).getByText("1 film logged")).toBeVisible();
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["Recently watched", "Sol’s log"]);

  await page.goto("/@pp_ines");
  await expect(page.getByRole("heading", { level: 1, name: "Ines Aubert" })).toBeVisible();
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["Ines’s log"]);
  await expect(main(page).getByText("Nothing logged yet")).toBeVisible();
  await expect(main(page).getByText(/films? logged/)).toHaveCount(0);
  await expect(main(page).getByRole("button", { name: "Follow" })).toBeVisible();

  await page.goto("/@pp_ines/log");
  await expect(main(page).getByText("Nothing logged yet")).toBeVisible();
});

test("a block in either direction is the same not-found page as a username nobody has", async ({ page }) => {
  const blocked = await person(page, "pp_blocked_by_me@example.com");
  const blocker = await person(page, "pp_blocks_me@example.com");
  const film = await addFilm(932001, "Hollow Crossing", 2003);
  for (const id of [blocked, blocker]) await sql`insert into logs (user_id, film_id, watched_on, rating, review) values (${id}, ${film}, '2026-12-01', 4, 'Seen and said.')`;

  const reader = await join(page, "pp_reader_blocks@example.com", "/@pp_blocked_by_me");
  await expect(page.getByRole("heading", { level: 1, name: "Someone" })).toBeVisible();
  await sql`insert into blocks (blocker_id, blocked_id) values (${reader}, ${blocked}), (${blocker}, ${reader})`;

  /** Everything a page says: its name in the tab, and the whole of its main part. */
  async function pageAt(address: string) {
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    return { title: await page.title(), main: await main(page).innerHTML() };
  }

  const nobody = await pageAt("/@pp_nobody_has_this");
  expect(nobody.title).toContain("Person not found");
  expect(nobody.main).toContain("That person isn’t here");
  for (const address of ["/@pp_blocked_by_me", "/@pp_blocks_me", "/people/pp_blocks_me", "/@not a username!", "/@pp_blocks_me/log", "/@pp_blocked_by_me/log?year=2026"]) {
    expect(await pageAt(address), address).toEqual(nobody);
    expect(await page.content(), address).not.toContain("Seen and said.");
  }
  expect(await pageAt("/@pp_nobody_has_this/log")).toEqual(nobody);
});

test("“Show my counts” off hides how many films a person logged, on their profile and their log", async ({ page }) => {
  const wren = await person(page, "pp_wren@example.com", "Wren Castellanos");
  const film = await addFilm(933001, "Parade and River", 1996);
  const other = await addFilm(933002, "A Tram in Porto", 1983);
  await sql`insert into logs (user_id, film_id, watched_on, rating) values (${wren}, ${film}, '2026-05-05', 4), (${wren}, ${other}, '2025-05-05', 3)`;

  await join(page, "pp_reads_wren@example.com", "/@pp_wren");
  await expect(main(page).getByText("2 films logged")).toBeVisible();
  await expect(page.getByRole("region", { name: "Wren’s log" }).getByRole("link", { name: /2026/ })).toContainText("1 film");

  await sql`update profiles set show_counts = false where id = ${wren}`;
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Wren Castellanos" })).toBeVisible();
  // The years still open her log, with no number on them, and no number anywhere else.
  await expect(page.getByRole("region", { name: "Wren’s log" }).getByRole("link", { name: "2026" })).toBeVisible();
  await expect(main(page).getByText(/\d+\s+films?\b/)).toHaveCount(0);

  await page.goto("/@pp_wren/log");
  await expect(page.getByRole("heading", { level: 4 })).toHaveCount(2);
  await expect(main(page).getByText(/\d+\s+films?\b/)).toHaveCount(0);
});

test("a person who opens their own username goes to their own profile", async ({ page }) => {
  await join(page, "pp_myself@example.com", "/people");
  await page.goto("/@pp_myself");
  await expect(page).toHaveURL("/profile");
  await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
  await page.goto("/@pp_myself/log");
  await expect(page).toHaveURL("/profile");
});

test("following and unfollowing from the profile is kept, asks nothing, and the menu copies the link", async ({ page, context, baseURL }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await person(page, "pp_followed@example.com", "Ida Marsh");
  await join(page, "pp_follower@example.com", "/@pp_followed");
  const follows = async () =>
    (await sql`select count(*)::int as n from follows join profiles on profiles.id = follower_id where username = 'pp_follower'`)[0].n as number;
  // By its name, because the People page is kept, hidden, behind this one once it has been opened.
  const button = page.getByRole("button", { name: /^Follow(ing)?\s+pp_followed$/ });

  await expect(button).toHaveText(/^Follow\s/);
  await expect(button).toHaveAttribute("aria-pressed", "false");
  const saved = page.waitForResponse((response) => response.url().endsWith("/api/v1/people/pp_followed/follow") && response.request().method() === "PUT");
  await button.click();
  expect((await saved).status()).toBe(201);
  await expect(button).toHaveText(/^Following\s/);
  expect(await follows()).toBe(1);

  // Still so after a reload, and on the People page, where her name narrows the page to her and "Their page" leads back here.
  await page.reload();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await page.goto("/people");
  await page.getByRole("navigation", { name: "Following" }).getByRole("link", { name: /Ida Marsh/ }).click();
  await expect(page).toHaveURL("/people?by=pp_followed");
  await page.getByRole("link", { name: "Their page" }).click();
  await expect(page).toHaveURL("/@pp_followed");
  await expect(page.getByRole("heading", { level: 1, name: "Ida Marsh" })).toBeVisible();

  // One press unfollows. Nothing asks whether to.
  const removed = page.waitForResponse((response) => response.url().endsWith("/api/v1/people/pp_followed/follow") && response.request().method() === "DELETE");
  await button.click();
  expect((await removed).status()).toBe(200);
  await expect(button).toHaveText(/^Follow\s/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await follows()).toBe(0);

  // A follow the server refuses puts the button back and says why.
  await page.route("**/api/v1/people/pp_followed/follow", (route) =>
    route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } }),
  );
  await button.click();
  await expect(page.getByRole("alert").filter({ hasText: "The site didn’t answer. Nothing was changed. Try again." })).toBeVisible();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await page.unroute("**/api/v1/people/pp_followed/follow");

  // The menu has "Copy link" first, then "Report" and "Block" (tests/account/block-report.spec.ts). The keyboard opens it, and Escape closes it.
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Copy link", "Report", "Block"]);
  await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole("menuitem", { name: "Copy link" }).click();
  await expect(main(page).getByRole("status").filter({ hasText: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/@pp_followed`);
});

test("a review's writer is a link to their profile, on the film page and on the review's own page", async ({ page }) => {
  const writer = await person(page, "pp_writer@example.com");
  const film = await addFilm(934001, "Bridge and Border", 1971);
  await sql`insert into logs (user_id, film_id, watched_on, rating, review) values (${writer}, ${film}, '2026-12-03', 4, 'The bridge does all the acting.')`;

  await join(page, "pp_reads_writer@example.com", "/films/tmdb-934001");
  const reviews = page.locator("section", { has: page.getByRole("heading", { name: "Reviews" }) });
  await expect(reviews.getByRole("link", { name: "pp_writer", exact: true })).toHaveAttribute("href", "/@pp_writer");
  await reviews.getByRole("link", { name: "Read review" }).click();
  await expect(page).toHaveURL(/\/reviews\//);
  await page.getByRole("article").getByRole("heading", { level: 1 }).getByRole("link", { name: "pp_writer" }).click();
  await expect(page).toHaveURL("/@pp_writer");
  await expect(page.getByRole("region", { name: "Reviews" }).getByText("The bridge does all the acting.")).toBeVisible();
});
