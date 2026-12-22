import { expect, test } from "@playwright/test";
import { APP_NAME } from "../../lib/config";

// The simplest possible check: the app starts and shows its name.
// Signed-out visitors land on the join page, which shows the name too.
test("the first page shows the app name", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(APP_NAME, { exact: true }).first()).toBeVisible();
});
