import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { madeUpLog, type MadeUpTaste } from "../../lib/card/test-log";

// "You on film" on a person's own profile, printed from the logs in their account, and opened with "Me on film". See playwright.account.config.ts.
// Every log here is made up (lib/card/test-log.ts) and put straight into the database, because a real one would
// need TMDB. Every test uses people of its own, because they share one database.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.22" } });

async function signIn(page: Page, email: string, username: string, name: string) {
  await page.goto("/profile");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(`@${username}`)).toBeVisible();
}

/** Gives a person a made-up log of `count` films. Each call needs a seed of its own. */
async function giveLog(username: string, count: number, taste: MadeUpTaste & { seed: number }) {
  const [{ id: person }] = await sql<{ id: string }[]>`select id from profiles where username = ${username}`;
  const { films, logs } = madeUpLog(count, taste);
  const rows = <T>(list: T[]) => Array.from({ length: Math.ceil(list.length / 500) }, (_, n) => list.slice(n * 500, n * 500 + 500));
  for (const some of rows(films)) {
    await sql`insert into films ${sql(
      some.map((film) => ({
        id: film.id,
        title: film.title,
        year: film.year,
        accent_hex: film.accent,
        // An array as Postgres writes one. No made-up country has a quote or a brace in its name.
        countries: `{${film.countries.map((country) => `"${country}"`).join(",")}}`,
        facts: sql.json(film.colour ? { colour: film.colour } : {}),
      })),
    )}`;
    await sql`insert into people_credits ${sql(some.flatMap((film) => [
      { film_id: film.id, role: "director", position: 0, name: film.directors[0] },
      { film_id: film.id, role: "cinematography", position: 0, name: film.cinematographers[0] },
    ]))}`;
  }
  for (const some of rows(logs)) {
    await sql`insert into logs ${sql(some.map((log) => ({
      user_id: person,
      film_id: log.filmId,
      rating: log.rating,
      watched_on: log.watchedOn,
      rewatch: log.rewatch,
      only_me: log.onlyMe,
      created_at: log.loggedAt,
      updated_at: log.changedAt,
    })))}`;
  }
  return { films, logs };
}

const card = (page: Page) => page.locator(".yof-stage:has(.yof-front)");
const strip = (page: Page) => page.getByRole("slider", { name: /Films in order of release/ });
const readout = (page: Page) => page.locator(".yof-readout");
const IDLE = "Point at a line to read it. Pick a decade to open it.";
/** The strip as it is drawn, so a test can tell whether anything on it changed. */
const drawn = (page: Page) => page.locator("canvas.yof-print").evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

/**
 * Opens the profile, presses "Me on film", and waits until the card is whole in its window and its words are
 * showing. A person's first press plays the reveal (tests/account/me-on-film-reveal.spec.ts), which is skipped here.
 */
async function openCard(page: Page) {
  await page.goto("/profile");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Me on film" }).click();
  await printed(page);
  await expect(readout(page)).toHaveText(IDLE);
}

/** Skips the reveal when one is playing, and waits until the card is whole with nothing over it. */
async function printed(page: Page) {
  const skip = page.getByRole("button", { name: "Skip" });
  await expect(skip.or(page.locator(".yof-quiet"))).toBeVisible();
  if (await skip.isVisible()) await skip.click();
  await expect(skip).toHaveCount(0);
  await expect(page.locator(".yof-settling")).toHaveCount(0);
  await expect(page.locator("canvas.yof-print")).toBeVisible();
}

