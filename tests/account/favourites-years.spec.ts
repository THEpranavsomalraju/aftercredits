import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { CARD_MIN_FILMS, PROFILE_LOG_YEARS_SHOWN } from "../../lib/config";

// Arranging favourites by dragging, the years of "Your log" on the profile and the log's "Order by" (#296), with accounts and a
// database. See playwright.account.config.ts. Every test uses people and films of its own, because they share
// one database. Every person and film is made up.

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.23" } });

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

/** Signs a new person in and gives them a username, which is the first part of their email. */
async function join(page: Page, email: string) {
  await page.goto("/profile");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/profile");
}

/**
 * Gives the person one log of a film of its own for every entry of `watched`, a year and how many films were
 * watched in it. The films are put in the database as if somebody had opened each before, and the logs arrive
 * as a made-up download of ours (halation.json).
 */
async function importYears(page: Page, firstTmdbId: number, watched: [year: number, films: number][]) {
  const logs = watched.flatMap(([year, films]) => Array.from({ length: films }, (_, n) => ({ year, n })));
  const films = logs.map((log, at) => ({ tmdbId: firstTmdbId + at, title: `Watched in ${log.year}, ${log.n + 1}`, year: 1960 + (at % 60) }));
  const rows = films.map((film) => ({ tmdb_id: film.tmdbId, title: film.title, year: film.year, release_date: `${film.year}-05-25`, runtime: 95 }));
  await sql`insert into films ${sql(rows)} on conflict (tmdb_id) do nothing`;

  const lines = logs.map((log, at) => ({ ...films[at], watchedOn: `${log.year}-03-${String(log.n + 1).padStart(2, "0")}`, rating: 4, text: "", tags: [] }));
  const text = JSON.stringify({ formatVersion: 1, exportedAt: "2026-12-20T10:00:00.000Z", logs: lines });
  await page.goto("/import");
  await page.locator('input[type="file"]').setInputFiles({ name: "halation.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.getByRole("button", { name: "Keep these films" }).click();
  await expect(page.getByText(`${logs.length} films are in your log.`)).toBeVisible({ timeout: 60_000 });
  await page.goto("/profile");
}

const yourLog = (page: Page) => page.getByRole("region", { name: "Your log" });

/** Every year's cell as it is drawn: its words, where it is, and the rules around it. */
function yearCells(page: Page) {
  return yourLog(page)
    .locator(".log-years > li")
    .evaluateAll((cells) =>
      cells.map((cell) => {
        const box = cell.getBoundingClientRect();
        const style = getComputedStyle(cell);
        return {
          words: [...cell.querySelectorAll("span")].map((part) => (part.textContent ?? "").replace("\u00a0", " ")).join(", "),
          left: Math.round(box.left),
          top: Math.round(box.top),
          width: Math.round(box.width),
          height: Math.round(box.height),
          ruleUnder: `${style.borderBottomWidth} ${style.borderBottomStyle} ${style.borderBottomColor}`,
          ruleBefore: style.borderLeftWidth === "0px" ? "none" : `${style.borderLeftWidth} ${style.borderLeftStyle} ${style.borderLeftColor}`,
          boxed: style.borderTopWidth !== "0px" || style.borderRightWidth !== "0px",
        };
      }),
    );
}

for (const screen of [
  { name: "a phone", width: 390, height: 844, across: 3 },
  { name: "a laptop", width: 1440, height: 900, across: 4 },
  // Wide enough that the whole page is enlarged (app/globals.css, "Big screens").
  { name: "a wide screen", width: 2560, height: 1300, across: 4 },
]) {
  test(`six years of a log are one grid of equal cells with their counts, on ${screen.name}`, async ({ page }) => {
    await page.setViewportSize({ width: screen.width, height: screen.height });
    const email = `six_years_${screen.width}@example.com`;
    await join(page, email);
    await importYears(page, 977_000 + screen.width, [[2026, 3], [2025, 1], [2024, 2], [2020, 4], [2019, 2], [2018, 1]]);

    // The total stands beside the heading, and every year has its count under it.
    await expect(yourLog(page).getByText("13 films", { exact: true })).toBeVisible();
    const cells = await yearCells(page);
    expect(cells.map((cell) => cell.words)).toEqual(["2026, 3 films", "2025, 1 film", "2024, 2 films", "2020, 4 films", "2019, 2 films", "2018, 1 film"]);

    // Equal cells in rows, each row starting at the same left edge: the last row is not set in.
    expect(new Set(cells.map((cell) => cell.width)).size).toBe(1);
    expect(new Set(cells.map((cell) => cell.height)).size).toBe(1);
    const rows = new Map<number, typeof cells>();
    for (const cell of cells) rows.set(cell.top, [...(rows.get(cell.top) ?? []), cell]);
    expect([...rows.values()].map((row) => row.length)).toEqual(screen.across === 3 ? [3, 3] : [4, 2]);
    expect(new Set([...rows.values()].map((row) => row[0].left)).size).toBe(1);

    // The same rules on every row: one under every cell, one before every cell but the first of its row, and no box.
    expect(new Set(cells.map((cell) => cell.ruleUnder)).size).toBe(1);
    expect(cells.some((cell) => cell.boxed)).toBe(false);
    for (const row of rows.values()) {
      expect(row[0].ruleBefore).toBe("none");
      expect(new Set(row.slice(1).map((cell) => cell.ruleBefore))).toEqual(new Set([cells[1].ruleBefore]));
    }
    expect(cells[1].ruleBefore).not.toBe("none");

    // Nothing is cut off or pushed sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(yourLog(page).getByRole("button", { name: "Earlier years" })).toHaveCount(0);
  });
}

test("a long log shows its newest years, with the rest behind “Earlier years”, and the log says “Order by” before its orders", async ({ page }) => {
  await join(page, "many_years@example.com");
  const years = Array.from({ length: 12 }, (_, n): [number, number] => [2026 - n, 1]);
  await importYears(page, 977_500, years);

  const cells = yourLog(page).locator(".log-years > li");
  await expect(cells).toHaveCount(PROFILE_LOG_YEARS_SHOWN);
  await expect(cells.first()).toContainText("2026");
  await expect(cells.last()).toContainText(String(2026 - PROFILE_LOG_YEARS_SHOWN + 1));
  // The total counts every year, shown or not.
  await expect(yourLog(page).getByText("12 films", { exact: true })).toBeVisible();

  const earlier = yourLog(page).getByRole("button", { name: "Earlier years" });
  await expect(earlier).toHaveAttribute("aria-expanded", "false");
  await earlier.click();
  await expect(cells).toHaveCount(12);
  await expect(cells.last()).toContainText("2015");
  expect(new Set((await yearCells(page)).map((cell) => cell.width)).size).toBe(1);

  const fewer = yourLog(page).getByRole("button", { name: "Fewer years" });
  await expect(fewer).toHaveAttribute("aria-expanded", "true");
  await fewer.click();
  await expect(cells).toHaveCount(PROFILE_LOG_YEARS_SHOWN);

  // A year still opens the log for that year.
  await yourLog(page).getByRole("link", { name: /^2024/ }).click();
  await expect(page).toHaveURL("/profile/log?year=2024");

  // On the log, "Order by" names the orders and is not one of them.
  const orderBy = page.getByRole("group", { name: "Order by" });
  await expect(orderBy.getByRole("button")).toHaveText(["Watch date", "Rating"]);
  await expect(orderBy.getByRole("button", { name: "Watch date" })).toHaveAttribute("aria-pressed", "true");
  await orderBy.getByRole("button", { name: "Rating" }).click();
  await expect(orderBy.getByRole("button", { name: "Rating" })).toHaveAttribute("aria-pressed", "true");
  await expect(orderBy.getByRole("button", { name: "Watch date" })).toHaveAttribute("aria-pressed", "false");
});

// Favourites are kept in the browser (lib/favourites/store.ts), so five are put there before the page loads.
const FAVOURITES = ["Ash Wednesday", "Borrowed Light", "Cold Harbour", "Dry Season", "Early Train"].map((title, n) => ({
  tmdbId: 978_000 + n,
  title,
  year: 1970 + n,
  accent: ["#7a3b2e", "#2e5a7a", "#4f7a2e", "#7a2e6b", "#7a6b2e"][n],
}));

/**
 * Gives the person these favourites, in their account, the first time the page asks for them: who the person is
 * is not known until they have signed in. From then on it writes down every time the favourites are saved, and
 * every request that writes to the server: a drag saves once, when the poster is let go.
 */
async function withFavourites(page: Page) {
  const rows = FAVOURITES.map((film) => ({ tmdb_id: film.tmdbId, title: film.title, year: film.year, release_date: `${film.year}-05-25`, runtime: 95, accent_hex: film.accent }));
  await sql`insert into films ${sql(rows)} on conflict (tmdb_id) do nothing`;
  const titles = new Map(FAVOURITES.map((film) => [film.tmdbId, film.title]));

  let given = false;
  await page.route("**/api/v1/me/favourites", async (route) => {
    if (route.request().method() !== "GET" || given) return route.continue();
    const first = await route.fetch();
    const answer = (await first.json()) as { person?: string };
    // Not signed in yet: the answer names nobody, and it goes on as it is.
    if (!first.ok() || !answer.person) return route.fulfill({ response: first });
    given = true;
    for (const [position, film] of FAVOURITES.entries()) {
      await sql`insert into favourites (user_id, film_id, position) select ${answer.person}, id, ${position} from films where tmdb_id = ${film.tmdbId}`;
    }
    return route.fulfill({ response: await route.fetch() });
  });

  const saves: string[][] = [];
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET") return;
    const path = new URL(request.url()).pathname;
    writes.push(`${request.method()} ${path}`);
    if (path === "/api/v1/me/favourites") saves.push((request.postDataJSON() as { films: number[] }).films.map((tmdbId) => titles.get(tmdbId) ?? String(tmdbId)));
  });
  return {
    /** The titles in the order of each save since the page loaded. */
    saves: () => saves,
    writes,
  };
}

