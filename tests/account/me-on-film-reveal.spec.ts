import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { CARD_SMALL_TEXT_MIN_PX } from "../../lib/config";
import { madeUpLog } from "../../lib/card/test-log";

// The reveal before the "You on film" card, and the light on the card (#287). See playwright.account.config.ts.
// Every log here is made up (lib/card/test-log.ts) and put straight into the database. Every test uses a person
// of its own, because they share one database, and a person's first press is only their first once.
//
// A browser with no graphics card draws the contact sheet in place of the slit-scan, as lib/reveal/choose.ts
// decides, so these tests take either on a laptop's screen. Which one is chosen where is tested in
// lib/reveal/choose.test.ts.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.87" } });

async function signIn(page: Page, username: string, name: string) {
  await page.goto("/profile");
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(`@${username}`)).toBeVisible();
}

/** Gives a person a made-up log of `count` films. Each call needs a seed of its own. */
async function giveLog(username: string, count: number, seed: number) {
  const [{ id: person }] = await sql<{ id: string }[]>`select id from profiles where username = ${username}`;
  const { films, logs } = madeUpLog(count, { seed });
  await sql`insert into films ${sql(
    films.map((film) => ({
      id: film.id,
      title: film.title,
      year: film.year,
      accent_hex: film.accent,
      countries: `{${film.countries.map((country) => `"${country}"`).join(",")}}`,
      facts: sql.json(film.colour ? { colour: film.colour } : {}),
    })),
  )}`;
  await sql`insert into people_credits ${sql(films.flatMap((film) => [
    { film_id: film.id, role: "director", position: 0, name: film.directors[0] },
    { film_id: film.id, role: "cinematography", position: 0, name: film.cinematographers[0] },
  ]))}`;
  await sql`insert into logs ${sql(logs.map((log) => ({
    user_id: person,
    film_id: log.filmId,
    rating: log.rating,
    watched_on: log.watchedOn,
    rewatch: log.rewatch,
    only_me: log.onlyMe,
    created_at: log.loggedAt,
    updated_at: log.changedAt,
  })))}`;
  return person;
}

const button = (page: Page) => page.getByRole("button", { name: "Me on film" });
const window_ = (page: Page) => page.getByRole("dialog", { name: "Me on film" });
/** The reveal once it is on the screen. Before that the window is only dark, which has no `data-reveal`. */
const reveal = (page: Page) => page.locator(".mof-reveal[data-reveal]");
const skip = (page: Page) => page.getByRole("button", { name: "Skip" });
const strip = (page: Page) => page.getByRole("slider", { name: /Films in order of release/ });
const readout = (page: Page) => page.locator(".yof-readout");
const halo = (page: Page) => page.locator("canvas.yof-halo");
const IDLE = /^(Point at a line to read it\. Pick a decade to open it\.|Drag to read a line\. Tap a decade to open it\.)$/;
const seen = (page: Page, person: string) => page.evaluate((key) => localStorage.getItem(key), `halation:reveal-seen:${person}`);

/** The card is whole and nothing is over it: no reveal, no Skip, and everything on it can be reached. */
async function onTheCard(page: Page) {
  await expect(page.locator(".mof-reveal")).toHaveCount(0);
  await expect(skip(page)).toHaveCount(0);
  await expect(page.locator(".yof-settling")).toHaveCount(0);
  await expect(readout(page)).toHaveText(IDLE);
  await expect(window_(page).getByRole("button", { name: "Turn over" })).toBeEnabled();
  expect(await page.locator("dialog [inert]:has(.yof-stage)").count()).toBe(0);
}

async function open(page: Page) {
  await page.goto("/profile");
  await page.waitForLoadState("networkidle");
  await button(page).click();
}

