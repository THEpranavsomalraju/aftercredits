import { expect, test } from "@playwright/test";

// The Films page opens in layers over every film, and anything typed or chosen swaps them for the films that fit.
// These run with no TMDB token, so the films are the made-up ones and the day's programme, which is only ever
// TMDB's films, is not there: "Every film" is the layer that always is.

const everyFilm = { name: "Every film" };

test("a search swaps the layers for the films that fit, at the same address", async ({ page }) => {
  await page.goto("/films");
  await expect(page.getByRole("heading", everyFilm)).toBeVisible();

  await page.getByRole("searchbox", { name: "Search films" }).fill("pears");
  await expect(page).toHaveURL(/\/films\?q=pears$/);
  await expect(page.getByRole("heading", everyFilm)).toBeHidden();
  await expect(page.getByRole("link", { name: /Nine Pears/ })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "match" })).toBeVisible();

  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/films$/);
  await expect(page.getByRole("heading", everyFilm)).toBeVisible();
});

test("a filter or a sort swaps the layers for the films that fit", async ({ page }) => {
  await page.goto("/films");
  await page.getByRole("combobox", { name: "Genre" }).selectOption("Drama");
  await expect(page).toHaveURL(/\/films\?genre=Drama$/);
  await expect(page.getByRole("heading", everyFilm)).toBeHidden();

  await page.goto("/films");
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("newest");
  await expect(page).toHaveURL(/\/films\?sort=newest$/);
  await expect(page.getByRole("heading", everyFilm)).toBeHidden();
});

test("showing more films keeps the layers", async ({ page }) => {
  await page.goto("/films?page=2");
  await expect(page.getByRole("heading", everyFilm)).toBeVisible();
});

test("on a phone the sort and the filters fold behind one button", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/films");
  const filters = page.getByRole("button", { name: "Filters" });
  const genre = page.getByRole("combobox", { name: "Genre" });
  await expect(filters).toHaveAttribute("aria-expanded", "false");
  await expect(genre).toBeHidden();

  await filters.click();
  await expect(filters).toHaveAttribute("aria-expanded", "true");
  await expect(genre).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Sort by" })).toBeVisible();
});

test("on a phone the filters are open already when one is in use", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/films?genre=Drama");
  await expect(page.getByRole("combobox", { name: "Genre" })).toBeVisible();
});

test("on a wide screen there is no Filters button", async ({ page }) => {
  await page.goto("/films");
  await expect(page.getByRole("button", { name: "Filters" })).toBeHidden();
  await expect(page.getByRole("combobox", { name: "Genre" })).toBeVisible();
});
