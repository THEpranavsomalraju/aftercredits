import { expect, test, type Page } from "@playwright/test";

// The welcome step is one screen, and every way out of it is decided by afterWelcomePath
// (lib/auth/paths.ts). These run signed in, which is how the app runs without keys (as on
// GitHub). With keys in .env.local a signed-out browser is sent to the join page, and they are skipped.

/** Opens the welcome step as a person with no profile yet. */
async function openWelcome(page: Page, address = "/welcome") {
  await page.goto(address);
  test.skip(new URL(page.url()).pathname === "/join", "Needs a signed-in browser.");
  await expect(page.getByRole("heading", { name: "Choose your name" })).toBeVisible();
}

async function keepProfile(page: Page) {
  await page.getByLabel("Username").fill("mara_v");
  await page.getByLabel("Name", { exact: true }).fill("Mara V");
  await page.getByRole("button", { name: "Continue" }).click();
}

test("keeping a profile goes to Home, with no second step", async ({ page }) => {
  await openWelcome(page);
  await keepProfile(page);
  await expect(page).toHaveURL("/");
});

test("“Do this later” goes to Home", async ({ page }) => {
  await openWelcome(page);
  await page.getByRole("link", { name: "Do this later" }).click();
  await expect(page).toHaveURL("/");
});

test("a person sent to sign in from a film goes back to that film", async ({ page }) => {
  await openWelcome(page, `/welcome?next=${encodeURIComponent("/films/pears")}`);
  await keepProfile(page);
  await expect(page).toHaveURL("/films/pears");
});

test("an address on another website is refused", async ({ page }) => {
  await openWelcome(page, `/welcome?next=${encodeURIComponent("https://example.com/films")}`);
  await expect(page.getByRole("link", { name: "Do this later" })).toHaveAttribute("href", "/");
  await keepProfile(page);
  await expect(page).toHaveURL("/");
});

test("a random username is put in the field, and is on the profile after", async ({ page }) => {
  await openWelcome(page);
  await page.getByRole("button", { name: "Pick a random one" }).click();
  const username = await page.getByLabel("Username").inputValue();
  expect(username).toMatch(/^[a-z]+_[a-z]+$/);

  await page.getByLabel("Name", { exact: true }).fill("Tess");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/profile");
  await expect(page.getByText(`@${username}`)).toBeVisible();
});
