import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
const ADDRESS = { extraHTTPHeaders: { "x-real-ip": "203.0.113.61" } };
test.use(ADDRESS);

// "You and them" on another person's profile, their card for a visitor, and one of their public lists, where
// people are kept in the database. See playwright.account.config.ts. Every test uses people and films of its
// own, because they share one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** Signs a new person in and gives them a username, which is the first part of their email. Gives their account id. */
async function join(page: Page, email: string, name = "Someone"): Promise<string> {
  await page.goto("/people");
  await expect(page).toHaveURL("/join?next=%2Fpeople");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/people");
  const [{ id }] = await sql`select id from profiles where username = ${email.split("@")[0]}`;
  return id as string;
}

/** Makes an account for someone who is only read in a test: a browser of their own, signed in once. */
async function person(page: Page, email: string, name?: string): Promise<string> {
  const theirs = await (await page.context().browser()!.newContext(ADDRESS)).newPage();
  const id = await join(theirs, email, name);
  await theirs.context().close();
  return id;
}

/** Puts made-up films in the database, as if somebody had opened them before. This copy has no TMDB token. */
async function addFilms(firstTmdbId: number, titles: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const [at, title] of titles.entries()) {
    const [{ id }] = await sql`insert into films (tmdb_id, title, year) values (${firstTmdbId + at}, ${title}, ${1960 + at})
      on conflict (tmdb_id) do update set title = excluded.title returning id`;
    ids.push(id as string);
  }
  return ids;
}

const rate = (who: string, film: string, rating: number, more: { review?: string; onlyMe?: boolean; with?: string } = {}) =>
  sql`insert into logs (user_id, film_id, watched_on, rating, review, only_me, watched_with, tags, place, details_line)
    values (${who}, ${film}, '2026-11-02', ${rating}, ${more.review ?? ""}, ${more.onlyMe ?? false}, ${more.with ?? null}, ${more.with ? ["second-date"] : []}, ${more.with ? "Prism Cinema" : null}, ${more.with ? "At the Prism, with Ingrid" : null})
    returning id`;

/** What a person keeps to themselves, in a test's data. None of it may reach another person's browser. */
const SECRETS = /Nobody is to know she saw this|Ingrid from work|second-date|Prism Cinema|At the Prism|The Hidden Reel|Only I see this list|A note nobody reads/;

const TITLES = [
  "Quarry Light", "Open Witness", "Seven Rooms North", "Distant Valley", "Other Room", "Salt and Telegraph",
  "Lisbon, Blue Shore", "Bridge and Border", "Hollow Crossing", "A Tram in Porto", "Room and Mirror", "Parade and Harbour",
  "The Hidden Reel",
];

/** The page is no wider than the screen, and nothing a person reads is set smaller than 12 pixels. */
async function expectFits(page: Page, within = "main") {
  const { wider, smallest } = await page.evaluate((selector) => {
    let smallest = 100;
    const walker = document.createTreeWalker(document.querySelector(selector)!, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (!walker.currentNode.textContent?.trim() || !parent || parent.closest(".sr-only") || parent.getClientRects().length === 0) continue;
      smallest = Math.min(smallest, parseFloat(getComputedStyle(parent).fontSize));
    }
    return { wider: document.documentElement.scrollWidth - window.innerWidth, smallest };
  }, within);
  expect(wider).toBeLessThanOrEqual(0);
  expect(smallest).toBeGreaterThanOrEqual(12);
}

const main = (page: Page) => page.getByRole("main");

