import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.13" } });

// Following a person where follows are kept in the account. See playwright.account.config.ts.
// Every test uses people of its own, because they share one database. Every person is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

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

/** Signs in someone who already has a username. */
async function signIn(page: Page, email: string, path: string) {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(path);
}

/**
 * Follows a person through the route, from the person's own signed-in page, the way the Follow button does.
 * Following with the button itself, from a search, is in tests/account/people.spec.ts.
 */
async function followByRoute(page: Page, username: string): Promise<number> {
  return page.evaluate(async (name) => {
    const { person } = (await (await fetch("/api/v1/me/following")).json()) as { person: string };
    return (await fetch(`/api/v1/people/${name}/follow`, { method: "PUT", headers: { "X-Signed-In-As": person } })).status;
  }, username);
}

/** The person's own list of who they follow, at /profile/following. */
const followingSection = (page: Page) => page.getByRole("region", { name: "Following" });
/** The names beside "Lately" on the People page. */
const followingNames = (page: Page) => page.getByRole("navigation", { name: "Following" });
const NOBODY = "You’re not following anyone.";
const buttonFor = (page: Page, username: string) => page.locator(`[data-follow="${username}"]`);
const followsOf = async (username: string) =>
  (await sql`select count(*)::int as n from follows join profiles on profiles.id = follower_id where username = ${username}`)[0].n as number;

test("a follow is still there after a reload and in a second browser, and unfollowing with the button is kept too", async ({ page, browser }) => {
  const idaPage = await (await browser.newContext()).newPage();
  await join(idaPage, "ida_followed@example.com", "/people");

  await join(page, "noor_follows@example.com", "/profile/following");
  await expect(followingSection(page).getByText(NOBODY)).toBeVisible();

  expect(await followByRoute(page, "ida_followed")).toBe(201);
  await page.reload();
  // Ida is listed, and her button says she is followed.
  await expect(followingSection(page).getByText("@ida_followed")).toBeVisible();
  await expect(buttonFor(page, "ida_followed")).toHaveAttribute("aria-pressed", "true");
  await expect(buttonFor(page, "ida_followed")).toContainText("Following");
  // Nobody made up is beside her: with a database the page lists real people only.
  await expect(followingSection(page).getByRole("listitem")).toHaveCount(1);
  // She is named beside "Lately" on People too.
  await page.goto("/people");
  await expect(followingNames(page).getByRole("listitem")).toHaveCount(2);
  await page.goto("/profile/following");

  // The same person in a browser that has never seen this one.
  const second = await (await browser.newContext()).newPage();
  await signIn(second, "noor_follows@example.com", "/profile/following");
  await expect(buttonFor(second, "ida_followed")).toHaveAttribute("aria-pressed", "true");

  // Unfollowing with the button is one press, saved through the route. She stays in the list, so it can be taken back.
  const saved = page.waitForResponse((response) => response.url().endsWith("/api/v1/people/ida_followed/follow") && response.request().method() === "DELETE");
  await buttonFor(page, "ida_followed").click();
  expect((await saved).status()).toBe(200);
  await expect(buttonFor(page, "ida_followed")).toHaveAttribute("aria-pressed", "false");
  expect(await followsOf("noor_follows")).toBe(0);
  // Pressing it again follows her again, and once more unfollows.
  await buttonFor(page, "ida_followed").click();
  await expect.poll(() => followsOf("noor_follows")).toBe(1);
  await buttonFor(page, "ida_followed").click();
  await expect.poll(() => followsOf("noor_follows")).toBe(0);

  await page.reload();
  await expect(followingSection(page).getByText(NOBODY)).toBeVisible();
  await second.reload();
  await expect(followingSection(second).getByText(NOBODY)).toBeVisible();
});

