import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type Response } from "@playwright/test";
import { FAVOURITES_MAX } from "../../lib/config";

// Runs axe, an accessibility checker, on the main screens. It catches what a
// machine can see: text with too little contrast, buttons and fields without a
// name, headings and landmarks out of order. It does not replace trying the
// site with a keyboard and on a real phone.
//
// On GitHub the app runs without keys, so it is signed in and shows the demo
// films. With keys in .env.local a signed-out browser is sent to the join page,
// and the signed-in screens below are then checked as that page.
const screens = ["/", "/films", "/films/pears", "/reviews/r0", "/people", "/profile", "/profile/log", "/profile/want-to-watch", "/profile/account", "/import", "/join", "/try", "/promises", "/privacy", "/terms", "/welcome"];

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

/** An answer from the film search, which the log window and the film pickers ask for their films. */
function isFilmSearch(response: Response): boolean {
  return new URL(response.url()).pathname === "/api/v1/films";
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

  // The button works once the page's scripts have loaded, so press until the window is open. Only the window is
  // asked for here: once it is open it covers the button, and another press would never land.
  const logWindow = page.getByRole("dialog");
  const filmsAnswered = page.waitForResponse(isFilmSearch);
  await expect(async () => {
    if (!(await logWindow.isVisible())) await logAFilm.click();
    await expect(logWindow).toBeVisible({ timeout: 2000 });
  }).toPass();
  // The window opens empty and asks the search for its films, which is slow the first time the app is asked.
  await filmsAnswered;
  const firstFilm = logWindow.getByRole("option").first();
  await expect(firstFilm).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);

  await firstFilm.click();
  // While the details line is being written, its suggestions are quiet gray words on the film's color.
  const line = page.getByRole("textbox", { name: "Where and how you watched it" });
  await line.click();
  await expect(page.getByRole("group", { name: "Suggestions" }).getByRole("button").first()).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);

  // Left alone, the line shows what was understood, and a part's menu opens over the window.
  await line.fill("at home with Maya");
  await page.getByRole("textbox", { name: "Your review" }).fill("Fine.");
  await page.getByRole("button", { name: "at home. Change" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
});

test("favourites being arranged, and the edit profile window, have no serious accessibility findings", async ({ page }) => {
  // A profile is kept in the browser, so one is put there before the page loads. The person is made up.
  await page.addInitScript(() => {
    localStorage.setItem("profile:v1", JSON.stringify({ username: "mara", displayName: "Mara Okafor", about: "Slow films." }));
  });
  await page.goto("/profile");
  // Signed out, the browser is sent to the join page and there is no profile to check.
  test.skip(new URL(page.url()).pathname !== "/profile", "The profile needs a signed-in page.");
  await expect(page.getByRole("heading", { name: "Favourites" })).toBeVisible();
  const addAFilm = page.getByRole("button", { name: "Add a film" });

  // The button works once the page's scripts have loaded, so press until the window is open, and then wait for
  // its films as the log window's test does.
  const picker = page.getByRole("dialog", { name: "Add to favourites" });
  const filmsAnswered = page.waitForResponse(isFilmSearch);
  await expect(async () => {
    if (!(await picker.isVisible())) await addAFilm.click();
    await expect(picker).toBeVisible({ timeout: 2000 });
  }).toPass();
  await filmsAnswered;
  const films = picker.getByRole("list").getByRole("button");
  await expect(films.first()).toBeVisible();
  await films.nth(0).click();
  await films.nth(1).click();
  await expect(page.getByText(`2 of ${FAVOURITES_MAX} favourites`)).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Arrange" }).click();
  await expect(page.getByRole("button", { name: /^Remove .+ from your favourites$/ })).toHaveCount(2);
  expect(await seriousFindings(page)).toEqual([]);
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Edit profile" }).click();
  const link = page.getByLabel("Link, if you want one");
  await link.fill("http://mara.example");
  await link.blur();
  // The reason a link is refused is drawn in the main text color, the same as a refused username.
  await expect(page.getByText("Use a link that starts with https://")).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
});
