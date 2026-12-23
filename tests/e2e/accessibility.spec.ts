import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// Runs axe, an accessibility checker, on the main screens. It catches what a
// machine can see: text with too little contrast, buttons and fields without a
// name, headings and landmarks out of order. It does not replace trying the
// site with a keyboard and on a real phone.
//
// On GitHub the app runs without keys, so it is signed in and shows the demo
// films. With keys in .env.local a signed-out browser is sent to the join page,
// and the signed-in screens below are then checked as that page.
const screens = ["/", "/films", "/films/pears", "/reviews/r0", "/people", "/profile", "/import", "/join", "/try", "/promises", "/welcome"];

// Without motion, nothing is measured halfway through a fade.
test.use({ reducedMotion: "reduce" });

/** The findings that stop someone using the page. Smaller ones are left to a person to judge. */
async function seriousFindings(page: Page): Promise<string[]> {
  // The page has arrived once no part of it is still marked as loading.
  await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
  // Next.js draws its own development button in this element. It is not part of the site.
  const { violations } = await new AxeBuilder({ page }).exclude("nextjs-portal").analyze();
  return violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.map((node) => node.target.join(" ")).join(", ")})`);
}

for (const width of [1280, 360]) {
  test.describe(`at ${width}px wide`, () => {
    test.use({ viewport: { width, height: 800 } });

    for (const path of screens) {
      test(`${path} has no serious accessibility findings`, async ({ page }) => {
        await page.goto(path);
        expect(await seriousFindings(page)).toEqual([]);
      });
    }
  });
}

test("the log window has no serious accessibility findings", async ({ page }) => {
  await page.goto("/");
  const logAFilm = page.getByRole("button", { name: "Log a film" });
  // Signed out, there is no header and so no log window to check.
  test.skip((await logAFilm.count()) === 0, "The log window needs a signed-in page.");

  // The button works once the page's scripts have loaded, so press until the window is there.
  const firstFilm = page.getByRole("dialog").getByRole("button").nth(1);
  await expect(async () => {
    if (!(await firstFilm.isVisible())) await logAFilm.click();
    await expect(firstFilm).toBeVisible({ timeout: 2000 });
  }).toPass();
  expect(await seriousFindings(page)).toEqual([]);

  await firstFilm.click();
  await page.getByRole("button", { name: "Add details" }).click();
  // A chosen chip is drawn in the film's color, the look most likely to lose contrast.
  await page.getByRole("button", { name: "At home" }).click();
  expect(await seriousFindings(page)).toEqual([]);
});