test("the first press plays the reveal, which ends on the card; every later press opens the card at once", async ({ page }) => {
  test.slow();
  await signIn(page, "reveal_first", "First Time");
  const person = await giveLog("reveal_first", 60, 871);
  await open(page);
  expect(await seen(page, person)).toBeNull();

  // The reveal covers the window, with Skip as the one control, and the card under it cannot be reached.
  await expect(reveal(page)).toHaveAttribute("data-reveal", /^(slit|sheet)$/, { timeout: 15_000 });
  await expect(skip(page)).toBeVisible();
  await expect(skip(page)).toBeFocused();
  expect(await page.locator("dialog [inert]:has(.yof-stage)").count()).toBe(1);
  // It is remembered from the moment it starts to play, in this browser, under the person's id.
  expect(await seen(page, person)).toBe("true");

  // Nobody touches anything, and it ends on the card by itself. The keyboard is on the window, so Tab reaches its controls.
  await expect(reveal(page)).toHaveCount(0, { timeout: 25_000 });
  await onTheCard(page);
  await expect(window_(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(window_(page).getByRole("button", { name: "Close" })).toBeFocused();
  await expect(window_(page).getByRole("heading", { name: "First on film" })).toBeVisible();

  // The second press, and one after the page is loaded again, open the card directly.
  await window_(page).getByRole("button", { name: "Close" }).click();
  await button(page).click();
  await onTheCard(page);
  await open(page);
  await onTheCard(page);
});

test("Skip and Escape end the reveal on the card at any moment, and Play again replays it", async ({ page }) => {
  await signIn(page, "reveal_skip", "Skip Along");
  await giveLog("reveal_skip", 45, 872);
  await open(page);

  // Skip, as early as it can be pressed: before the reveal has even been fetched.
  await skip(page).click();
  await onTheCard(page);
  await expect(window_(page)).toBeVisible();

  // Play again replays it. Escape ends it and leaves the window open.
  await window_(page).getByRole("button", { name: "Play again" }).click();
  await expect(reveal(page)).toHaveAttribute("data-reveal", /^(slit|sheet)$/, { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await onTheCard(page);
  await expect(window_(page)).toBeVisible();

  // Skip part way through, and Play again from the back of the card, which is turned to its front first.
  await window_(page).getByRole("button", { name: "Turn over" }).click();
  await window_(page).getByRole("button", { name: "Play again" }).click();
  await expect(reveal(page)).toHaveAttribute("data-reveal", /^(slit|sheet)$/, { timeout: 15_000 });
  await page.waitForTimeout(1_200);
  await skip(page).click();
  await onTheCard(page);
  await expect(window_(page).getByRole("button", { name: "Turn over" })).toBeVisible();

  // With nothing playing, Escape closes the window as it always did.
  await page.keyboard.press("Escape");
  await expect(window_(page)).toBeHidden();
  await expect(button(page)).toBeFocused();
});

test("with reduced motion there is no reveal: the first press goes straight to the card", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, "reveal_calm", "Calm Seas");
  await giveLog("reveal_calm", 45, 873);
  await open(page);
  await onTheCard(page);
  await expect(window_(page).getByRole("button", { name: "Play again" })).toHaveCount(0);
  // The card is the still its saved picture is: the five-star lines glow, and no light moves.
  await expect(page.locator(".yof-stage")).toHaveClass(/yof-still/);
  const box = (await strip(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  expect(await page.locator(".yof-stage").evaluate((el) => el.style.getPropertyValue("--yof-on"))).toBe("");
});

test("at rest no line glows; halation shows only where the light is, and goes when it leaves", async ({ page }) => {
  await signIn(page, "reveal_light", "Light Meter");
  await giveLog("reveal_light", 60, 874);
  await open(page);
  await skip(page).click();
  await onTheCard(page);
  const stage = page.locator(".yof-stage");
  const on = () => stage.evaluate((el) => Number(el.style.getPropertyValue("--yof-on") || "0"));
  const shown = () => halo(page).evaluate((el) => Number(getComputedStyle(el).opacity));

  // At rest, with the pointer away: the canvas the halation is drawn on does not show at all.
  await page.mouse.move(2, 2);
  await expect.poll(on).toBe(0);
  expect(await shown()).toBe(0);
  // The halation itself is drawn there, ready for the light, and the strip's own picture has no part of it.
  const drawn = await halo(page).evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    let lit = 0;
    for (let n = 3; n < data.length; n += 4) if (data[n] > 8) lit++;
    return lit / (data.length / 4);
  });
  expect(drawn).toBeGreaterThan(0.05);
  const print = () => page.locator("canvas.yof-print").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  const before = await print();

  // The light comes onto the strip: the halation eases in, only around the light, which is where the pointer is.
  const box = (await strip(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5, { steps: 4 });
  await expect.poll(on).toBeGreaterThan(0.98);
  expect(await shown()).toBeGreaterThan(0.98);
  const light = await stage.evaluate((el) => ({ x: parseFloat(el.style.getPropertyValue("--yof-hx")), mask: getComputedStyle(el.querySelector(".yof-halo")!).maskImage }));
  expect(light.x).toBeGreaterThan(60);
  expect(light.x).toBeLessThan(80);
  expect(light.mask).toContain("radial-gradient");
  // It was easing, not switched: part way in, it was part way on.
  await page.mouse.move(2, 2);
  await expect.poll(on).toBeLessThan(0.9);
  expect(await on()).toBeGreaterThan(0);
  // And when the light has left, nothing glows again. The strip's own picture never changed.
  await expect.poll(on).toBe(0);
  expect(await shown()).toBe(0);
  expect(await print()).toBe(before);

  // The keyboard carries the light to the film being read.
  await strip(page).focus();
  await page.keyboard.press("End");
  await expect.poll(on).toBeGreaterThan(0.98);
  expect(await stage.evaluate((el) => parseFloat(el.style.getPropertyValue("--yof-hx")))).toBeGreaterThan(80);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the reveal is the contact sheet, Skip is in reach of a thumb, and the card's small text can be read", async ({ page }) => {
    await signIn(page, "reveal_phone", "Pocket Size");
    await giveLog("reveal_phone", 60, 875);
    await open(page);
    await expect(reveal(page)).toHaveAttribute("data-reveal", "sheet", { timeout: 15_000 });

    // Skip: at least 44px each way, in the lower part of the screen, clear of its edges.
    const control = (await skip(page).boundingBox())!;
    expect(control.width).toBeGreaterThanOrEqual(44);
    expect(control.height).toBeGreaterThanOrEqual(44);
    expect(control.y).toBeGreaterThan(844 * 0.6);
    expect(control.y + control.height).toBeLessThanOrEqual(844 - 16);
    expect(control.x + control.width).toBeLessThanOrEqual(390 - 16);
    await skip(page).tap();
    await onTheCard(page);

    // The card fits the screen's width, and none of its small text is under the smallest size.
    const card = (await page.locator(".yof-stage").boundingBox())!;
    expect(card.x).toBeGreaterThanOrEqual(0);
    expect(card.x + card.width).toBeLessThanOrEqual(390);
    for (const small of [".yof-readout", ".yof-marks button", ".yof-made"]) {
      const size = await page.locator(small).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(size, small).toBeGreaterThanOrEqual(CARD_SMALL_TEXT_MIN_PX - 0.01);
    }
    // A finger on the strip moves the light and does not scroll the page.
    expect(await page.locator(".yof-stage").evaluate((el) => getComputedStyle(el).touchAction)).toBe("none");
  });
});