const posters = (page: Page) => page.locator("#favourites [data-favourite]");

/**
 * Presses "Arrange" once everything drawn above the favourites is there. The favourites are read from the browser,
 * so they and "Arrange" are drawn before the person's name, their counts, the "You on film" line and the invitation
 * to import, which are each asked for. As those arrive the favourites move down the page, by more than a poster's
 * handle is tall. A place measured before then is not where the handle is when the pointer is pressed, and the
 * press starts no drag. These four are all that a person who has just joined has above their favourites.
 */
async function arrange(page: Page) {
  const side = page.locator(".profile-side");
  await expect(side.getByRole("heading", { level: 1, name: "Someone" })).toBeVisible();
  await expect(side.getByText(/logged, .+following/)).toBeVisible();
  await expect(side.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Import your films" })).toBeVisible();
  await expect(posters(page)).toHaveCount(FAVOURITES.length);
  await page.getByRole("button", { name: "Arrange" }).click();
}

/** The poster at `position` is the one being carried: the press on its handle began a drag. */
const expectCarried = (page: Page, position: number) => expect(posters(page).nth(position)).toContainClass("z-10");

/** Resolves with the answer to the next write of a list. A list is drawn as changed before the account has answered. */
const nextListWrite = (page: Page, method: "POST" | "PUT") =>
  page.waitForResponse((response) => response.url().includes("/api/v1/me/lists") && response.request().method() === method);

/**
 * Call it once a poster is held. It starts writing down where every poster is headed, on each frame: the place
 * the page gave it, or for the one being carried, nothing. A new entry is made only when a poster is sent somewhere else, so the entries are
 * the times the posters changed places. A poster on its way between two places is not a change.
 */
async function watchPlaces(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { places: string[] }).places = seen;
    const look = () => {
      const items = [...document.querySelectorAll<HTMLElement>("#favourites [data-favourite]")];
      // The carried poster is the one above the others. It follows the pointer, so it is left out.
      const now = items.map((item) => (item.classList.contains("z-10") ? "carried" : item.style.transform || "home")).join(" | ");
      if (seen.at(-1) !== now) seen.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
  return () => page.evaluate(() => (window as unknown as { places: string[] }).places.length - 1);
}

for (const screen of [
  { name: "a laptop", width: 1440, height: 900 },
  { name: "a wide screen, where the page is enlarged", width: 2560, height: 1300 },
]) {
  test(`dragging a favourite across to the next place and back moves the others once each way, and saves once, on ${screen.name}`, async ({ page }) => {
    await page.setViewportSize({ width: screen.width, height: screen.height });
    const kept = await withFavourites(page);
    await join(page, `arranger_${screen.width}@example.com`);
    await arrange(page);

    const first = (await posters(page).nth(0).boundingBox())!;
    const second = (await posters(page).nth(1).boundingBox())!;
    const handle = (await posters(page).nth(0).locator('[title="Drag to reorder"]').boundingBox())!;
    const across = second.x - first.x;
    const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    // Where the pointer is when the carried poster is exactly halfway between the two places.
    const line = start.x + across / 2;
    const glide = async (from: number, to: number) => {
      const steps = Math.max(2, Math.round(Math.abs(to - from) / 4));
      for (let step = 1; step <= steps; step++) await page.mouse.move(from + ((to - from) * step) / steps, start.y);
    };

    // Joining wrote to the server. From here on nothing should.
    kept.writes.length = 0;
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await expectCarried(page, 0);
    const changes = await watchPlaces(page);
    // Up to the line between the two places, then back and forth across it, as a hand does.
    await glide(start.x, line - 3);
    for (let n = 0; n < 8; n++) {
      await glide(line - 3, line + 3);
      await glide(line + 3, line - 3);
    }
    expect(await changes()).toBe(0);

    // Clearly into the second place: the poster that was there moves over, once.
    await glide(line - 3, start.x + across);
    await expect.poll(changes).toBe(1);
    for (let n = 0; n < 8; n++) {
      await glide(line + 3, line - 3);
      await glide(line - 3, line + 3);
    }
    expect(await changes()).toBe(1);

    // The carried poster is under the pointer, however much the page is enlarged.
    await page.mouse.move(start.x + across, start.y);
    const carried = (await posters(page).nth(0).boundingBox())!;
    expect(Math.abs(carried.x - second.x)).toBeLessThan(2);
    expect(Math.abs(carried.y - first.y)).toBeLessThan(2);

    // And back to where it began: once more.
    await glide(start.x + across, start.x);
    await expect.poll(changes).toBe(2);
    await glide(start.x, start.x + across);
    await expect.poll(changes).toBe(3);

    // Nothing is saved while the poster is in the air.
    expect(kept.saves()).toEqual([]);
    expect(kept.writes).toEqual([]);
    await page.mouse.up();
    await expect(page.locator("#favourites").getByText("Ash Wednesday moved to position 2 of 5.")).toBeAttached();
    // Favourites are kept in the account: the whole row is sent once, in its new order.
    await expect.poll(kept.saves).toEqual([["Borrowed Light", "Ash Wednesday", "Cold Harbour", "Dry Season", "Early Train"]]);
    expect(kept.writes).toEqual(["PUT /api/v1/me/favourites"]);

    // Every poster is back where the page draws it, in the new order.
    await expect(async () => {
      const boxes = await posters(page).evaluateAll((items) => items.map((item) => ({ id: item.dataset.favourite, moved: item.style.transform, left: Math.round(item.getBoundingClientRect().left) })));
      expect(boxes.map((box) => box.id)).toEqual(["tmdb-978001", "tmdb-978000", "tmdb-978002", "tmdb-978003", "tmdb-978004"]);
      expect(boxes.every((box) => box.moved === "")).toBe(true);
      expect(boxes[1].left).toBe(Math.round(second.x));
    }).toPass();
  });
}

/**
 * Holds the person's name back, as a slow connection does, and writes down on every frame where `selector` is
 * while it can be seen: its top edge, and its height when `height` is asked for. A new entry is made only when
 * the number changes, so one entry means it was drawn once and never moved.
 */
async function watchWhileTheNameLoads(page: Page, selector: string, measure: "top" | "height") {
  await page.route("**/api/v1/me/profile", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 900));
    await route.fallback();
  });
  await page.addInitScript(
    ({ selector, measure }) => {
      const seen: number[] = [];
      (window as unknown as { seenWhileLoading: number[] }).seenWhileLoading = seen;
      const look = () => {
        const element = document.querySelector<HTMLElement>(selector);
        if (element && element.checkVisibility({ visibilityProperty: true })) {
          const box = element.getBoundingClientRect();
          const now = Math.round((measure === "top" ? box.top : box.height) * 10) / 10;
          if (seen.at(-1) !== now) seen.push(now);
        }
        requestAnimationFrame(look);
      };
      look();
    },
    { selector, measure },
  );
  return () => page.evaluate(() => (window as unknown as { seenWhileLoading: number[] }).seenWhileLoading);
}