test("with too few films there is one line and no card", async ({ page }) => {
  await signIn(page, "few@example.com", "few", "Few Films");
  await giveLog("few", 4, { seed: 301 });
  await page.goto("/profile");
  await expect(page.getByText("You on film is printed from your first 10 films.")).toBeVisible();
  // One line: no heading of its own, and the way to the import screen is the profile's (#271).
  await expect(page.getByRole("heading", { name: "You on film" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Me on film" })).toHaveCount(0);
  await expect(card(page)).toHaveCount(0);
});

test("Me on film opens the card in a window that fills the screen, and Escape or Close hands focus back", async ({ page }) => {
  await signIn(page, "wren@example.com", "wren", "Wren Abara");
  await giveLog("wren", 30, { seed: 308 });
  await page.goto("/profile");
  const button = page.getByRole("button", { name: "Me on film" });
  const window = page.getByRole("dialog", { name: "Me on film" });
  // The card is not on the page, and "Play my taste" is gone.
  await expect(button).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Play my taste" })).toHaveCount(0);

  await button.click();
  await expect(window).toBeVisible();
  await printed(page);
  // "Play again" replays the reveal. It is a working button in the window, not a disabled one.
  await expect(window.getByRole("button", { name: "Play again" })).toBeEnabled();
  await expect(window.getByRole("heading", { name: "Wren on film" })).toBeVisible();
  // It covers the whole screen, and the card is in the middle of it.
  const screen = page.viewportSize()!;
  const filled = (await window.boundingBox())!;
  expect(Math.round(filled.width)).toBe(screen.width);
  expect(Math.round(filled.height)).toBe(screen.height);
  const placed = (await card(page).boundingBox())!;
  expect(Math.abs(placed.x + placed.width / 2 - screen.width / 2)).toBeLessThan(2);
  expect(placed.y + placed.height).toBeLessThanOrEqual(screen.height);

  // Tab never reaches the page behind the window. Between its last control and its first, the browser's own bar has the keyboard.
  for (let press = 0; press < 12; press++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest("dialog")))).toBe(true);
  }

  // With the card turned over, Escape turns it back first, and only the next one closes the window.
  await window.getByRole("button", { name: "Turn over" }).click();
  await page.keyboard.press("Escape");
  await expect(window.getByRole("button", { name: "Turn over" })).toBeVisible();
  await expect(window).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(window).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await window.getByRole("button", { name: "Close" }).click();
  await expect(window).toBeHidden();
  await expect(button).toBeFocused();
  await expect(card(page)).toHaveCount(0);
});