test("a second person cannot learn that they are followed, or who anyone else follows", async ({ page, browser }) => {
  const olaPage = await (await browser.newContext()).newPage();
  await join(olaPage, "ola_followed@example.com", "/people");
  await join(page, "pim_follows@example.com", "/people");
  expect(await followByRoute(page, "ola_followed")).toBe(201);
  expect(await followsOf("pim_follows")).toBe(1);

  // Ola's own People page says nothing of it.
  await olaPage.reload();
  await expect(olaPage.getByLabel("Search people")).toBeVisible();
  await expect(followingNames(olaPage)).toHaveCount(0);
  await expect(olaPage.getByRole("main")).not.toContainText("pim_follows");
  // Her own list of who she follows does not either.
  await olaPage.goto("/profile/following");
  await expect(followingSection(olaPage).getByText(NOBODY)).toBeVisible();
  await expect(olaPage.getByRole("main")).not.toContainText("pim_follows");

  // Her profile does not either.
  await olaPage.goto("/profile");
  await expect(olaPage.getByRole("main")).not.toContainText("pim_follows");

  // And nothing she can ask the site gives it away.
  const asked = await olaPage.evaluate(async () => {
    const { person, following } = (await (await fetch("/api/v1/me/following")).json()) as { person: string; following: unknown[] };
    const tried: Record<string, { status: number; text: string }> = {};
    const addresses = [
      "/api/v1/me/following?user=pim_follows",
      "/api/v1/me/followers",
      "/api/v1/people/ola_followed/followers",
      "/api/v1/people/ola_followed/follow",
      "/api/v1/people/pim_follows/following",
      "/api/v1/people/pim_follows/follow",
      "/api/v1/people/pim_follows",
    ];
    for (const address of addresses) {
      const response = await fetch(address);
      tried[address] = { status: response.status, text: await response.text() };
    }
    // Following him herself and taking it back answers as it would for anyone.
    const headers = { "X-Signed-In-As": person };
    const followed = await fetch("/api/v1/people/pim_follows/follow", { method: "PUT", headers });
    const followedText = await followed.text();
    const unfollowed = await fetch("/api/v1/people/pim_follows/follow", { method: "DELETE", headers });
    return { following, tried, followed: { status: followed.status, text: followedText }, unfollowed: { status: unfollowed.status, text: await unfollowed.text() } };
  });

  expect(asked.following).toEqual([]);
  // Her own list, whatever the address says, and nothing else answers at all.
  expect(asked.tried["/api/v1/me/following?user=pim_follows"]).toMatchObject({ status: 200 });
  expect(asked.tried["/api/v1/me/following?user=pim_follows"].text).not.toContain("ola_followed");
  for (const address of Object.keys(asked.tried).slice(1)) {
    // 404 where there is no such route, 405 where the route only takes a follow or an unfollow.
    expect([404, 405], address).toContain(asked.tried[address].status);
    expect(asked.tried[address].text).not.toContain("pim_follows");
  }
  expect(asked.followed.status).toBe(201);
  expect(asked.followed.text).not.toContain("ola_followed");
  expect(asked.unfollowed.status).toBe(200);

  // Pim's follow of her is as it was.
  expect(await followsOf("pim_follows")).toBe(1);
});

test("an unfollow the server refuses puts the person back and says so", async ({ page, browser }) => {
  const ravPage = await (await browser.newContext()).newPage();
  await join(ravPage, "rav_followed@example.com", "/people");
  await join(page, "sem_follows@example.com", "/profile/following");
  expect(await followByRoute(page, "rav_followed")).toBe(201);
  await page.reload();
  await expect(buttonFor(page, "rav_followed")).toHaveAttribute("aria-pressed", "true");

  await page.route("**/api/v1/people/rav_followed/follow", (route) =>
    route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } }),
  );
  await buttonFor(page, "rav_followed").click();
  await expect(page.getByRole("alert").filter({ hasText: "The site didn’t answer. Nothing was changed. Try again." })).toBeVisible();
  await expect(buttonFor(page, "rav_followed")).toHaveAttribute("aria-pressed", "true");
  expect(await followsOf("sem_follows")).toBe(1);

  // With the route answering again, the same button works, and the line goes.
  await page.unroute("**/api/v1/people/rav_followed/follow");
  await buttonFor(page, "rav_followed").click();
  await expect(buttonFor(page, "rav_followed")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("alert").filter({ hasText: "The site didn’t answer" })).toHaveCount(0);
  await expect.poll(() => followsOf("sem_follows")).toBe(0);
});