// The favourites are read from the browser, so they are ready before the name, the counts and the "You on film"
// line above them, which are each asked for. They used to be drawn at once and then drop when those arrived (#304).
for (const screen of [
  { name: "a laptop", width: 1440, height: 900 },
  { name: "a wide screen, where the page is enlarged", width: 2560, height: 1300 },
]) {
  test(`the favourites are drawn once, where they stay, while the name, counts and “You on film” line arrive, on ${screen.name}`, async ({ page }) => {
    await page.setViewportSize({ width: screen.width, height: screen.height });
    await withFavourites(page);
    const username = `steady_${screen.width}`;
    await join(page, `${username}@example.com`);
    // An about line and a link, which nothing can leave room for before the profile is read.
    await sql`update profiles set about = 'Mostly late shows, mostly alone.', link = 'https://example.com/steady' where username = ${username}`;

    const places = await watchWhileTheNameLoads(page, "#favourites [data-favourite]", "top");
    await page.goto("/profile");
    const side = page.locator(".profile-side");
    // While the name is on its way, the gray lines stand in for it.
    await expect(side.getByLabel("Loading your name")).toBeVisible();
    await expect(side.getByRole("heading", { level: 1, name: "Someone" })).toBeVisible();
    await expect(side.getByText("Mostly late shows, mostly alone.")).toBeVisible();
    await expect(side.getByText(/logged, .+following/)).toBeVisible();
    await expect(side.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toBeVisible();
    await expect(posters(page)).toHaveCount(FAVOURITES.length);
    await expect(posters(page).first()).toBeVisible();
    // A few frames more, for anything that would still move them.
    await page.waitForTimeout(300);
    expect(await places()).toHaveLength(1);
  });
}

test("on a phone the header is as tall while the name loads as it is once it has, with the card’s button or without a card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await join(page, "steady_phone@example.com");
  const header = page.locator(".profile-side");

  // A new person, who has the line about their first films in place of the button.
  const heights = await watchWhileTheNameLoads(page, ".profile-side", "height");
  await page.goto("/profile");
  await expect(header.getByLabel("Loading your name")).toBeVisible();
  await expect(header.getByRole("heading", { level: 1, name: "Someone" })).toBeVisible();
  await expect(header.getByText(/logged, .+following/)).toBeVisible();
  await expect(header.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await heights()).toHaveLength(1);

  // The same person with enough films for a card, and so the button.
  await importYears(page, 979_500, [[2024, CARD_MIN_FILMS]]);
  await page.goto("/profile");
  await expect(header.getByLabel("Loading your name")).toBeVisible();
  await expect(header.getByRole("heading", { level: 1, name: "Someone" })).toBeVisible();
  await expect(header.getByText(/logged, .+following/)).toBeVisible();
  await expect(header.getByRole("button", { name: "Me on film" })).toBeVisible();
  await page.waitForTimeout(300);
  expect(await heights()).toHaveLength(1);
});

