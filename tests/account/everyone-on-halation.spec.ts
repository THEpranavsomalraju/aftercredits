import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { EVERYONE_ON_PEOPLE_SHOWN, EVERYONE_PAGE_SIZE } from "../../lib/config";

// Everyone on Halation, on the People page (#367): the newest few for a person who follows nobody, the link
// under the search, the list of everyone with "Show more", and following from the list. See
// playwright.account.config.ts. Every person and film is made up.
//
// EVERY RUN IS ITS OWN PEOPLE, so this file can run many times on one database (REPEAT=8). A username holds six
// letters drawn for the run, and a run signs in from a network address of its own in 192.0.2.0/24, which no other
// file of tests uses (sign-ins are limited by address).
//
// THE LIST IS OF EVERYONE IN THE DATABASE, AND EVERY FILE OF TESTS SHARES IT. So a run's people join ten years
// from now: they are the newest there are, whatever another file adds meanwhile, and a later run's are newer
// still. Another run of this file may be going at the same moment, so what is checked is this run's own people:
// that every one is listed once, in the order they joined, newest first. Nobody is deleted afterwards: taking a
// person out of the list while another run turns its pages would move that run's pages under it.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const drawTag = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

const FIRST = ["Inès", "Otto", "Calla", "Joaquim", "Sunniva", "Emeka", "Liesel", "Tavish", "Noor", "Anselm", "Dalia", "Rurik"];
const LAST = ["Varga", "Brandt", "Okonkwo", "Lindahl", "Ferreira", "Aziz", "Morrow", "Takeda", "Halloran", "Petrakis", "Nwosu"];
/** A made-up name for the person at a place in the list. The two lists are of lengths that share no factor, so no two places of one run share a name. */
const nameAt = (at: number) => `${FIRST[at % FIRST.length]} ${LAST[(at * 4) % LAST.length]}`;

/** A page in a browser of its own, asking from an address of this run's own. */
async function device(browser: Browser, size: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({ viewport: size, extraHTTPHeaders: { "x-real-ip": `192.0.2.${randomInt(1, 255)}` } });
  return context.newPage();
}

/** Signs a new person in at /people and gives them a username and a name. Gives their account id. */
async function join(page: Page, username: string, name: string): Promise<string> {
  await page.goto("/people");
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/people");
  const [{ id }] = await sql`select id from profiles where username = ${username}`;
  return id as string;
}

/**
 * Puts a run's people straight into the database, and gives their usernames, the newest first. Each joined a
 * second after the one before, ten years from now. `named` gives a person a name: a number when left out.
 * `hoursLater` puts them all that much later still, for the pictures, whose people should be the first listed.
 */
async function addPeople(tag: string, many: number, named?: (at: number) => string, hoursLater = 0): Promise<string[]> {
  const usernames: string[] = [];
  for (let at = 0; at < many; at++) {
    const username = `ev_${tag}_${String(at).padStart(2, "0")}`;
    const [{ id }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    await sql`insert into profiles (id, username, display_name, created_at)
      values (${id}, ${username}, ${named ? named(at) : `Person ${String(at).padStart(2, "0")} ${tag}`}, now() + interval '10 years' + make_interval(hours => ${hoursLater}, secs => ${at}))`;
    usernames.unshift(username);
  }
  return usernames;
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
const side = (page: Page) => page.locator(".people-side");
const names = (page: Page) => page.getByRole("navigation", { name: "Following" });
const lately = (page: Page) => page.getByRole("region", { name: "Lately" });
const onHalation = (page: Page) => page.getByRole("region", { name: "On Halation" });
const everyone = (page: Page) => page.getByRole("region", { name: "Everyone on Halation" });
const everyoneLink = (page: Page) => side(page).getByRole("link", { name: "Everyone on Halation" });
const followButton = (page: Page, username: string) => main(page).locator(`[data-follow="${username}"]`);
/** The usernames a list shows, in the order it shows them. */
const shown = (page: Page) => everyone(page).locator("[data-follow]").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("data-follow")!));
const followSaved = (page: Page, username: string, method: "PUT" | "DELETE") =>
  page.waitForResponse((response) => response.url().endsWith(`/api/v1/people/${username}/follow`) && response.request().method() === method);

/** Presses "Show more" until `username` is listed, waiting each time for the people the answer brought. */
async function showUntilListed(page: Page, username: string) {
  // Far more pages than one run's people fill. Other runs' people can sit among them.
  for (let pressed = 0; pressed < 60 && (await followButton(page, username).count()) === 0; pressed++) {
    const answered = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/people/everyone");
    await everyone(page).getByRole("button", { name: "Show more" }).click();
    const answer = await answered;
    expect(answer.status()).toBe(200);
    const { people } = (await answer.json()) as { people: { username: string }[] };
    // The page has drawn what came once the last person of the answer is there.
    if (people.length > 0) await expect(followButton(page, people[people.length - 1].username)).toHaveCount(1);
  }
  await expect(followButton(page, username)).toHaveCount(1);
}

