import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// The window that makes a list and puts films in it, on a copy of the site with no keys: the films are the
// demo's made-up ones and the list is kept in this browser.

test.use({ reducedMotion: "reduce" });

const lists = (page: Page) => page.getByRole("region", { name: "Lists" });
const search = (page: Page) => page.getByRole("searchbox", { name: "Search films to add" });
/** A film the search found: a poster that is pressed while the film is in the list. */
const found = (page: Page, name: RegExp) => page.getByRole("dialog").locator("button[aria-pressed]").and(page.getByRole("button", { name }));
const picked = (page: Page) => page.getByRole("list", { name: "Films in this list" }).getByRole("button");
/** The row of picked films, by the name of each one's button, in order. */
const expectPicked = (page: Page, names: string[]) =>
  expect.poll(() => picked(page).evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")))).toEqual(names);
const rows = (page: Page) => page.locator("[data-film]").getByRole("heading");

/** The films the search found. It is busy from a keystroke until the films for it are on screen. */
const results = (page: Page) => page.getByRole("dialog").locator("[aria-busy]");

/**
 * Types a search and waits until its films are on screen. The answer reaching the browser is too early:
 * the films of the search before are still drawn then.
 */
async function searchFor(page: Page, text: string) {
  await search(page).fill(text);
  await expect(results(page)).toHaveAttribute("aria-busy", "false");
}

test("a list is named and filled from the keyboard alone, in one window, and saved with Ctrl+Enter", async ({ page }) => {
  await page.goto("/profile");
  await lists(page).getByRole("button", { name: "New list" }).click();
  const window = page.getByRole("dialog", { name: "New list" });

  // The keyboard starts on the name. Nothing can be kept until the list has one.
  await expect(window.getByRole("textbox", { name: "Name" })).toBeFocused();
  await expect(window.getByRole("button", { name: "Create list" })).toBeDisabled();
  await page.keyboard.type("Night films");
  await page.keyboard.press("Tab");
  await page.keyboard.type("For after midnight");

  // Search, arrow to the film, Enter. The keyboard never leaves the search.
  await search(page).focus();
  await searchFor(page, "pears");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(found(page, /^Nine Pears, 2015/)).toHaveAttribute("aria-pressed", "true");
  await expectPicked(page, ["Remove Nine Pears, 2015"]);
  await expect(search(page)).toBeFocused();
  // What was typed is selected, so the next search replaces it without a key to clear it.
  expect(await search(page).evaluate((field: HTMLInputElement) => field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0))).toBe("pears");

  await page.keyboard.type("halogen");
  await expect(results(page)).toHaveAttribute("aria-busy", "false");
  await expect(found(page, /^Halogen, 2022/)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectPicked(page, ["Remove Nine Pears, 2015", "Remove Halogen, 2022"]);
  await expect(window.getByText("2 films")).toBeVisible();

  // Enter on a ticked film takes it out again, and Enter once more puts it back.
  await page.keyboard.press("Enter");
  await expect(picked(page)).toHaveCount(1);
  await expect(found(page, /^Halogen, 2022/)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await expect(picked(page)).toHaveCount(2);

  const { violations } = await new AxeBuilder({ page }).include("dialog[open]").analyze();
  expect(violations.filter(({ impact }) => impact === "serious" || impact === "critical").map(({ id }) => id)).toEqual([]);

  // Enter alone never saved the list. Ctrl+Enter does.
  await expect(window).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await expect(window).toBeHidden();
  await lists(page).getByRole("link", { name: /Night films/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Night films" })).toBeVisible();
  await expect(page.locator("main p", { hasText: "For after midnight" })).toBeVisible();
  await expect(rows(page)).toHaveText(["Nine Pears", "Halogen"]);

  // On the list's own page a film's poster and its title each open the film.
  const row = page.locator("[data-film]").first();
  const title = row.getByRole("link", { name: "Nine Pears", exact: true });
  const poster = row.getByRole("link", { name: "Nine Pears (2015)" });
  const address = await title.getAttribute("href");
  expect(address).toMatch(/^\/films\/.+/);
  await expect(poster).toHaveAttribute("href", address!);
  await poster.click();
  await expect(page).toHaveURL(address!);
  await expect(page.getByRole("heading", { level: 1, name: "Nine Pears" })).toBeVisible();
  await page.goBack();
  await row.getByRole("link", { name: "Nine Pears", exact: true }).click();
  await expect(page).toHaveURL(address!);
});

test("the arrows and Enter wait for the films that answer what was typed, and never pick one left from the search before", async ({ page }) => {
  await page.goto("/profile");
  await lists(page).getByRole("button", { name: "New list" }).click();
  // The first films, before anything is typed. Nine Pears is among them, and is not the first.
  await expect(found(page, /^Nine Pears, 2015/)).toBeVisible();
  await expect(results(page)).toHaveAttribute("aria-busy", "false");

  // The answer to "pears" is held back, as a slow connection would hold it.
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/v1/films?q=pears*", async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest((request) => request.url().includes("/api/v1/films?q=pears"));
  await search(page).fill("pears");

  // Before the search has asked, and then while its answer is on its way, the first films are still on screen.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await asked;
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(results(page)).toHaveAttribute("aria-busy", "true");
  await expect(picked(page)).toHaveCount(0);

  letGo();
  await expect(results(page)).toHaveAttribute("aria-busy", "false");
  await expect(picked(page)).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expectPicked(page, ["Remove Nine Pears, 2015"]);
});

test("the same window adds films to a list that exists: its films are ticked when found, and a press takes one out", async ({ page }) => {
  await page.goto("/profile");
  await lists(page).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Short ones");
  await searchFor(page, "pears");
  await found(page, /^Nine Pears/).click();
  await page.getByRole("dialog").getByRole("button", { name: "Create list" }).click();
  await lists(page).getByRole("link", { name: /Short ones/ }).click();
  await expect(rows(page)).toHaveText(["Nine Pears"]);

  await page.getByRole("button", { name: "Add films" }).click();
  const window = page.getByRole("dialog", { name: "Edit list" });
  await expect(search(page)).toBeFocused();
  await expect(window.getByRole("textbox", { name: "Name" })).toHaveValue("Short ones");
  // The film already in the list is in the row, and ticked where the search finds it.
  await expectPicked(page, ["Remove Nine Pears, 2015"]);
  await searchFor(page, "pears");
  await expect(found(page, /^Nine Pears/)).toHaveAttribute("aria-pressed", "true");

  await searchFor(page, "orbit");
  await found(page, /^A Quiet Orbit/).click();
  await searchFor(page, "halogen");
  await found(page, /^Halogen/).click();
  // Taken out from the row of picked films.
  await picked(page).first().click();
  await expectPicked(page, ["Remove A Quiet Orbit, 2019", "Remove Halogen, 2022"]);
  await window.getByRole("button", { name: "Save", exact: true }).click();
  await expect(window).toBeHidden();
  await expect(rows(page)).toHaveText(["A Quiet Orbit", "Halogen"]);

  // Cancel keeps nothing.
  await page.getByRole("button", { name: "Add films" }).click();
  await searchFor(page, "pears");
  await found(page, /^Nine Pears/).click();
  await window.getByRole("button", { name: "Cancel" }).click();
  await expect(rows(page)).toHaveText(["A Quiet Orbit", "Halogen"]);
});