test("the card names the person and its films, and reads one film at a time without touching the strip", async ({ page }) => {
  await signIn(page, "devm@example.com", "devm", "Dev Malhotra");
  const { films } = await giveLog("devm", 40, { seed: 302, middleYear: 2008, yearSpread: 9 });
  await openCard(page);

  await expect(page.getByRole("heading", { name: "Dev on film" })).toBeVisible();
  await expect(page.getByText("A print struck from 40 films.")).toBeVisible();

  // Pointing at a line changes the fixed line under the strip, and nothing that is drawn on the strip.
  const before = await drawn(page);
  const box = (await strip(page).boundingBox())!;
  // Decades are set apart, so not every place on the strip is a film: walk along it until one is under the pointer.
  let along = 0.3;
  await expect(async () => {
    along += 0.03;
    await page.mouse.move(box.x + box.width * along, box.y + box.height * 0.5);
    await expect(readout(page)).toHaveText(/, (19|20)\d\d\. (Not rated|[\d½]+ stars?)\./, { timeout: 500 });
  }).toPass();
  expect(await drawn(page)).toBe(before);
  await expect(page.locator(".yof-tick")).toBeHidden();
  await page.mouse.move(2, 2);
  await expect(readout(page)).toHaveText(IDLE);

  // The arrow keys walk film by film, oldest first, with a tick in the margin and still nothing on the strip.
  const oldest = [...films].sort((a, b) => a.year! - b.year!)[0];
  await strip(page).focus();
  await page.keyboard.press("Home");
  await expect(readout(page)).toContainText(`, ${oldest.year}.`);
  await expect(strip(page)).toHaveAttribute("aria-valuenow", "1");
  await expect(page.locator(".yof-tick")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(strip(page)).toHaveAttribute("aria-valuenow", "2");
  await page.keyboard.press("End");
  await expect(strip(page)).toHaveAttribute("aria-valuenow", "40");
  expect(await drawn(page)).toBe(before);
});

test("a decade opens to fill the strip with every title, and All years goes back", async ({ page }) => {
  await signIn(page, "inesc@example.com", "inesc", "Ines Carvalho");
  const { films } = await giveLog("inesc", 300, { seed: 303, middleYear: 1962, yearSpread: 14 });
  await openCard(page);

  const sixties = films.filter((film) => film.year! >= 1960 && film.year! < 1970);
  await page.getByRole("button", { name: "Open the 1960s" }).click();
  await expect(page.locator(".yof-marks")).toContainText(`The 1960s: ${sixties.length} films`);
  await expect(page.locator(".yof-line")).toHaveCount(sixties.length);
  await expect(page.locator(".yof-line").first()).toContainText(sixties.find((film) => film.year === Math.min(...sixties.map((one) => one.year!)))!.title.slice(0, 4));
  await expect(page.locator(".yof-count")).toHaveText(new RegExp(`^1 to \\d+ of ${sixties.length}$`));
  await expect(readout(page)).toHaveText("Brighter is rated higher. Point at a line for the rest.");

  // A year mark along the top jumps to that year.
  await page.getByRole("button", { name: "Go to 1965" }).click();
  await expect(readout(page)).toContainText(", 1965.");
  await expect(page.getByRole("button", { name: "Go to 1965" })).toHaveAttribute("aria-current", "true");

  // Pointing at an open line names it below, and the line itself stays as it was.
  const line = page.locator(".yof-line").nth(sixties.length - 1);
  const lineBefore = await line.evaluate((el) => getComputedStyle(el).cssText + el.className);
  await line.scrollIntoViewIfNeeded();
  await line.hover();
  await expect(readout(page)).toContainText(", 1969.");
  expect(await line.evaluate((el) => getComputedStyle(el).cssText + el.className)).toBe(lineBefore);

  await page.getByRole("button", { name: "All years" }).click();
  await expect(page.locator(".yof-line")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open the 1960s" })).toBeVisible();
  await expect(readout(page)).toHaveText(IDLE);

  // The keyboard opens the decade of the film being read, and Escape closes it.
  await strip(page).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.locator(".yof-line").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".yof-line")).toHaveCount(0);
  // That Escape closed the decade, and not the window the card is in.
  await expect(page.getByRole("dialog", { name: "Me on film" })).toBeVisible();
});

test("the back has each finding with its count and its films, and the key", async ({ page }) => {
  await signIn(page, "rhea@example.com", "rhea", "Rhea");
  await giveLog("rhea", 300, { seed: 304 });
  await openCard(page);

  await page.getByRole("button", { name: "Turn over" }).click();
  const back = page.getByRole("group", { name: "Inspection report" });
  await expect(back).toBeVisible();
  await expect(back.getByText(/^Ana Reyes: \d+ films, more than anyone else\.$/)).toBeVisible();
  await expect(back.getByText(/^The 19\d0s: \d+ films, more than any other decade\.$/)).toBeVisible();
  await expect(back.getByText(/^Seen again: \d+\./)).toBeVisible();
  await expect(back.getByText(/^Ratings, half a star to five\./)).toBeVisible();
  await expect(back.getByText("Each band of light is one film, oldest on the left. A dark gap parts one decade from the next.")).toBeVisible();
  await expect(back.getByText(/^Bright bands: \d+ of the highest rated and the films named, set apart\. The other \d+ sit faint behind them\.$/)).toBeVisible();
  await expect(back.getByText("Film data from TMDB and Wikidata.")).toBeVisible();
  // The front cannot be reached while the back is up.
  await expect(page.locator(".yof-front")).toHaveAttribute("inert", "");
  await page.getByRole("button", { name: "Turn back" }).click();
  await expect(page.locator(".yof-front")).not.toHaveAttribute("inert", "");
});