for (const width of [390, 1440, 2560]) {
  test(`everyone on Halation: the newest few for a person who follows nobody, the link under the search, every page of the list and a follow from it, at ${width} pixels`, async ({ browser }) => {
    const tag = drawTag();
    const page = await device(browser, { width, height: width === 390 ? 844 : 1000 });
    // More people than one page of everyone holds, so this run's own people alone need "Show more".
    const mine = await addPeople(tag, EVERYONE_PAGE_SIZE + 4);
    // Someone who never chose a username, and someone who will block the reader. Both joined after everyone else.
    const [{ id: nameless }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    await sql`insert into profiles (id, display_name, created_at) values (${nameless}, ${`Nameless ${tag}`}, now() + interval '10 years 1 hour')`;
    const [{ id: blocker }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
    await sql`insert into profiles (id, username, display_name, created_at) values (${blocker}, ${`ev_${tag}_blocker`}, ${`Blocker ${tag}`}, now() + interval '10 years 1 hour')`;

    const reader = `ev_${tag}_reader`;
    const readerId = await join(page, reader, `Reader ${tag}`);
    await sql`insert into blocks (blocker_id, blocked_id) values (${blocker}, ${readerId})`;
    await page.reload();

    // Following nobody: the newest few people on Halation, each with a link to their page and a way to follow.
    await expect(main(page).getByText("Nobody is told, and nothing is counted.")).toBeVisible();
    await expect(lately(page)).toHaveCount(0);
    await expect(names(page)).toHaveCount(0);
    await expect(onHalation(page).getByRole("listitem")).toHaveCount(EVERYONE_ON_PEOPLE_SHOWN);
    await expect(onHalation(page).getByRole("button", { name: /^Follow / })).toHaveCount(EVERYONE_ON_PEOPLE_SHOWN);
    await expect(onHalation(page).getByRole("button", { name: "Show more" })).toHaveCount(0);
    await expect(onHalation(page).getByRole("link", { name: "Show all" })).toHaveAttribute("href", "/people?show=everyone");
    // The link is under the search, whoever she follows.
    await expect(everyoneLink(page)).toHaveAttribute("href", "/people?show=everyone");
    const first = (await onHalation(page).locator("[data-follow]").first().getAttribute("data-follow"))!;
    await expect(onHalation(page).getByRole("link", { name: new RegExp(`@${first}$`) })).toHaveAttribute("href", `/@${first}`);
    // No count of any kind, no email, and never herself, the person with no username or the one who blocked her.
    await expect(main(page)).not.toContainText(/followers|\d+ following|\d+ films|example\.com/i);
    await expect(main(page)).not.toContainText(new RegExp(`@${reader}|Nameless ${tag}|Blocker ${tag}`));
    await expectFits(page);

    // Follow from that list. The button changes at once, she is named under "Following", and it is in the account.
    const saved = followSaved(page, first, "PUT");
    await onHalation(page).locator(`[data-follow="${first}"]`).click();
    await expect(onHalation(page).locator(`[data-follow="${first}"]`)).toHaveAttribute("aria-pressed", "true");
    expect((await saved).status()).toBe(201);
    await expect(names(page).getByRole("link")).toHaveCount(2);
    await expectFits(page);

    // Following someone: their activity as before, no list of people, and the link still under the search.
    await page.reload();
    await expect(lately(page)).toBeVisible();
    await expect(onHalation(page)).toHaveCount(0);
    await expect(names(page).getByRole("link")).toHaveCount(2);
    await expect(everyoneLink(page)).toBeVisible();
    await expect(everyoneLink(page)).not.toHaveAttribute("aria-current");
    // It sits between the search and the names she follows.
    const [searchBox, linkBox, namesBox] = await Promise.all([page.getByLabel("Search people").boundingBox(), everyoneLink(page).boundingBox(), names(page).boundingBox()]);
    expect(linkBox!.y).toBeGreaterThanOrEqual(searchBox!.y + searchBox!.height);
    expect(namesBox!.y).toBeGreaterThanOrEqual(linkBox!.y + linkBox!.height);
    await expectFits(page);

    // The link leads to everyone, at an address of its own: one page of them, and the rest with "Show more".
    await everyoneLink(page).click();
    await expect(page).toHaveURL("/people?show=everyone");
    await expect(everyoneLink(page)).toHaveAttribute("aria-current", "true");
    await expect(names(page).getByRole("link", { name: "All", exact: true })).not.toHaveAttribute("aria-current");
    await expect(lately(page)).toHaveCount(0);
    await expect(everyone(page).getByRole("listitem")).toHaveCount(EVERYONE_PAGE_SIZE);
    // The person she follows shows as followed, and nobody else does.
    await expect(followButton(page, first)).toHaveAttribute("aria-pressed", "true");
    await expect(everyone(page).locator('[data-follow][aria-pressed="true"]')).toHaveCount(1);
    await expectFits(page);

    const oldest = mine[mine.length - 1];
    await expect(followButton(page, oldest)).toHaveCount(0);
    await showUntilListed(page, oldest);
    const listed = await shown(page);
    // Every one of this run's people once, the newest first, and nobody twice.
    expect(listed.filter((username) => username.startsWith(`ev_${tag}_`))).toEqual(mine);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).not.toContain(reader);
    await expect(main(page)).not.toContainText(new RegExp(`Nameless ${tag}|Blocker ${tag}`));
    await expect(main(page)).not.toContainText(/followers|\d+ following|\d+ films|example\.com/i);
    await expectFits(page);

    // Follow from the list and leave at once, before the account has answered. The follow is still saved.
    await followButton(page, oldest).click();
    await page.reload();
    await expect
      .poll(async () => (await sql`select 1 from follows f join profiles p on p.id = f.followee_id where f.follower_id = ${readerId} and p.username = ${oldest}`).length)
      .toBe(1);
    await page.reload();
    await showUntilListed(page, oldest);
    await expect(followButton(page, oldest)).toHaveAttribute("aria-pressed", "true");
    await expect(names(page).getByRole("link")).toHaveCount(3);

    // One press unfollows, and pressing the link again goes back to "Lately".
    const unfollowed = followSaved(page, oldest, "DELETE");
    await followButton(page, oldest).click();
    expect((await unfollowed).status()).toBe(200);
    await expect(followButton(page, oldest)).toHaveAttribute("aria-pressed", "false");
    await everyoneLink(page).click();
    await expect(page).toHaveURL("/people");
    await expect(lately(page)).toBeVisible();
    await expect(everyone(page)).toHaveCount(0);

    await page.context().close();
  });
}

// Pictures of every state at three widths, for a person to look over. Only made when asked for:
//   EVERYONE_SHOTS=/some/folder ONLY=everyone-on-halation npm run test:account
// Never with REPEAT: the pictures are of this run's people as the first listed, which two runs at once cannot both be.
test("pictures of every state, for review", async ({ browser }) => {
  const folder = process.env.EVERYONE_SHOTS;
  test.skip(!folder, "Set EVERYONE_SHOTS to a folder to make them.");
  test.setTimeout(600_000);
  mkdirSync(folder!, { recursive: true });

  const tag = drawTag();
  const mine = await addPeople(tag, EVERYONE_PAGE_SIZE * 2 + 5, nameAt, 2);
  const page = await device(browser, { width: 1440, height: 900 });
  const readerId = await join(page, `ev_${tag}_wren`, "Wren Okafor");
  // What the person she follows watched, so "Lately" has something in it.
  const followed = mine[0];
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const films = await sql`insert into films (tmdb_id, title, year) values (936701, 'The Quiet Reel', 1974), (936702, 'Paper Harbour', 1981)
    on conflict (tmdb_id) do update set title = excluded.title returning id`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review)
    select p.id, ${films[0].id}, ${day(1)}, 4.5, 'Most of it is a room and a tape machine, and the last ten minutes are the tape.' from profiles p where p.username = ${followed}`;
  await sql`insert into logs (user_id, film_id, watched_on, rating, review) select p.id, ${films[1].id}, ${day(3)}, 3, '' from profiles p where p.username = ${followed}`;

  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }]) {
    await sql`delete from follows where follower_id = ${readerId}`;
    await page.setViewportSize(size);
    const shot = async (state: string, fullPage = false) => {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${folder}/${state}-${size.width}.png`, fullPage });
    };

    await page.goto("/people");
    await expect(onHalation(page).getByRole("listitem")).toHaveCount(EVERYONE_ON_PEOPLE_SHOWN);
    await shot("1-follows-nobody");
    const saved = followSaved(page, followed, "PUT");
    // She wrote a review this week, so she is under "Written this week" too.
    await onHalation(page).locator(`[data-follow="${followed}"]`).click();
    await saved;
    await expect(names(page).getByRole("link")).toHaveCount(2);
    await shot("2-follows-nobody-after-follow");

    await page.reload();
    await expect(lately(page).getByRole("listitem")).toHaveCount(2);
    await shot("3-follows-one-link-under-search");

    await everyoneLink(page).click();
    await expect(everyone(page).getByRole("listitem")).toHaveCount(EVERYONE_PAGE_SIZE);
    await shot("4-everyone");
    await shot("4-everyone-whole-page", true);
    await everyone(page).getByRole("button", { name: "Show more" }).scrollIntoViewIfNeeded();
    await shot("5-everyone-show-more");
    const more = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/people/everyone");
    await everyone(page).getByRole("button", { name: "Show more" }).click();
    await more;
    await expect(everyone(page).getByRole("listitem")).toHaveCount(EVERYONE_PAGE_SIZE * 2);
    const pressed = mine[EVERYONE_PAGE_SIZE + 1];
    const followedNow = followSaved(page, pressed, "PUT");
    await followButton(page, pressed).click();
    await followedNow;
    await followButton(page, pressed).evaluate((button) => button.scrollIntoView({ block: "center" }));
    await page.mouse.move(0, 0);
    await shot("6-everyone-after-follow");
  }
  await page.context().close();
});