for (const width of [390, 1440, 2560]) {
  test(`a reader sees what they and another person both rated, opens their card and one of their lists at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const name = `ya_mara_${width}`;
    const mara = await person(page, `${name}@example.com`, "Mara Lindqvist");
    const tess = await join(page, `ya_tess_${width}@example.com`, "Tess Okafor");
    const films = await addFilms(940000 + width * 20, TITLES);
    const hidden = films[12];

    // Mara: twelve films anyone may see, with everything on them that nobody else is shown, and one only she sees.
    const maras = [5, 4.5, 2, 3, 3.5, 3, 5, 4.5, 3, 3, 3, 3];
    let reviewId = "";
    for (const [at, rating] of maras.entries()) {
      const [{ id }] = await rate(mara, films[at], rating, { with: "Ingrid from work", review: at === 2 ? "It never leaves the hallway." : "" });
      if (at === 2) reviewId = id as string;
    }
    await rate(mara, hidden, 5, { onlyMe: true, review: "Nobody is to know she saw this." });
    // Tess: six of the same films, and the hidden one, which is in common with nothing.
    for (const [at, rating] of [5, 4, 4.5, 2, 3, 3.5].entries()) await rate(tess, films[at], rating);
    await rate(tess, hidden, 5);
    const [{ id: open }] = await sql`insert into lists (user_id, name, description, ranked, only_me) values (${mara}, 'Ferries, in order of dread', 'Worst crossing first.', true, false) returning id`;
    await sql`insert into list_films (list_id, film_id, position, note) values (${open}, ${films[3]}, 0, 'Eleven minutes, and nobody speaks.'), (${open}, ${films[0]}, 1, '')`;
    const [{ id: closed }] = await sql`insert into lists (user_id, name, only_me) values (${mara}, 'Only I see this list', true) returning id`;
    await sql`insert into list_films (list_id, film_id, position, note) values (${closed}, ${hidden}, 0, 'A note nobody reads.')`;

    const address = `/@${name}`;
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1, name: "Mara Lindqvist" })).toBeVisible();

    // "You and Mara" is the first thing in the column of sections.
    const sections = main(page).getByRole("heading", { level: 2 });
    await expect(sections).toHaveText(["You and Mara", "Recently watched", "Reviews", "Lists", "Mara’s log"]);
    const between = page.getByRole("region", { name: "You and Mara" });
    await expect(between.getByText("6 films you’ve both rated")).toBeVisible();
    await expect(between.getByRole("heading", { level: 3 })).toHaveText(["Both loved", "Mara loved, new to you", "You disagree on"]);
    // Never a percentage or a score.
    await expect(between).not.toContainText(/%|match|score|compatib/i);

    const [loved, fresh, apart] = [between.getByRole("list").nth(0), between.getByRole("list").nth(1), between.getByRole("list").nth(2)];
    await expect(loved.getByRole("link")).toHaveText(["Quarry Light", "Open Witness"].map((title) => new RegExp(title)));
    await expect(loved.getByRole("listitem").first().getByRole("img", { name: "5 out of 5" })).toHaveCount(2);
    await expect(fresh.getByRole("listitem")).toHaveCount(2);
    await expect(fresh.getByRole("link").first()).toHaveAccessibleName(/Lisbon, Blue Shore/);
    await expect(apart.getByRole("listitem")).toHaveCount(1);
    await expect(apart).toContainText("Seven Rooms North");
    await expect(apart).toContainText("You 4½, Mara 2");
    await expect(apart.getByRole("link", { name: "Read review of Seven Rooms North" })).toHaveAttribute("href", `/reviews/${reviewId}`);

    // Want to watch from the shelf: saved to her own list, kept after a reload, and taken off again.
    const want = fresh.getByRole("button", { name: "Want to watch Lisbon, Blue Shore" });
    await expect(want).toHaveAttribute("aria-pressed", "false");
    await want.click();
    await expect(want).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => (await sql`select 1 from saved_films where user_id = ${tess} and film_id = ${films[6]}`).length).toBe(1);
    await page.reload();
    await expect(want).toHaveAttribute("aria-pressed", "true");
    await expect(fresh.getByRole("button", { name: "Want to watch Bridge and Border" })).toHaveAttribute("aria-pressed", "false");
    // Each shelf is one row: on a phone it moves sideways and the page does not.
    const shelf = await loved.boundingBox();
    expect(shelf!.height).toBeLessThan(width === 390 ? 260 : 420);
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);
    await want.click();
    await expect(want).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await sql`select 1 from saved_films where user_id = ${tess}`).length).toBe(0);

    // Her card, read-only: struck from the twelve films others may see, with no reveal and no picture to save.
    await main(page).getByRole("button", { name: "Mara on film" }).click();
    const card = page.getByRole("dialog", { name: "Mara on film" });
    await expect(card.getByRole("heading", { name: "Mara on film" })).toBeVisible();
    await expect(card.getByText("A print struck from 12 films.")).toBeVisible();
    await expect(card.getByRole("button", { name: "Skip" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: /Save as a picture|Play again/ })).toHaveCount(0);
    await card.getByRole("button", { name: "Turn over" }).click();
    await expect(card.getByRole("heading", { name: "Inspection report" })).toBeVisible();
    await expect(card.getByText(/^Mara Lindqvist, logged/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Turn back" })).toBeVisible();
    expect(await card.innerHTML()).not.toMatch(SECRETS);
    await card.getByRole("button", { name: "Close" }).click();
    await expect(card).toBeHidden();

    // Everything both rated, at its own address.
    await between.getByRole("link", { name: "All 6" }).click();
    await expect(page).toHaveURL(`${address}/shared`);
    await expect(page).toHaveTitle(/You and Mara/);
    const all = page.getByRole("region", { name: "You and Mara" });
    await expect(all.getByText("6 films you’ve both rated")).toBeVisible();
    await expect(all.getByRole("listitem")).toHaveCount(6);
    await expect(all.getByRole("listitem").first()).toContainText("Distant Valley");
    await expect(all.getByRole("listitem").first()).toContainText("You 2, Mara 3");
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);
    await main(page).getByRole("link", { name: "Mara’s profile" }).click();
    await expect(page).toHaveURL(address);

    // One of her lists: its row is a link now, and the list has a screen of its own.
    await page.getByRole("region", { name: "Lists" }).getByRole("link", { name: /Ferries, in order of dread/ }).click();
    await expect(page).toHaveURL(`${address}/lists/${open}`);
    await expect(page).toHaveTitle(/Ferries, in order of dread/);
    const list = page.getByRole("region", { name: "Ferries, in order of dread" });
    await expect(list.getByText("Worst crossing first.")).toBeVisible();
    await expect(list.getByText("2 films, ranked")).toBeVisible();
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list.getByRole("listitem").first()).toContainText("Distant Valley");
    await expect(list.getByRole("listitem").first()).toContainText("Eleven minutes, and nobody speaks.");
    await expect(list.getByRole("link", { name: "Quarry Light" })).toHaveAttribute("href", `/films/tmdb-${940000 + width * 20}`);
    // Nothing of the owner's controls.
    for (const owners of ["Add films", "Edit list", "Delete list"]) await expect(main(page).getByText(owners, { exact: true })).toHaveCount(0);
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);

    // Her private list is the same page as a list nobody has and a person who is not there.
    async function pageAt(at: string) {
      await page.goto(at);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      return { title: await page.title(), main: await main(page).innerHTML() };
    }
    const nobody = await pageAt("/@ya_nobody_has_this/lists/00000000-0000-4000-8000-000000000000");
    expect(nobody.main).toContain("That person isn’t here");
    expect(nobody.title).toContain("Person not found");
    for (const at of [`${address}/lists/${closed}`, `${address}/lists/00000000-0000-4000-8000-000000000000`, `${address}/lists/nonsense`, `/@ya_tess_${width}x/lists/${open}`]) {
      expect(await pageAt(at), at).toEqual(nobody);
    }

    // Nor does asking the site by hand give anything away.
    const asked = await page.evaluate(async (who) => {
      const texts: string[] = [];
      for (const route of ["shared", "shared?page=1"]) texts.push(await (await fetch(`/api/v1/people/${who}/${route}`)).text());
      return texts.join("\n");
    }, name);
    expect(asked).toContain("Quarry Light");
    expect(asked).not.toMatch(SECRETS);
  });
}

test("with little in common the films are listed, with nothing there is no section, and a short log has no card", async ({ page }) => {
  const sol = await person(page, "ya_sol@example.com", "Sol Ferreira");
  const films = await addFilms(949000, ["Kitchen and Orchard", "Paper Harbour", "Mirror Lake"]);
  await rate(sol, films[0], 3.5);
  await rate(sol, films[1], 5);
  await rate(sol, films[2], 4.5);

  // A reader who has rated nothing has nothing to set beside her.
  const reader = await join(page, "ya_reads@example.com");
  await page.goto("/@ya_sol");
  await expect(main(page).getByRole("heading", { level: 2 })).toHaveText(["Recently watched", "Sol’s log"]);
  // Three films are too few for a card, so there is no button for one.
  await expect(main(page).getByRole("button", { name: /on film/ })).toHaveCount(0);

  // One film in common: it is a row, with no shelves of what both loved and nothing to open.
  await rate(reader, films[0], 4);
  await page.reload();
  const between = page.getByRole("region", { name: "You and Sol" });
  await expect(between.getByText("1 film you’ve both rated")).toBeVisible();
  await expect(between.getByRole("heading", { level: 3 })).toHaveText(["Sol loved, new to you"]);
  await expect(between.getByRole("list").first()).toContainText("You 4, Sol 3½");
  await expect(between.getByRole("link", { name: /^All/ })).toHaveCount(0);
  await expect(between.getByRole("button", { name: /^Want to watch/ })).toHaveCount(2);
  await expectFits(page);

  // Nothing in common, and something she loved that the reader has not seen.
  await sql`delete from logs where user_id = ${reader}`;
  const [other] = await addFilms(949100, ["Somewhere Else Entirely"]);
  await rate(reader, other, 3);
  await page.reload();
  await expect(between.getByText("Nothing you’ve both rated")).toBeVisible();
  await expect(between.getByRole("heading", { level: 3 })).toHaveText(["Sol loved, new to you"]);
});
