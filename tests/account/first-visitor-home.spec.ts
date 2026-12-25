import { expect, test, type Page } from "@playwright/test";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.61" } });

// The home page a visitor who is not signed in gets at "/" (#261), and the home page a signed-in person keeps.
// See playwright.account.config.ts. This copy of the site is built as the live site is, so nothing made up may
// stand in for a film. With no TMDB token, as on GitHub, the page stands on its words alone. On a laptop whose
// .env.local has a token it also shows the day's films from the list in lib/config.ts, so the tests ask for neither.

const early = (page: Page) => page.getByRole("heading", { level: 1, name: "You’re early" });

test("a visitor who is not signed in gets the introduction at /, and stays at /", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL("/");
  await expect(early(page)).toBeVisible();
  await expect(page.getByText("It’s in beta and hardly anyone has written yet.", { exact: false })).toBeVisible();

  // What is different here, each under its own heading.
  for (const name of ["Double bills", "Reviews and Thoughts", "The Everyone score", "You on film", "Your Letterboxd history", "In progress"]) {
    await expect(page.getByRole("heading", { level: 3, name, exact: true })).toBeVisible();
  }

  // Search engines may list it, unlike a person's page.
  expect(response?.headers()["x-robots-tag"]).toBeUndefined();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "index, follow");

  // Nothing of the signed-in site, and nothing made up.
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Log a film" })).toHaveCount(0);
  await expect(page.getByText(/Made-up films|In cinemas|A Quiet Orbit|Low Tide Motel|Loved this week|Loved by/)).toHaveCount(0);

  // The footer every page has, with the TMDB credit.
  await expect(page.getByRole("contentinfo").getByText("This product uses the TMDB API")).toBeVisible();
});

test("its links lead to the join page, to seeing a history first and to the promises", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Create account" }).first().click();
  await expect(page).toHaveURL("/join");
  await expect(page.getByLabel("Password")).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/join");

  await page.goto("/");
  await page.getByRole("link", { name: "See your film history first" }).first().click();
  await expect(page).toHaveURL("/try");
  await expect(page.getByRole("heading", { name: "See your film history" })).toBeVisible();

  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "What you can count on" }).click();
  await expect(page).toHaveURL("/promises");
  // And the promises page leads back to it.
  await page.getByRole("link", { name: "Halation" }).click();
  await expect(page).toHaveURL("/");
  await expect(early(page)).toBeVisible();
});

test("the Reviews and Thoughts tabs can be pressed, and by the arrow keys, and the page does not move", async ({ page }) => {
  await page.goto("/");
  const tabs = page.getByRole("tablist", { name: "An example review and an example thought" });
  const review = page.getByText("Travis turns his chair away from the glass", { exact: false });
  const joke = page.getByText("Cinema is back.");
  await tabs.scrollIntoViewIfNeeded();

  // Reviews is open first.
  await expect(tabs.getByRole("tab", { name: "Reviews" })).toHaveAttribute("aria-selected", "true");
  await expect(review).toBeVisible();
  await expect(joke).toBeHidden();
  // The films, the double bill and the score arrive after the rest of the page, and the gray boxes that hold their
  // places are swapped for them a moment after the page has loaded. With no TMDB token there is nothing to put
  // there, so the page gets shorter then. The height is measured once that has happened.
  await expect(page.getByLabel("Loading films")).toHaveCount(0);
  const height = await page.evaluate(() => document.documentElement.scrollHeight);

  await tabs.getByRole("tab", { name: "Thoughts" }).click();
  await expect(joke).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "Thoughts" }).getByText("It doesn’t point to anything in the film.")).toBeVisible();
  await expect(review).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);

  await tabs.getByRole("tab", { name: "Reviews" }).click();
  await expect(review).toBeVisible();
  await expect(page.getByRole("tabpanel", { name: "Reviews" }).getByText("In Reviews")).toBeVisible();

  // The arrow keys choose a tab, and leave the carousel where it was.
  await page.keyboard.press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "Thoughts" })).toBeFocused();
  await expect(joke).toBeVisible();
  await expect(page.getByText(/\b2\sof\s\d/)).toHaveCount(0);
});

test("the page cannot be opened by its own name, and fits a phone with nothing off the side", async ({ page }) => {
  expect((await page.request.get("/visitor/home")).status()).toBe(404);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(early(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a signed-in person still gets their own home page at /", async ({ page }) => {
  await page.goto("/join");
  await page.getByLabel("Email").fill("first_home_regular@example.com");
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill("first_home_regular");
  await page.getByLabel("Name", { exact: true }).fill("Regular");
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible();
  await expect(early(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible();
  await expect(early(page)).toHaveCount(0);
  await expect(page.getByText("hardly anyone has written yet")).toHaveCount(0);
});
