import { expect, test, type Page } from "@playwright/test";

// The log window, used the way a person in a hurry uses it: without the mouse.
//
// On GitHub the app runs without keys, so it is signed in, shows the demo's made-up films and keeps logs in the
// browser. With keys in .env.local a signed-out browser is sent to the join page, and these are skipped.

// Without motion, nothing is read halfway through a fade.
test.use({ reducedMotion: "reduce" });

/** Presses the right arrow until the rating is the one asked for, as a person would. */
async function rateWithArrows(page: Page, name: string) {
  const star = page.getByRole("dialog").getByRole("radio", { name, exact: true });
  for (let presses = 0; presses < 12 && !(await star.isChecked()); presses++) await page.keyboard.press("ArrowRight");
  await expect(star).toBeChecked();
  await expect(star).toBeFocused();
}

test("logging a film by keyboard alone: search, pick, rate, write the details and the review, save", async ({ page }) => {
  await page.goto("/");
  const logAFilm = page.getByRole("button", { name: "Log a film" });
  test.skip((await logAFilm.count()) === 0, "The log window needs a signed-in page.");

  // The button works once the page's scripts have loaded, so press until the window is there.
  const window = page.getByRole("dialog");
  const search = window.getByRole("combobox", { name: "Search films to log" });
  await expect(async () => {
    if (!(await search.isVisible())) await logAFilm.click();
    await expect(search).toBeVisible({ timeout: 2000 });
  }).toPass();

  // Search, then the arrow keys and Enter pick.
  await expect(search).toBeFocused();
  await page.keyboard.type("Halogen");
  const films = window.getByRole("option");
  await expect(films.first()).toContainText("Halogen");
  await expect(films.first()).toHaveAttribute("aria-selected", "true");
  if ((await films.count()) > 1) {
    await page.keyboard.press("ArrowDown");
    await expect(films.nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
  }
  await page.keyboard.press("Enter");
  await expect(window.getByRole("heading", { name: "Halogen" })).toBeVisible();

  // The keyboard starts on the stars.
  await rateWithArrows(page, "4 stars");
  await page.keyboard.press("Tab");
  await expect(window.getByRole("checkbox", { name: "Did not finish" })).toBeFocused();

  // The details line asks its question, and takes whatever is written.
  await page.keyboard.press("Tab");
  const line = window.getByRole("textbox", { name: "Where and how you watched it" });
  await expect(line).toBeFocused();
  await expect(line).toHaveAttribute("placeholder", "Where and how did you watch it?");
  await page.keyboard.type("on 35mm at the Prism with Maya, again");

  // Tab goes on to what was understood, part by part, and each part has a menu.
  await page.keyboard.press("Tab");
  await expect(window.getByRole("button", { name: "on 35mm. Change" })).toBeFocused();
  await page.keyboard.press("Tab");
  const where = window.getByRole("button", { name: "at the Prism. Change" });
  await expect(where).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(window.getByRole("menuitemradio", { name: "Where" })).toBeFocused();
  // Escape closes the menu and not the window.
  await page.keyboard.press("Escape");
  await expect(window.getByRole("menu")).toHaveCount(0);
  await expect(where).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(window.getByRole("button", { name: "with Maya only you see this. Change" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(window.getByRole("button", { name: "rewatch. Change" })).toBeFocused();

  // The spoiler switch is only there once there are words.
  await expect(window.getByRole("checkbox", { name: "Mark as spoiler" })).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(window.getByRole("textbox", { name: "Your review" })).toBeFocused();
  await page.keyboard.type("The last shot earns it.");
  await expect(window.getByRole("checkbox", { name: "Mark as spoiler" })).toBeVisible();

  // Ctrl and Enter saves from anywhere in the window.
  await page.keyboard.press("Control+Enter");
  await expect(window.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await expect(window.getByText("On 35mm; the Prism; With Maya; Rewatch")).toBeVisible();
  await expect(window.getByText("The last shot earns it.")).toBeVisible();
  await expect(window.getByRole("link", { name: "Read reviews" })).toBeFocused();
});

test("a rating alone is one action, and a part the window misread can be moved by keyboard", async ({ page }) => {
  await page.goto("/films/orbit");
  const logThis = page.getByRole("button", { name: "Log this film" });
  test.skip((await logThis.count()) === 0, "The log window needs a signed-in page.");

  const window = page.getByRole("dialog");
  await expect(async () => {
    if (!(await window.isVisible())) await logThis.first().click();
    await expect(window).toBeVisible({ timeout: 2000 });
  }).toPass();

  // Nothing but the stars is asked for. Save waits for them.
  const save = window.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await rateWithArrows(page, "3.5 stars");
  await expect(save).toBeEnabled();

  // No "at", so the place is kept as written, as a note. The person says where it belongs.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Sam’s place, home alone");
  await page.keyboard.press("Tab");
  const note = window.getByRole("button", { name: "Sam’s place, version note. Change" });
  await expect(note).toBeFocused();
  // "home alone" is not taken for "at home".
  await expect(window.getByRole("button", { name: "home alone, version note. Change" })).toBeVisible();
  await expect(window.getByRole("button", { name: "at home. Change" })).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(window.getByRole("menuitemradio", { name: "Version note" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(window.getByRole("menuitemradio", { name: "Where" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(window.getByRole("button", { name: "at Sam’s place. Change" })).toBeVisible();
  // Back in the line, the words are as they were written.
  await expect(window.getByRole("textbox", { name: "Where and how you watched it" })).toHaveValue("Sam’s place, home alone");

  // Enter in the line saves.
  await window.getByRole("textbox", { name: "Where and how you watched it" }).focus();
  await page.keyboard.press("Enter");
  await expect(window.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
  await expect(window.getByText("home alone; Sam’s place")).toBeVisible();
});

test("on a phone the log window is a sheet at the bottom of the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/films/orbit");
  const logThis = page.getByRole("button", { name: "Log this film" });
  test.skip((await logThis.count()) === 0, "The log window needs a signed-in page.");

  const window = page.getByRole("dialog");
  await expect(async () => {
    if (!(await window.isVisible())) await logThis.first().click();
    await expect(window).toBeVisible({ timeout: 2000 });
  }).toPass();
  const box = await window.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.x)).toBe(0);
  expect(Math.round(box!.width)).toBe(390);
  expect(Math.round(box!.y + box!.height)).toBe(844);

  // A suggestion is only a quicker way to type: pressing one writes it into the line.
  await window.getByRole("textbox", { name: "Where and how you watched it" }).click();
  await window.getByRole("group", { name: "Suggestions" }).getByRole("button", { name: "at home" }).click();
  await expect(window.getByRole("textbox", { name: "Where and how you watched it" })).toHaveValue("at home");
});
