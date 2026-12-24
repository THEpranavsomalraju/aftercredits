import { expect, test, type Page } from "@playwright/test";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.11" } });

// Deleting an account, with accounts and a database. See playwright.account.config.ts.
// Every test uses people and usernames of its own, because they share one database.

// "Delete account" is the last control of the Account screen, beside the profile's side column.
async function signIn(page: Page, email: string, path = "/profile/account") {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function chooseName(page: Page, username: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(username);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(`@${username}`)).toBeVisible();
}

const openWindow = (page: Page) => page.getByRole("button", { name: "Delete account" }).click();
const inWindow = (page: Page) => page.getByRole("dialog");
/** The cookies that hold the sign-in. */
const signInCookies = async (page: Page) => (await page.context().cookies()).filter(({ name }) => name.startsWith("sb-"));

test("a person deletes their account, is signed out everywhere, and starts from nothing when they come back", async ({ page, browser }) => {
  await signIn(page, "leaver@example.com");
  await chooseName(page, "leaver");
  const elsewhere = await browser.newPage();
  await signIn(elsewhere, "leaver@example.com");
  await expect(elsewhere.getByText("@leaver")).toBeVisible();

  await openWindow(page);
  const confirm = inWindow(page).getByRole("button", { name: "Delete account" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel("Type leaver to confirm").fill("leave");
  await expect(confirm).toBeDisabled();
  // Typed with a capital, so what reaches the server is what was typed and not the username the page holds.
  await page.getByLabel("Type leaver to confirm").fill("Leaver");
  expect(await signInCookies(page)).not.toEqual([]);
  const sent = page.waitForRequest("**/api/v1/me");
  await confirm.click();
  expect((await sent).postDataJSON()).toEqual({ username: "Leaver" });
  await expect(inWindow(page).getByText("You’re signed out.")).toBeVisible();
  // The sign-in is gone from this browser, and not only refused by the server.
  expect(await signInCookies(page)).toEqual([]);
  await inWindow(page).getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL("/join");

  // The page they came from, and their other browser, ask for a sign-in again.
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/join/);
  await elsewhere.reload();
  await expect(elsewhere).toHaveURL(/\/join/);

  await signIn(page, "leaver@example.com");
  await expect(page.getByRole("heading", { name: "Choose your name" })).toBeVisible();
});

test("a tab left open from before cannot delete the person who signed in since", async ({ page, context }) => {
  await signIn(page, "switcher@example.com");
  await chooseName(page, "switcher");
  await openWindow(page);
  await page.getByLabel("Type switcher to confirm").fill("switcher");

  const later = await context.newPage();
  await later.goto("/profile/account");
  await later.getByRole("button", { name: "Sign out" }).click();
  await expect(later).toHaveURL(/\/join/);
  await signIn(later, "arriver@example.com");
  await chooseName(later, "arriver");

  await inWindow(page).getByRole("button", { name: "Delete account" }).click();
  await expect(inWindow(page).getByText("That isn’t the username of the account signed in here.")).toBeVisible();
  await later.reload();
  await expect(later.getByText("@arriver")).toBeVisible();
});

test("a person who cancels, or whose request fails, keeps their account", async ({ page }) => {
  await signIn(page, "keeper@example.com");
  await chooseName(page, "keeper");
  await openWindow(page);
  await inWindow(page).getByRole("button", { name: "Cancel" }).click();
  await expect(inWindow(page)).toBeHidden();

  await page.route("**/api/v1/me", (route) => route.abort());
  await openWindow(page);
  await page.getByLabel("Type keeper to confirm").fill("keeper");
  await inWindow(page).getByRole("button", { name: "Delete account" }).click();
  await expect(inWindow(page).getByRole("alert")).toContainText("your account may or may not be deleted");
  await page.reload();
  await expect(page.getByText("@keeper")).toBeVisible();
});