test("a log of 3,000 films is printed, and stays smooth while dragging along it", async ({ page }) => {
  test.slow();
  await signIn(page, "long@example.com", "long", "Long Haul");
  await giveLog("long", 3000, { seed: 305, yearSpread: 26 });
  await openCard(page);
  await expect(page.getByText("A print struck from 3,000 films.")).toBeVisible();

  // Measured again until pointing at the strip reads a film, in case the page moved after the card was printed.
  let box = (await strip(page).boundingBox())!;
  let along = 0.2;
  await expect(async () => {
    await card(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
    box = (await strip(page).boundingBox())!;
    along += 0.01;
    await page.mouse.move(box.x + box.width * along, box.y + box.height / 2);
    await expect(readout(page)).not.toHaveText(IDLE, { timeout: 500 });
  }).toPass();
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.mouse.down();
  // How long each frame takes while the pointer is dragged from one end of the strip to the other.
  const gaps = page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const seen: number[] = [];
        let last = performance.now();
        const tick = (now: number) => {
          seen.push(now - last);
          last = now;
          if (seen.length < 90) requestAnimationFrame(tick);
          else resolve(seen);
        };
        requestAnimationFrame(tick);
      }),
  );
  const read = new Set<string>();
  for (let step = 1; step <= 120; step++) {
    await page.mouse.move(box.x + 4 + ((box.width - 8) * step) / 120, box.y + box.height / 2);
    read.add((await readout(page).textContent()) ?? "");
  }
  await page.mouse.up();
  const frames = (await gaps).sort((a, b) => a - b);
  expect(read.size).toBeGreaterThan(60);
  expect(frames[Math.floor(frames.length / 2)]).toBeLessThan(34);
  expect(frames[Math.floor(frames.length * 0.95)]).toBeLessThan(100);
  // A drag reads. It does not open a decade.
  await expect(page.locator(".yof-line")).toHaveCount(0);

  // The largest decade opens, and every film in it has a line.
  await strip(page).focus();
  await page.keyboard.press("Enter");
  expect(await page.locator(".yof-line").count()).toBeGreaterThan(200);
  await page.getByRole("button", { name: "All years" }).click();
  await expect(page.locator(".yof-line")).toHaveCount(0);
});

test("with reduced motion the card is the finished print: nothing plays before it, leans or follows the pointer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, "calm@example.com", "calm", "Calm");
  await giveLog("calm", 60, { seed: 306 });
  await page.goto("/profile");
  await page.getByRole("button", { name: "Me on film" }).click();
  // As soon as the window is open, the card is already whole.
  await expect(readout(page)).toHaveText(IDLE);
  await expect(page.getByRole("button", { name: "Skip" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Play again" })).toHaveCount(0);
  await expect(page.getByText("Move the light across the print.")).toHaveCount(0);

  await card(page).scrollIntoViewIfNeeded();
  const lit = await drawn(page);
  const box = (await card(page).boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.3);
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5);
  expect(await page.locator(".yof-tilt").evaluate((el) => getComputedStyle(el).transform)).toBe("none");
  expect(await card(page).evaluate((el) => el.style.getPropertyValue("--yof-gx"))).toBe("");
  expect(await drawn(page)).toBe(lit);

  // A decade opens and closes at once.
  await strip(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".yof-line").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".yof-line")).toHaveCount(0);
});