test("a favourite held at the bottom of the window stays under the pointer while its column scrolls", async ({ page }) => {
  // A window too short for five favourites and their buttons: the side column scrolls by itself.
  await page.setViewportSize({ width: 1440, height: 700 });
  await withFavourites(page);
  await join(page, "arranger_short@example.com");
  await arrange(page);

  const handle = (await posters(page).nth(0).locator('[title="Drag to reorder"]').boundingBox())!;
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const held = { x: start.x, y: 680 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expectCarried(page, 0);
  await page.mouse.move(held.x, held.y, { steps: 20 });

  // The column scrolls to its end and stops there. The poster's handle never leaves the pointer.
  const column = page.locator(".profile-side");
  await expect.poll(() => column.evaluate((side) => side.scrollTop)).toBeGreaterThan(0);
  // While there is further to go it scrolls on every frame, so two frames with nothing scrolled are the end. A
  // length of time would not say so: a busy machine can go that long between two frames.
  await expect
    .poll(() =>
      column.evaluate((side) => {
        const scrolled = () => side.scrollTop + window.scrollY;
        const before = scrolled();
        return new Promise<boolean>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(scrolled() === before))));
      }),
    )
    .toBe(true);
  const under = (await posters(page).nth(0).locator('[title="Drag to reorder"]').boundingBox())!;
  expect(Math.abs(under.x + under.width / 2 - held.x)).toBeLessThan(2);
  expect(Math.abs(under.y + under.height / 2 - held.y)).toBeLessThan(2);

  await page.mouse.up();
  await expect(page.locator("#favourites").getByText("Ash Wednesday moved to position 5 of 5.")).toBeAttached();
});

