import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.142" } });

// The People page where people are kept in the database: the search for a person, following from what it finds,
// "Lately", narrowing it to one person, and the page of a person who follows nobody. See
// playwright.account.config.ts. Every test uses people and films of its own, because they share one database.
// Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** Signs a new person in and gives them a username, which is the first part of their email. Gives their account id. */
async function join(page: Page, email: string, path: string, name: string): Promise<string> {
  await page.goto(path);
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

/** Puts a person straight into the database: someone who is only read in a test never signs in. */
async function addPerson(username: string, name: string): Promise<string> {
  const [{ id }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
  await sql`insert into profiles (id, username, display_name) values (${id}, ${username}, ${name})`;
  return id as string;
}

/** Puts a made-up film in the database, as if somebody had opened it before. This copy has no TMDB token. */
async function addFilm(tmdbId: number, title: string, year: number): Promise<string> {
  const [{ id }] = await sql`insert into films (tmdb_id, title, year) values (${tmdbId}, ${title}, ${year})
    on conflict (tmdb_id) do update set title = excluded.title returning id`;
  return id as string;
}

/** What a person keeps to themselves, in a test's data. None of it may reach another person's browser. */
const SECRETS = /Nobody is to know she saw this|Words she kept to herself|Ingrid from work|second-date|Prism Cinema|At the Prism|The Hidden Reel/;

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
const field = (page: Page) => page.getByLabel("Search people");
const found = (page: Page) => page.getByRole("list", { name: "People found" });
const names = (page: Page) => page.getByRole("navigation", { name: "Following" });
const lately = (page: Page) => page.getByRole("region", { name: "Lately" });

for (const width of [390, 1440, 2560]) {
  test(`a person who follows nobody finds someone, follows them from the search and narrows Lately to them, at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    const w = `p${width}`;
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

    const mara = await addPerson(`${w}_mara`, `Mara Quill${width}`);
    const marek = await addPerson(`${w}_marek`, `Marek Dunne${width}`);
    const blocker = await addPerson(`${w}_marb`, `Marb Quill${width}`);
    const tomas = await addPerson(`${w}_tomas`, "Tomas Okafor");
    const noor = await addPerson(`${w}_noor`, "Noor Vasquez");
    const [lake, harbour, quarry, hidden, room] = await Promise.all(
      ["Mirror Lake", "Paper Harbour", "Quarry Light", "The Hidden Reel", "Room and Mirror"].map((title, at) => addFilm(960000 + width * 10 + at, `${title} ${width}`, 1970 + at)),
    );
    await sql`insert into logs (user_id, film_id, watched_on, rating, review, watched_with, tags, place, details_line) values
      (${mara}, ${lake}, ${day(1)}, 4.5, 'The lake keeps every secret but its own.', 'Ingrid from work', ${["second-date"]}, 'Prism Cinema', 'At the Prism, with Ingrid'),
      (${mara}, ${harbour}, ${day(3)}, 3, '', 'Ingrid from work', ${["second-date"]}, 'Prism Cinema', 'At the Prism, with Ingrid'),
      (${tomas}, ${harbour}, ${day(2)}, 4, 'Tomas on the harbour.', null, ${[] as string[]}, null, null),
      (${noor}, ${quarry}, ${day(1)}, 5, 'The quarry is the only character who gets what it wants.', null, ${[] as string[]}, null, null),
      (${marek}, ${quarry}, ${day(40)}, 4.5, '', null, ${[] as string[]}, null, null)`;
    await sql`insert into logs (user_id, film_id, watched_on, rating, review, review_private) values (${mara}, ${room}, ${day(4)}, 2, 'Words she kept to herself.', true)`;
    await sql`insert into logs (user_id, film_id, watched_on, rating, review, only_me) values (${mara}, ${hidden}, ${day(0)}, 1, 'Nobody is to know she saw this.', true)`;

    const tess = await join(page, `${w}_tess@example.com`, "/people", `Tess Quill${width}`);
    await sql`insert into blocks (blocker_id, blocked_id) values (${blocker}, ${tess})`;
    await sql`insert into logs (user_id, film_id, watched_on, rating) values (${tess}, ${quarry}, ${day(9)}, 5)`;
    await page.reload();

    // Following nobody: the search, one line on what following does, people reached through a film, and this week's reviews.
    await expect(page.getByRole("heading", { level: 1, name: "People" })).toBeVisible();
    await expect(field(page)).toBeVisible();
    await expect(main(page).getByText("Nobody is told, and nothing is counted.")).toBeVisible();
    await expect(names(page)).toHaveCount(0);
    await expect(lately(page)).toHaveCount(0);
    const through = page.getByRole("region", { name: `Because you loved Quarry Light ${width}` });
    await expect(through.getByRole("listitem")).toHaveCount(2);
    await expect(through.getByRole("link", { name: "Noor Vasquez", exact: true })).toHaveAttribute("href", `/@${w}_noor`);
    await expect(through.getByText("The quarry is the only character who gets what it wants.")).toBeVisible();
    await expect(through.getByText(`Marek Dunne${width}`)).toBeVisible();
    // Every test here shares one database, so which of the week's reviews are the newest few is not this test's
    // to say: whose words are chosen is tested on a database of its own, in app/api/v1/people/lately/route.test.ts.
    const written = page.getByRole("region", { name: "Written this week" });
    await expect(written.getByRole("button", { name: /^Follow / }).first()).toBeVisible();
    await expect(written.getByRole("link", { name: /^Read review of / }).first()).toBeVisible();
    // No count of who follows or is followed, anywhere.
    await expect(main(page)).not.toContainText(/followers|\d+ following/i);
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);

    // The search finds by the start of a username, and never herself or the person who blocked her.
    await field(page).fill(`@${w}_ma`);
    await expect(found(page).getByRole("listitem")).toHaveCount(2);
    await expect(found(page)).toContainText(`@${w}_mara`);
    await expect(found(page)).toContainText(`@${w}_marek`);
    await expectFits(page);
    // By a word of a name: hers and the blocker's both match, and only Mara's is found.
    await field(page).fill(`quill${width}`);
    await expect(found(page).getByRole("listitem")).toHaveCount(1);
    await expect(found(page).getByRole("link", { name: new RegExp(`Mara Quill${width}`) })).toHaveAttribute("href", `/@${w}_mara`);
    // Nobody: one plain line. Escape empties the field.
    await field(page).fill(`zz${width}zz`);
    await expect(main(page).getByText(`Nobody called “zz${width}zz”.`)).toBeVisible();
    await expectFits(page);
    await field(page).press("Escape");
    await expect(field(page)).toHaveValue("");
    await expect(main(page).getByText(/Nobody called/)).toHaveCount(0);

    // By keyboard: the down arrow goes into the people found, and Enter opens the one it is on.
    await field(page).fill(`@${w}_mara`);
    await expect(found(page).getByRole("listitem")).toHaveCount(1);
    await field(page).press("ArrowDown");
    await expect(found(page).getByRole("link")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/@${w}_mara`);
    await page.goBack();
    await expect(page).toHaveURL("/people");

    // Follow from a result. She is named beside "Lately" at once, and the follow is saved.
    await field(page).fill(`@${w}_mara`);
    const saved = page.waitForResponse((response) => response.url().endsWith(`/api/v1/people/${w}_mara/follow`) && response.request().method() === "PUT");
    await found(page).locator(`[data-follow="${w}_mara"]`).click();
    expect((await saved).status()).toBe(201);
    await expect(found(page).locator(`[data-follow="${w}_mara"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(names(page).getByRole("link", { name: `Mara Quill${width}` })).toBeVisible();
    await field(page).press("Escape");

    // With a second person followed, "Lately" has both, newest day first, and only what they show.
    await sql`insert into follows (follower_id, followee_id) values (${tess}, ${tomas})`;
    await page.reload();
    // In alphabetical order. Each name has the person's initial in a circle before it.
    await expect(names(page).getByRole("link")).toHaveText(["All", `MMara Quill${width}`, "TTomas Okafor"]);
    await expect(lately(page).getByRole("listitem")).toHaveCount(4);
    await expect(lately(page).getByRole("listitem").first()).toContainText(`Mirror Lake ${width}`);
    await expect(lately(page).getByText("The lake keeps every secret but its own.")).toBeVisible();
    await expect(lately(page).getByText("Tomas on the harbour.")).toBeVisible();
    await expect(lately(page)).not.toContainText("Noor Vasquez");
    // Mara is followed now, so she is no longer someone to reach through a film. Nothing is "this week" for a person who follows people.
    await expect(page.getByRole("region", { name: "Written this week" })).toHaveCount(0);
    expect(await page.content()).not.toMatch(SECRETS);
    await expectFits(page);

    // A name narrows "Lately" to that person, at an address of its own, and pressing it again shows everyone.
    await names(page).getByRole("link", { name: "Tomas Okafor" }).click();
    await expect(page).toHaveURL(`/people?by=${w}_tomas`);
    await expect(lately(page).getByRole("listitem")).toHaveCount(1);
    await expect(lately(page)).toContainText("Tomas on the harbour.");
    await expect(names(page).getByRole("link", { name: "Tomas Okafor" })).toHaveAttribute("aria-current", "true");
    await expect(lately(page).getByRole("link", { name: "Their page" })).toHaveAttribute("href", `/@${w}_tomas`);
    await expectFits(page);
    await names(page).getByRole("link", { name: "Tomas Okafor" }).click();
    await expect(page).toHaveURL("/people");
    await expect(lately(page).getByRole("listitem")).toHaveCount(4);
    // Someone she does not follow narrows nothing.
    await page.goto(`/people?by=${w}_noor`);
    await expect(lately(page).getByRole("listitem")).toHaveCount(4);

    // The profile's count opens her own list, where one press unfollows.
    await page.goto("/profile");
    await main(page).getByRole("link", { name: "2 following" }).click();
    await expect(page).toHaveURL("/profile/following");
    const list = page.getByRole("region", { name: "Following" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list.getByText("Only you can see this.")).toBeVisible();
    await expectFits(page);
    const unfollowed = page.waitForResponse((response) => response.url().endsWith(`/api/v1/people/${w}_tomas/follow`) && response.request().method() === "DELETE");
    await list.locator(`[data-follow="${w}_tomas"]`).click();
    expect((await unfollowed).status()).toBe(200);
    await page.goto("/people");
    await expect(lately(page).getByRole("listitem")).toHaveCount(3);
    await expect(lately(page)).not.toContainText("Tomas Okafor");
  });
}