test("the saved picture is printed without private logs, and says so", async ({ page }) => {
  await signIn(page, "quiet@example.com", "quiet", "Quiet");
  await giveLog("quiet", 80, { seed: 307, privateShare: 0.25 });
  await openCard(page);
  // The card on the page is theirs alone, so it counts every film.
  await expect(page.getByText("A print struck from 80 films.")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save as a picture" }).click();
  expect((await download).suggestedFilename()).toBe("halation-you-on-film.png");
  await expect(page.getByText("Saved as halation-you-on-film.png. Private logs are left out of it.")).toBeVisible();
});

// A card that cannot be drawn (#285). Whatever fails, the profile stays, and one line stands where the card would be.
test.describe("a card that cannot draw", () => {
  const LINE = "The card didn’t draw.";
  const pageDown = (page: Page) => page.getByText("This page didn’t load");
  const name = (page: Page) => page.locator(".profile-side").getByRole("heading", { level: 1 });
  const tryAgain = (page: Page) => page.getByRole("button", { name: "Try again" });

  /** With a folder in CARD_SHOTS, a picture of the page as it is at each width, for a person to look over. */
  async function pictures(page: Page, state: string) {
    const folder = process.env.CARD_SHOTS;
    if (!folder) return;
    mkdirSync(folder, { recursive: true });
    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }]) {
      await page.setViewportSize(size);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${folder}/${state}-${size.width}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  }

  test("when the drawing fails, the window says so in the card's place, and Try again draws it", async ({ page }) => {
    // The canvas refuses to draw for as long as the page says so.
    await page.addInitScript(() => {
      const fillRect = CanvasRenderingContext2D.prototype.fillRect;
      CanvasRenderingContext2D.prototype.fillRect = function (...box) {
        if ((window as unknown as { cannotDraw?: boolean }).cannotDraw) throw new Error("Made up: the canvas cannot draw.");
        return fillRect.apply(this, box);
      };
    });
    await signIn(page, "undrawn@example.com", "undrawn", "Una Drawn");
    await giveLog("undrawn", 24, { seed: 321 });
    await page.goto("/profile");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => void ((window as unknown as { cannotDraw?: boolean }).cannotDraw = true));
    await page.getByRole("button", { name: "Me on film" }).click();

    // Nothing plays over a card that is not there, so the line shows without waiting or pressing Skip.
    const window = page.getByRole("dialog", { name: "Me on film" });
    await expect(window.getByText(LINE)).toBeVisible();
    await expect(page.getByRole("button", { name: "Skip" })).toHaveCount(0);
    await expect(page.locator("canvas.yof-print")).toHaveCount(0);
    await expect(pageDown(page)).toHaveCount(0);
    await pictures(page, "window");

    await page.evaluate(() => void ((window as unknown as { cannotDraw?: boolean }).cannotDraw = false));
    await tryAgain(page).click();
    await expect(window.getByText(LINE)).toHaveCount(0);
    await expect(page.locator("canvas.yof-print")).toBeVisible();
    await window.getByRole("button", { name: "Close" }).click();
    await expect(name(page)).toHaveText("Una Drawn");
  });

  test("when the card's colours have not arrived, it waits a moment and then says so, and draws nothing with them", async ({ page }) => {
    await signIn(page, "uncoloured@example.com", "uncoloured", "Uma Coloured");
    await giveLog("uncoloured", 24, { seed: 322 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/profile");
    await page.waitForLoadState("networkidle");
    // As on a page whose styles are stale: the card's colour tokens give nothing.
    const stale = await page.addStyleTag({
      content: ".yof-stage { --print-field: initial; --print-black: initial; --print-light: initial; --print-burn: initial; --print-paper: initial; --print-paper-ink: initial; --print-paper-soft: initial; --print-room: initial; }",
    });
    await page.getByRole("button", { name: "Me on film" }).click();
    const window = page.getByRole("dialog", { name: "Me on film" });
    await expect(window.getByText(LINE)).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("canvas.yof-print")).toHaveCount(0);
    await expect(pageDown(page)).toHaveCount(0);

    // The styles arrive, and the card is drawn when asked again.
    await stale.evaluate((style) => (style as HTMLStyleElement).remove());
    await tryAgain(page).click();
    await expect(page.locator("canvas.yof-print")).toBeVisible();
    await expect(window.getByText(LINE)).toHaveCount(0);
  });

  test("when the window itself cannot open, the line is where the button was and the rest of the profile shows", async ({ page }) => {
    // A browser whose windows refuse to open, for as long as the page says so.
    await page.addInitScript(() => {
      const showModal = HTMLDialogElement.prototype.showModal;
      HTMLDialogElement.prototype.showModal = function () {
        if ((window as unknown as { cannotOpen?: boolean }).cannotOpen) throw new Error("Made up: the window cannot open.");
        return showModal.call(this);
      };
    });
    await signIn(page, "unopened@example.com", "unopened", "Ursula Opened");
    await giveLog("unopened", 24, { seed: 323 });
    await page.goto("/profile");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => void ((window as unknown as { cannotOpen?: boolean }).cannotOpen = true));
    await page.getByRole("button", { name: "Me on film" }).click();

    const side = page.locator(".profile-side");
    await expect(side.getByText(LINE)).toBeVisible();
    await expect(pageDown(page)).toHaveCount(0);
    await expect(name(page)).toHaveText("Ursula Opened");
    await expect(page.getByRole("heading", { name: "Favourites" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Account" })).toBeVisible();
    await pictures(page, "profile");

    await page.evaluate(() => void ((window as unknown as { cannotOpen?: boolean }).cannotOpen = false));
    await tryAgain(page).click();
    await expect(side.getByText(LINE)).toHaveCount(0);
    await page.getByRole("button", { name: "Me on film" }).click();
    await expect(page.getByRole("dialog", { name: "Me on film" })).toBeVisible();
  });
});

// Pictures of the card for a person to look over. Only made when asked for:
//   CARD_SHOTS=/some/folder npm run test:account
test("pictures of every state, for review", async ({ browser }) => {
  const folder = process.env.CARD_SHOTS;
  test.skip(!folder, "Set CARD_SHOTS to a folder to make them.");
  test.setTimeout(600_000);
  mkdirSync(folder!, { recursive: true });

  const people = [
    { name: "under-minimum", films: 6, taste: { seed: 311 } },
    { name: "small", films: 24, taste: { seed: 312, middleYear: 2010, yearSpread: 8 } },
    { name: "typical", films: 300, taste: { seed: 313, middleYear: 1985, yearSpread: 20 } },
    { name: "large", films: 3000, taste: { seed: 314, middleYear: 1968, yearSpread: 24, privateShare: 0.05 } },
  ];
  const sizes = [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
    { width: 2560, height: 1440 },
  ];

  for (const person of people) {
    const context = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "203.0.113.22" } });
    const page = await context.newPage();
    const username = `shots_${person.name.replace("-", "_")}`;
    await signIn(page, `${username}@example.com`, username, person.name === "small" ? "Dev Malhotra" : "Ines Carvalho");
    await giveLog(username, person.films, person.taste);

    for (const size of sizes) {
      await page.setViewportSize(size);
      const shot = async (state: string) => {
        await page.waitForTimeout(900);
        await page.screenshot({ path: `${folder}/${state}-${size.width}.png` });
      };
      const show = async () => {
        await page.goto("/profile");
        if (person.name === "under-minimum") await page.getByText("You on film is printed from").evaluate((el) => el.scrollIntoView({ block: "center" }));
        else {
          await page.getByRole("button", { name: "Me on film" }).click();
          await printed(page);
        }
        await page.waitForTimeout(1500);
        if (person.name !== "under-minimum") await card(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.mouse.move(size.width * 0.5, size.height * 0.35);
      };

      await show();
      await shot(person.name);
      if (person.name === "typical" || person.name === "large") {
        await strip(page).focus();
        await page.keyboard.press("End");
        await page.keyboard.press("Home");
        for (let n = 0; n < (person.name === "large" ? 1400 : 120); n += 40) await page.keyboard.press("ArrowRight");
        await page.keyboard.press("Enter");
        await shot(`${person.name}-decade-open`);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(800);
        await page.getByRole("button", { name: "Turn over" }).click();
        await shot(`${person.name}-back`);
      }
      if (person.name === "typical") {
        await page.emulateMedia({ reducedMotion: "reduce" });
        await show();
        await shot("reduced-motion");
        await page.emulateMedia({ reducedMotion: "no-preference" });
      }
    }
    await context.close();
  }
});