test("with less motion asked for, the others take their new places at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await withFavourites(page);
  await join(page, "arranger_still@example.com");
  await arrange(page);

  const second = (await posters(page).nth(1).boundingBox())!;
  const first = (await posters(page).nth(0).boundingBox())!;
  const handle = (await posters(page).nth(0).locator('[title="Drag to reorder"]').boundingBox())!;
  await page.mouse.move(handle.x + 10, handle.y + 10);
  await page.mouse.down();
  await expectCarried(page, 0);
  await page.mouse.move(handle.x + 10 + (second.x - first.x), handle.y + 10, { steps: 10 });
  // No movement to wait for: the second poster is already in the first place.
  expect(await posters(page).evaluateAll((items) => items.map((item) => item.style.transition))).toEqual(["", "", "", "", ""]);
  expect(Math.round((await posters(page).nth(1).boundingBox())!.x)).toBe(Math.round(first.x));
  await page.mouse.up();
});

test("a finger drags a favourite on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { "x-real-ip": "203.0.113.23" } });
  const page = await context.newPage();
  const kept = await withFavourites(page);
  await join(page, "arranger_phone@example.com");
  await arrange(page);
  await posters(page).nth(0).scrollIntoViewIfNeeded();

  const first = (await posters(page).nth(0).boundingBox())!;
  const second = (await posters(page).nth(1).boundingBox())!;
  const handle = (await posters(page).nth(0).locator('[title="Drag to reorder"]').boundingBox())!;
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const across = second.x - first.x;
  // Real touches, as the browser gets them from a screen.
  const touches = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0) =>
    touches.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: start.y }] });
  await touch("touchStart", start.x);
  await expectCarried(page, 0);
  const changes = await watchPlaces(page);
  for (let step = 1; step <= 20; step++) await touch("touchMove", start.x + (across * step) / 20);
  for (let n = 0; n < 6; n++) {
    await touch("touchMove", start.x + across - 4);
    await touch("touchMove", start.x + across + 4);
  }
  await expect.poll(changes).toBe(1);
  // The page did not scroll under the finger.
  const carried = (await posters(page).nth(0).boundingBox())!;
  expect(Math.abs(carried.y - first.y)).toBeLessThan(2);
  await touch("touchEnd");

  await expect.poll(kept.saves).toEqual([["Borrowed Light", "Ash Wednesday", "Cold Harbour", "Dry Season", "Early Train"]]);
  await context.close();
});

