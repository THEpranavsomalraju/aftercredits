import { expect, test } from "@playwright/test";

// On GitHub the app runs without keys, so the profile is kept in the browser. How profiles are saved in the
// database is tested in app/api/v1/me/profile/route.test.ts.
test("a new person picks a random username and sees it on their profile", async ({ page }) => {
  await page.goto("/welcome");
  // With sign-in keys, a signed-out browser is sent to the join page.
  test.skip(new URL(page.url()).pathname !== "/welcome", "The welcome step needs a signed-in page.");

  await page.getByRole("button", { name: "Pick a random one" }).click();
  const username = await page.getByLabel("Username").inputValue();
  expect(username).toMatch(/^[a-z]+_[a-z]+$/);

  await page.getByLabel("Name", { exact: true }).fill("Tess");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(`You are @${username}.`)).toBeVisible();

  await page.goto("/profile");
  await expect(page.getByText(`@${username}`)).toBeVisible();
});
