import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
const ADDRESS = { "x-real-ip": "203.0.113.136" };
test.use({ extraHTTPHeaders: ADDRESS });

// Block and Report, from the menu on a person's profile and on a review, and "Blocked" on the Account screen
// (#272, #36). See playwright.account.config.ts. Every test uses people and a film of its own, because they share
// one database. Every person and film is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** The one admin this file signs in as. See ADMINS in playwright.account.config.ts. */
const ADMIN_EMAIL = "reports_admin@example.com";

/** Signs a new person in and gives them a username, which is the first part of their email. Gives their account id. */
async function join(page: Page, email: string, name: string, path = "/people"): Promise<string> {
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

/** A second person with a browser of their own, which stays open. */
async function another(browser: Browser, email: string, name: string): Promise<{ page: Page; id: string }> {
  const page = await (await browser.newContext({ extraHTTPHeaders: ADDRESS })).newPage();
  return { page, id: await join(page, email, name) };
}

/** Puts a made-up film in the database, as if somebody had opened it before. This copy has no TMDB token. */
async function addFilm(tmdbId: number, title: string): Promise<string> {
  await sql`insert into films (tmdb_id, title, year) values (${tmdbId}, ${title}, 2019) on conflict (tmdb_id) do nothing`;
  return `/films/tmdb-${tmdbId}`;
}

/** A public review of the film by that person. Gives its id. */
async function addReview(person: string, tmdbId: number, words: string): Promise<string> {
  const [{ id }] = await sql`
    insert into logs (user_id, film_id, watched_on, rating, review)
    select ${person}, id, '2026-12-20', 4, ${words} from films where tmdb_id = ${tmdbId} returning logs.id`;
  return id as string;
}

const blocksBetween = (a: string, b: string) => sql`select blocker_id, blocked_id from blocks where blocker_id in (${a}, ${b}) and blocked_id in (${a}, ${b})`;
const followsBetween = (a: string, b: string) => sql`select 1 from follows where follower_id in (${a}, ${b}) and followee_id in (${a}, ${b})`;
const reviews = (page: Page) => page.locator("#reviews").getByRole("article");
/** The page once it has arrived: not the gray boxes that hold its place. */
const drawn = (page: Page) => page.locator("main:not([aria-busy])");
/** What a page says, without the address, which is the one thing two not-found pages may differ in. */
const wordsOf = async (page: Page) => (await drawn(page).innerText()).trim();

test("a block from a profile ends follows, hides each from the other everywhere, tells nobody, and is undone from Account", async ({ page, browser }) => {
  const film = await addFilm(936001, "Glass Orchard");
  const tess = await join(page, "blk_tess@example.com", "Tess Arden");
  const { page: marasPage, id: mara } = await another(browser, "blk_mara@example.com", "Mara Quill");
  await addReview(mara, 936001, "The orchard is the only honest character.");
  await addReview(tess, 936001, "Two hours of glass and patience.");
  await sql`insert into follows (follower_id, followee_id) values (${tess}, ${mara}), (${mara}, ${tess})`;

  // Before: each sees the other.
  await page.goto(film);
  await expect(reviews(page).filter({ hasText: "The orchard is the only honest character." })).toBeVisible();
  await page.goto("/@blk_mara");
  await expect(page.getByRole("heading", { level: 1, name: "Mara Quill" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Following blk_mara" })).toBeVisible();

  // The menu has both, and "Block" asks first. Cancel does nothing.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Copy link", "Report", "Block"]);
  await page.getByRole("menuitem", { name: "Block" }).click();
  const confirm = page.getByRole("dialog", { name: "Block Mara Quill?" });
  await expect(confirm).toContainText("You won’t see each other’s reviews or profiles while signed in, and neither of you will follow the other. Mara Quill isn’t told.");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  expect(await blocksBetween(tess, mara)).toHaveLength(0);

  // "Block" blocks, and lands on the list where it can be taken back.
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Block" }).click();
  await confirm.getByRole("button", { name: "Block", exact: true }).click();
  await expect(page).toHaveURL("/profile/account#blocked");
  const blocked = page.getByRole("region", { name: "Blocked" });
  await expect(blocked.getByRole("listitem")).toHaveText([/Mara Quill\s*@blk_mara/]);
  await expect(blocked.getByRole("button", { name: "Unblock blk_mara" })).toBeVisible();
  expect(await blocksBetween(tess, mara)).toEqual([{ blocker_id: tess, blocked_id: mara }]);
  // Neither follows the other now.
  expect(await followsBetween(tess, mara)).toHaveLength(0);

  // To Tess, Mara is nobody: her page, her review, the search and the People page.
  await page.goto("/@blk_nobody");
  const nobody = await wordsOf(page);
  expect(nobody).toContain("That person isn’t here");
  await page.goto("/@blk_mara");
  expect(await wordsOf(page)).toBe(nobody);
  await page.goto(film);
  await expect(page.locator("#reviews")).toBeVisible();
  await expect(page.getByText("The orchard is the only honest character.")).toHaveCount(0);
  expect(await (await page.request.get("/api/v1/people/search?q=blk_mara")).json()).toEqual({ people: [], more: false });
  await page.goto("/people");
  await expect(drawn(page)).toBeVisible();
  await expect(page.getByText("Mara Quill")).toHaveCount(0);
  await page.goto("/");
  await expect(drawn(page)).toBeVisible();
  await expect(page.getByText("Mara Quill")).toHaveCount(0);

  // To Mara, Tess is nobody too, in exactly the words a username nobody has gets, and nothing says why.
  await marasPage.goto("/@blk_nobody");
  const nobodyForMara = await wordsOf(marasPage);
  await marasPage.goto("/@blk_tess");
  expect(await wordsOf(marasPage)).toBe(nobodyForMara);
  await marasPage.goto(film);
  await expect(marasPage.locator("#reviews")).toBeVisible();
  await expect(marasPage.getByText("Two hours of glass and patience.")).toHaveCount(0);
  expect(await (await marasPage.request.get("/api/v1/people/search?q=blk_tess")).json()).toEqual({ people: [], more: false });
  await marasPage.goto("/people");
  await expect(drawn(marasPage)).toBeVisible();
  await expect(marasPage.getByText("Tess Arden")).toHaveCount(0);
  // Her own Account screen has no list, and her own list of blocks is empty.
  await marasPage.goto("/profile/account");
  await expect(marasPage.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(marasPage.getByRole("heading", { name: "Blocked" })).toHaveCount(0);
  expect(await (await marasPage.request.get("/api/v1/me/blocks")).json()).toEqual({ keptIn: "account", person: mara, blocked: [] });
  // Every route that names Tess answers Mara as it answers a name nobody has.
  for (const part of ["favourites", "lists", "logs", "reviews", "shared"]) {
    const [hers, nobodys] = [await marasPage.request.get(`/api/v1/people/blk_tess/${part}`), await marasPage.request.get(`/api/v1/people/blk_nobody/${part}`)];
    expect([part, hers.status(), await hers.text()]).toEqual([part, nobodys.status(), await nobodys.text()]);
    expect(hers.status()).toBe(404);
  }

  // Tess takes it back with one press. The row stays until the page is opened again, so a slip costs nothing.
  await page.goto("/profile/account");
  await blocked.getByRole("button", { name: "Unblock blk_mara" }).click();
  await expect(blocked.getByRole("button", { name: "Block blk_mara" })).toBeVisible();
  await expect.poll(async () => (await blocksBetween(tess, mara)).length).toBe(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Account" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Blocked" })).toHaveCount(0);

  // Each is there for the other again. The follows the block ended do not come back.
  await page.goto("/@blk_mara");
  await expect(page.getByRole("heading", { level: 1, name: "Mara Quill" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Follow blk_mara" })).toBeVisible();
  await marasPage.goto("/@blk_tess");
  await expect(marasPage.getByRole("heading", { level: 1, name: "Tess Arden" })).toBeVisible();
  expect(await followsBetween(tess, mara)).toHaveLength(0);
});

test("a block from a review takes the writer's reviews off the page at once, with Undo in their place", async ({ page, browser }) => {
  const film = await addFilm(936002, "Paper Tide");
  const ines = await join(page, "blk_ines@example.com", "Ines Vale");
  const { page: otosPage, id: oto } = await another(browser, "blk_oto@example.com", "Oto Brandt");
  await otosPage.context().close();
  const review = await addReview(oto, 936002, "A tide that never once comes in.");

  await page.goto(film);
  const row = reviews(page).filter({ hasText: "A tide that never once comes in." });
  await row.getByRole("button", { name: "More: review by blk_oto" }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Report review", "Block blk_oto"]);
  await page.getByRole("menuitem", { name: "Block blk_oto" }).click();
  await page.getByRole("dialog", { name: "Block blk_oto?" }).getByRole("button", { name: "Block", exact: true }).click();

  await expect(page.getByText("You’ve blocked blk_oto.")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await blocksBetween(ines, oto)).toEqual([{ blocker_id: ines, blocked_id: oto }]);
  expect((await page.request.get(`/api/v1/reviews/${review}`)).status()).toBe(404);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();
  await expect(page.getByText("You’ve blocked blk_oto.")).toHaveCount(0);
  expect(await blocksBetween(ines, oto)).toHaveLength(0);

  // From the review's own screen, which is then gone for the reader: they land on the list.
  await page.goto(`/reviews/${review}`);
  await page.getByRole("button", { name: "More: review by blk_oto" }).click();
  await page.getByRole("menuitem", { name: "Block blk_oto" }).click();
  await page.getByRole("dialog", { name: "Block blk_oto?" }).getByRole("button", { name: "Block", exact: true }).click();
  await expect(page).toHaveURL("/profile/account#blocked");
  await expect(page.getByRole("region", { name: "Blocked" }).getByRole("listitem")).toHaveText([/Oto Brandt\s*@blk_oto/]);
});

test("a report on a person and on a review is saved with its reason, reaches the admins' list, and tells the person nothing", async ({ page, browser }) => {
  const film = await addFilm(936003, "Lantern Year");
  const rhea = await join(page, "rpt_rhea@example.com", "Rhea Lindqvist");
  const { page: salsPage, id: sal } = await another(browser, "rpt_sal@example.com", "Sal Moretti");
  const review = await addReview(sal, 936003, "The ending is that she was the lantern all along.");

  // A person, from their profile: a reason and a few words.
  await page.goto("/@rpt_sal");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Report" }).click();
  const onPerson = page.getByRole("dialog", { name: "Report Sal Moretti" });
  await expect(onPerson.getByRole("radio")).toHaveCount(4);
  // Nothing can be sent until a reason is chosen.
  await expect(onPerson.getByRole("button", { name: "Report", exact: true })).toBeDisabled();
  await onPerson.getByRole("radio", { name: "Spam" }).check();
  await onPerson.getByRole("textbox", { name: "More (optional)" }).fill("  The same link under every film.  ");
  await onPerson.getByRole("button", { name: "Report", exact: true }).click();
  const sent = page.getByRole("dialog", { name: "Report sent" });
  await expect(sent).toContainText("Sal Moretti isn’t told.");
  await sent.getByRole("button", { name: "Done" }).click();
  await expect(sent).toBeHidden();
  expect(await sql`select reporter_id, target_type, target_id, reason, status from reports where reporter_id = ${rhea}`).toEqual([
    { reporter_id: rhea, target_type: "person", target_id: sal, reason: "Spam: The same link under every film.", status: "open" },
  ]);

  // A review, from its menu on the film's page: a reason alone is enough.
  await page.goto(film);
  await reviews(page).getByRole("button", { name: "More: review by rpt_sal" }).click();
  await page.getByRole("menuitem", { name: "Report review" }).click();
  const onReview = page.getByRole("dialog", { name: "Report rpt_sal’s review" });
  await expect(onReview.getByRole("radio")).toHaveCount(5);
  await onReview.getByRole("radio", { name: "Spoilers with no warning" }).check();
  await onReview.getByRole("button", { name: "Report", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Report sent" })).toBeVisible();
  expect(await sql`select target_type, target_id, reason from reports where reporter_id = ${rhea} and target_type = 'review'`).toEqual([
    { target_type: "review", target_id: review, reason: "Spoilers with no warning" },
  ]);
  // Nothing was blocked, and the review is still there for everyone.
  expect(await blocksBetween(rhea, sal)).toHaveLength(0);

  // Sal is told nothing: no page of his names a report, and his own review has no menu.
  for (const path of ["/profile", "/profile/account", film, "/"]) {
    await salsPage.goto(path);
    await expect(drawn(salsPage)).toBeVisible();
    // "Report a problem" at the foot of every page is the site's own, and is not about him.
    await expect(salsPage.getByText(/reported|a report\b|Spoilers with no warning|The same link under every film/i)).toHaveCount(0);
  }

  // The admins' list has both, oldest first, with who made them and the reason. Nobody else has that page.
  const missing = await page.request.get("/admin/reports");
  expect(missing.status()).toBe(404);
  const admin = await (await browser.newContext({ extraHTTPHeaders: ADDRESS })).newPage();
  await join(admin, ADMIN_EMAIL, "Reports Admin");
  await admin.goto("/admin/reports");
  await expect(admin.getByRole("heading", { level: 1, name: "Reports" })).toBeVisible();
  const mine = admin.getByRole("listitem").filter({ hasText: "by @rpt_rhea" });
  await expect(mine).toHaveCount(2);
  await expect(mine.nth(0)).toContainText("@rpt_sal");
  await expect(mine.nth(0)).toContainText("Spam: The same link under every film.");
  await expect(mine.nth(1)).toContainText("Review by @rpt_sal");
  await expect(mine.nth(1)).toContainText("Spoilers with no warning");
  await expect(mine.nth(1)).toContainText("The ending is that she was the lantern all along.");
});

// Pictures of the menu, both windows and the list, for a person to look over. Only made when asked for:
//   BLOCK_REPORT_SHOTS=/some/folder npm run test:account
test("pictures of every state, for review", async ({ page, browser }) => {
  const folder = process.env.BLOCK_REPORT_SHOTS;
  test.skip(!folder, "Set BLOCK_REPORT_SHOTS to a folder to make them.");
  test.setTimeout(600_000);
  mkdirSync(folder!, { recursive: true });

  const film = await addFilm(936004, "The Quiet Reel");
  const reader = await join(page, "shots_wren@example.com", "Wren Okafor");
  const { page: theirs, id: writer } = await another(browser, "shots_jonah@example.com", "Jonah Petrakis");
  await theirs.context().close();
  const { page: more, id: second } = await another(browser, "shots_adele@example.com", "Adele Marchetti");
  await more.context().close();
  await sql`update profiles set about = 'Late shows, front row.' where id = ${writer}`;
  const review = await addReview(writer, 936004, "It trusts you to listen. Most of the film is a room and a tape machine, and the last ten minutes are the tape.");
  await addReview(second, 936004, "I wanted to like the silence more than I did.");

  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }]) {
    await sql`delete from blocks where blocker_id = ${reader}`;
    await page.setViewportSize(size);
    const shot = async (state: string) => {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${folder}/${state}-${size.width}.png` });
    };

    await page.goto("/@shots_jonah");
    await shot("profile-menu-closed");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await shot("profile-menu-open");
    await page.getByRole("menuitem", { name: "Block" }).click();
    await shot("profile-block-confirm");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Report" }).click();
    await shot("profile-report-window");
    await page.getByRole("radio", { name: "Spam" }).check();
    await page.getByRole("textbox", { name: "More (optional)" }).fill("The same link under every film.");
    await shot("profile-report-window-filled");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    await page.goto(film);
    const row = reviews(page).filter({ hasText: "It trusts you to listen." });
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot("review-menu-closed");
    await row.getByRole("button", { name: "More: review by shots_jonah" }).click();
    await shot("review-menu-open");
    await page.getByRole("menuitem", { name: "Report review" }).click();
    await shot("review-report-window");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await row.getByRole("button", { name: "More: review by shots_jonah" }).click();
    await page.getByRole("menuitem", { name: "Block shots_jonah" }).click();
    await shot("review-block-confirm");
    await page.getByRole("dialog").getByRole("button", { name: "Block", exact: true }).click();
    await expect(page.getByText("You’ve blocked shots_jonah.")).toBeVisible();
    await shot("review-blocked-undo");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(row).toBeVisible();

    await page.goto(`/reviews/${review}`);
    await shot("review-screen-menu-closed");
    await page.getByRole("button", { name: "More: review by shots_jonah" }).click();
    await shot("review-screen-menu-open");
    await page.keyboard.press("Escape");

    await sql`insert into blocks (blocker_id, blocked_id, created_at) values (${reader}, ${writer}, now()), (${reader}, ${second}, now() - interval '1 day')`;
    await page.goto("/profile/account#blocked");
    await page.getByRole("heading", { name: "Blocked" }).evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot("account-blocked");
  }
});