// The films of a list use the same dragging (lib/use-drag-order.ts), as rows in one column, and a list is kept in the account.
test("a film of a list held on the middle of the next row stays put, and dragged clearly past it moves one place and sends one save", async ({ page }) => {
  const titles = ["Paper Lanterns", "Quarry Road", "Rain Check"];
  const films = titles.map((title, n) => ({ tmdb_id: 979_900 + n, title, year: 2019, release_date: "2019-05-25" }));
  await sql`insert into films ${sql(films)} on conflict (tmdb_id) do nothing`;
  await join(page, "arranger_lists@example.com");

  await page.getByRole("region", { name: "Lists" }).getByRole("button", { name: "New list" }).click();
  await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill("Rows to drag");
  // Each change is waited for until the account has answered. The page shows it at once, and opening another
  // page before the answer would stop the request on its way: the list would be saved without that film.
  let saved = nextListWrite(page, "POST");
  await page.getByRole("button", { name: "Create list" }).click();
  expect((await saved).status()).toBe(201);
  await expect(page.getByRole("region", { name: "Lists" }).getByRole("link", { name: /Rows to drag/ })).toBeVisible();
  for (const film of films) {
    await page.goto(`/films/tmdb-${film.tmdb_id}`);
    await page.getByRole("button", { name: "Add to a list" }).click();
    saved = nextListWrite(page, "PUT");
    await page.getByRole("checkbox", { name: "Rows to drag" }).check();
    expect((await saved).status()).toBe(200);
    await expect(page.getByRole("button", { name: "In 1 list" })).toBeVisible();
  }
  await page.goto("/profile");
  await page.getByRole("region", { name: "Lists" }).getByRole("link", { name: /Rows to drag/ }).click();
  const rows = page.locator("[data-film]");
  await expect(rows.getByRole("heading")).toHaveText(titles);

  // Every place the page says the carried row would take, written down as it changes.
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") writes.push(`${request.method()} ${new URL(request.url()).pathname.replace(/[0-9a-f-]{36}/, "<id>")}`);
  });
  const first = (await rows.nth(0).boundingBox())!;
  const second = (await rows.nth(1).boundingBox())!;
  const handle = (await rows.nth(0).locator('[title="Drag to reorder"]').boundingBox())!;
  const start = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  // Where the pointer is when the middle of the carried row is on the middle of the second row.
  const line = start.y + (second.y - first.y) + (second.height - first.height) / 2;
  const top = () => rows.nth(0).evaluate((row) => Math.round(row.getBoundingClientRect().top));
  const glide = async (from: number, to: number) => {
    const steps = Math.max(2, Math.round(Math.abs(to - from) / 3));
    for (let step = 1; step <= steps; step++) await page.mouse.move(start.x, from + ((to - from) * step) / steps);
  };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // The row follows the pointer down.
  await glide(start.y, line - 2);
  expect(Math.abs((await top()) - (first.y + line - 2 - start.y))).toBeLessThan(2);
  // Back and forth over the middle of the second row: the row is let go there, and nothing has moved.
  for (let n = 0; n < 8; n++) {
    await glide(line - 2, line + 2);
    await glide(line + 2, line - 2);
  }
  await page.mouse.up();
  await expect(rows.getByRole("heading")).toHaveText(titles);
  expect(writes).toEqual([]);
  // It glides back to where it was.
  await expect.poll(top).toBe(Math.round(first.y));

  // Clearly past it, with the same wavering on the far side, then let go: one place down, and one save.
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await glide(start.y, line + 2);
  for (let n = 0; n < 8; n++) {
    await glide(line + 2, line - 2);
    await glide(line - 2, line + 2);
  }
  expect(writes).toEqual([]);
  await glide(line + 2, line + 30);
  await glide(line + 30, line + 2);
  expect(writes).toEqual([]);
  saved = nextListWrite(page, "PUT");
  await page.mouse.up();
  await expect(rows.getByRole("heading")).toHaveText(["Quarry Road", "Paper Lanterns", "Rain Check"]);
  // The account has answered before the page is loaded again, so what comes back is what it kept.
  expect((await saved).status()).toBe(200);
  expect(writes).toEqual(["PUT /api/v1/me/lists/<id>/films"]);
  await page.reload();
  await expect(rows.getByRole("heading")).toHaveText(["Quarry Road", "Paper Lanterns", "Rain Check"]);
});
