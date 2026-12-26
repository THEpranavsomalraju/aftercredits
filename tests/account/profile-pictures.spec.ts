import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import sharp from "sharp";
import { PROFILE_PICTURE_FRAME_PX, PROFILE_PICTURE_PX, PROFILE_PICTURE_SHOWN_PX } from "../../lib/config";

// Profile pictures (#371): a new person adds one on the welcome step, changes it on Account after framing it,
// is refused a file that is not a picture, and removes it. Another person sees it on the profile, in the lists
// that name people and beside a review, and a person who may not be shown the profile is not sent it.
// See playwright.account.config.ts.
//
// EVERY PICTURE IS MADE HERE, from plain colours and shapes. None is of anybody.
//
// EVERY RUN IS ITS OWN PEOPLE AND ITS OWN FILM, so this file can run many times on one database (REPEAT=8). A
// username holds six letters drawn for the run, the film has a TMDB id of eight digits drawn for the run, which no
// other file of tests uses, and a run signs in from a network address of its own in 100.64.0.0/16, which no other
// file uses either (sign-ins are limited by address). Its people and its film are deleted when it ends.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const drawTag = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
const drawAddress = () => `100.64.${randomInt(256)}.${randomInt(1, 255)}`;

type Colour = { r: number; g: number; b: number };
const BLUE = { r: 30, g: 60, b: 200 };
const YELLOW = { r: 230, g: 200, b: 30 };
const TEAL = { r: 20, g: 150, b: 140 };

/** A file as a person would choose it. */
type Chosen = { name: string; mimeType: string; buffer: Buffer };

/** A square picture of one colour, as a JPEG. */
async function plain(colour: Colour, name = "plain.jpg"): Promise<Chosen> {
  return { name, mimeType: "image/jpeg", buffer: await sharp({ create: { width: 640, height: 640, channels: 3, background: colour } }).jpeg().toBuffer() };
}

/** A picture twice as wide as tall, as a PNG: blue over its left half and yellow over its right. */
async function blueThenYellow(): Promise<Chosen> {
  const yellow = await sharp({ create: { width: 400, height: 400, channels: 3, background: YELLOW } }).png().toBuffer();
  const buffer = await sharp({ create: { width: 800, height: 400, channels: 3, background: BLUE } }).composite([{ input: yellow, left: 400, top: 0 }]).png().toBuffer();
  return { name: "wide.png", mimeType: "image/png", buffer };
}

/** A made-up picture for the pictures a person looks over: a plain ground with two plain shapes on it. */
async function shapes(ground: string, shape: string, other: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="${ground}"/><circle cx="96" cy="150" r="74" fill="${shape}"/><rect x="138" y="44" width="78" height="150" fill="${other}"/></svg>`;
  return sharp(Buffer.from(svg)).webp({ quality: 82 }).toBuffer();
}

const near = (a: Colour, b: Colour) => Math.abs(a.r - b.r) < 40 && Math.abs(a.g - b.g) < 40 && Math.abs(a.b - b.b) < 40;

/** The colours of a kept picture near its left edge, its middle and its right edge. */
async function coloursOf(image: Buffer): Promise<Colour[]> {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([PROFILE_PICTURE_PX, PROFILE_PICTURE_PX]);
  return [8, info.width / 2, info.width - 8].map((x) => {
    const at = ((info.height / 2) * info.width + x) * info.channels;
    return { r: data[at], g: data[at + 1], b: data[at + 2] };
  });
}

/** The picture the database keeps for a person, or undefined when it keeps none. */
async function keptFor(username: string): Promise<{ version: string; image: Buffer } | undefined> {
  const [row] = await sql`select pp.version, pp.image from profile_pictures pp join profiles p on p.id = pp.person_id where p.username = ${username}`;
  return row as { version: string; image: Buffer } | undefined;
}

/** A page in a browser of its own, asking from the run's address. */
async function device(browser: Browser, address: string, size: { width: number; height: number }): Promise<Page> {
  const context = await browser.newContext({ viewport: size, extraHTTPHeaders: { "x-real-ip": address } });
  return context.newPage();
}

/** Signs a new person in on the way to `next`, as far as the welcome step. */
async function signIn(page: Page, username: string, next: string) {
  await page.goto(next);
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Choose your name" })).toBeVisible();
}

/** Finishes the welcome step with a username and a name. */
async function nameThem(page: Page, username: string, name: string, next: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(next);
}

// The page a person came from can still be in the document, hidden, so each of these is the one in the page that is showing.
const showing = (page: Page) => page.locator("main").filter({ visible: true });
const fileInput = (page: Page) => showing(page).locator("input[data-picture-file]");
const frame = (page: Page) => showing(page).locator("[data-picture-frame]");
const said = (page: Page) => showing(page).getByRole("status").filter({ hasText: /^Picture / });
const mine = (page: Page) => showing(page).getByRole("img", { name: "Your picture" });
const pictureSaved = (page: Page, method: "PUT" | "DELETE") =>
  page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/me/profile/picture" && response.request().method() === method);

/** The picture drawn in a person's mark is there and has arrived: a picture that did not come takes itself away. */
async function expectPicture(mark: Locator, username: string, version: string) {
  const image = mark.locator("img");
  await expect(image).toHaveAttribute("src", `/api/v1/people/${username}/picture?v=${version}`);
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(PROFILE_PICTURE_PX);
}

/** The circle a person's mark is drawn in, beside their name in a row. */
const markIn = (row: Locator) => row.locator('span[aria-hidden="true"].rounded-full').first();

/** The page is no wider than the screen. */
async function expectFits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

/** Deletes a run's people, with everything they own, and its film. */
async function tidy(tag: string, tmdbId?: number) {
  await sql`delete from auth.users where id in (select id from profiles where username like ${`pp_${tag}_%`})`;
  if (tmdbId !== undefined) await sql`delete from films where tmdb_id = ${tmdbId}`;
}

/** Adds a picture on the welcome step, as a new person does, and finishes the step. Gives the picture the database keeps. */
async function joinWithPicture(page: Page, username: string, name: string, file: Chosen) {
  await signIn(page, username, "/profile/account");
  await expect(showing(page).getByRole("button", { name: "Add picture" })).toBeVisible();
  await fileInput(page).setInputFiles(file);
  await expect(frame(page)).toBeFocused();
  const saved = pictureSaved(page, "PUT");
  await showing(page).getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).status()).toBe(200);
  await expect(said(page)).toHaveText("Picture saved");
  await nameThem(page, username, name, "/profile/account");
  return (await keptFor(username))!;
}

const header = (page: Page) => showing(page).locator(".profile-side header");

for (const width of [390, 1440, 2560]) {
  const size = { width, height: width === 390 ? 844 : 1000 };

  test(`a person adds a picture on the welcome step, is refused a file that is not one, frames and changes it, and removes it, at ${width} pixels`, async ({ browser }) => {
    const tag = drawTag();
    const owner = `pp_${tag}_own`;
    const page = await device(browser, drawAddress(), size);

    try {
      // THE WELCOME STEP. A new person adds a picture before they have a username.
      await signIn(page, owner, "/profile/account");
      await expect(showing(page).getByRole("button", { name: "Add picture" })).toBeVisible();
      await expect(mine(page)).toHaveCount(0);
      await fileInput(page).setInputFiles(await plain(TEAL));
      await expect(frame(page)).toBeFocused();
      const box = (await frame(page).boundingBox())!;
      expect(Math.round(box.width)).toBe(Math.round(box.height));
      await expectFits(page);
      // Nothing is sent until "Save".
      expect(await keptFor(owner)).toBeUndefined();
      const first = pictureSaved(page, "PUT");
      await showing(page).getByRole("button", { name: "Save", exact: true }).click();
      expect((await first).status()).toBe(200);
      await expect(said(page)).toHaveText("Picture saved");
      await expect(mine(page)).toBeVisible();
      await expect(showing(page).getByRole("button", { name: "Change picture" })).toBeFocused();
      await nameThem(page, owner, `Owner ${tag}`, "/profile/account");

      // ACCOUNT. The picture she added is there, and is the one the server made.
      const added = (await keptFor(owner))!;
      for (const colour of await coloursOf(added.image)) expect(near(colour, TEAL)).toBe(true);
      await expect(mine(page)).toHaveAttribute("src", `/api/v1/me/profile/picture?v=${added.version}`);
      await expect.poll(() => mine(page).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(PROFILE_PICTURE_PX);
      const shown = (await mine(page).boundingBox())!;
      expect(Math.round(shown.width)).toBe(Math.round(shown.height));
      // Her mark at the top of her profile has it too.
      await expectPicture(markIn(header(page)), owner, added.version);
      await expectFits(page);

      // A FILE THAT IS NOT A PICTURE is refused in words, and the picture she has stays.
      const notAPicture = showing(page).getByRole("alert").filter({ hasText: "That file isn’t a JPEG, PNG or WebP picture. Choose another." });
      await fileInput(page).setInputFiles({ name: "holiday.png", mimeType: "image/png", buffer: Buffer.from("This is text, whatever it is called.") });
      await expect(notAPicture).toBeVisible();
      await expect(frame(page)).toHaveCount(0);
      await expectFits(page);
      await fileInput(page).setInputFiles({ name: "moving.gif", mimeType: "image/gif", buffer: await sharp({ create: { width: 8, height: 8, channels: 3, background: BLUE } }).gif().toBuffer() });
      await expect(notAPicture).toBeVisible();
      expect((await keptFor(owner))!.version).toBe(added.version);
      await expect(mine(page)).toBeVisible();

      // CHANGE IT, framing a wide picture. "Cancel" first: nothing is sent and the picture stays.
      await fileInput(page).setInputFiles(await blueThenYellow());
      await expect(frame(page)).toBeFocused();
      // The line about the refused file is gone once a picture is chosen.
      await expect(notAPicture).toHaveCount(0);
      await showing(page).getByRole("button", { name: "Cancel" }).click();
      await expect(frame(page)).toHaveCount(0);
      expect((await keptFor(owner))!.version).toBe(added.version);

      // With the arrow keys, to the right-hand end of it: all yellow.
      await fileInput(page).setInputFiles(await blueThenYellow());
      await expect(frame(page)).toBeFocused();
      for (let pressed = 0; pressed < 30; pressed++) await page.keyboard.press("ArrowRight");
      const changed = pictureSaved(page, "PUT");
      await showing(page).getByRole("button", { name: "Save", exact: true }).click();
      expect((await changed).status()).toBe(200);
      await expect(said(page)).toHaveText("Picture saved");
      const yellow = (await keptFor(owner))!;
      expect(yellow.version).not.toBe(added.version);
      for (const colour of await coloursOf(yellow.image)) expect(near(colour, YELLOW)).toBe(true);
      await expect(mine(page)).toHaveAttribute("src", `/api/v1/me/profile/picture?v=${yellow.version}`);

      // By dragging, to the left-hand end of it, and zoomed in: all blue.
      await fileInput(page).setInputFiles(await blueThenYellow());
      await expect(frame(page)).toBeFocused();
      await showing(page).getByLabel("Zoom").fill("2");
      const held = (await frame(page).boundingBox())!;
      await page.mouse.move(held.x + 40, held.y + held.height / 2);
      await page.mouse.down();
      await page.mouse.move(held.x + 40 + PROFILE_PICTURE_FRAME_PX * 3, held.y + held.height / 2, { steps: 6 });
      await page.mouse.up();
      const dragged = pictureSaved(page, "PUT");
      await showing(page).getByRole("button", { name: "Save", exact: true }).click();
      expect((await dragged).status()).toBe(200);
      const blue = (await keptFor(owner))!;
      for (const colour of await coloursOf(blue.image)) expect(near(colour, BLUE)).toBe(true);
      await expectPicture(markIn(header(page)), owner, blue.version);
      const withPicture = (await markIn(header(page)).boundingBox())!;

      // REMOVE IT. Her initial is back, in a circle of the same size in the same place.
      const removed = pictureSaved(page, "DELETE");
      await showing(page).getByRole("button", { name: "Remove picture" }).click();
      expect((await removed).status()).toBe(200);
      await expect(said(page)).toHaveText("Picture removed");
      await expect(mine(page)).toHaveCount(0);
      await expect(showing(page).getByRole("button", { name: "Add picture" })).toBeFocused();
      await expect(showing(page).getByRole("button", { name: "Remove picture" })).toHaveCount(0);
      expect(await keptFor(owner)).toBeUndefined();
      await expect(markIn(header(page)).locator("img")).toHaveCount(0);
      await expect(markIn(header(page))).toHaveText("O");
      expect(await markIn(header(page)).boundingBox()).toEqual(withPicture);
      // It stays gone.
      await page.reload();
      await expect(showing(page).getByRole("button", { name: "Add picture" })).toBeEnabled();
      await expect(mine(page)).toHaveCount(0);
      await expectFits(page);
    } finally {
      await tidy(tag);
      await page.context().close();
    }
  });

  test(`another person sees a profile picture on the profile, in lists and beside a review, and a person who may not be shown the profile is not sent it, at ${width} pixels`, async ({ browser }) => {
    const tag = drawTag();
    const address = drawAddress();
    const tmdbId = 80_000_000 + randomInt(10_000_000);
    const [owner, reader, plainOne] = [`pp_${tag}_own`, `pp_${tag}_read`, `pp_${tag}_none`];
    const page = await device(browser, address, size);
    const other = await device(browser, address, size);
    const visitor = await device(browser, address, size);

    try {
      // She adds a picture and reviews a film. Someone else has no picture.
      const { version, image } = await joinWithPicture(page, owner, `Owner ${tag}`, await plain(TEAL));
      const [film] = await sql`insert into films (tmdb_id, title, year, release_date, runtime) values (${tmdbId}, ${`The Lamp Room ${tag}`}, 1968, '1968-05-25', 95) returning id`;
      const [{ id: ownerId }] = await sql`select id from profiles where username = ${owner}`;
      const [log] = await sql`insert into logs (user_id, film_id, watched_on, rating, review)
        values (${ownerId}, ${film.id}, current_date - 1, 4, 'The keeper counts the ships and the film counts the keeper. It never hurries either of them.') returning id`;
      const [{ id: plainId }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
      await sql`insert into profiles (id, username, display_name) values (${plainId}, ${plainOne}, ${`Plain ${tag}`})`;

      // ANOTHER PERSON sees it on her profile.
      // Signed in from People: a person's page opens for a visitor, so it does not ask anyone to sign in.
      await signIn(other, reader, "/people");
      await nameThem(other, reader, `Reader ${tag}`, "/people");
      await other.goto(`/@${owner}`);
      await expect(other.getByRole("heading", { level: 1, name: `Owner ${tag}` })).toBeVisible();
      await expectPicture(markIn(header(other)), owner, version);
      const markBox = (await markIn(header(other)).boundingBox())!;
      await expectFits(other);

      // In the search, beside a person with no picture, who keeps their initial in a circle of the same size.
      await other.goto("/people");
      await other.getByLabel("Search people").fill(`pp_${tag}_`);
      const found = other.getByRole("list", { name: "People found" });
      const ownerRow = markIn(found.getByRole("listitem").filter({ hasText: `@${owner}` }));
      await expectPicture(ownerRow, owner, version);
      const noPicture = markIn(found.getByRole("listitem").filter({ hasText: `@${plainOne}` }));
      await expect(noPicture).toHaveText("P");
      await expect(noPicture.locator("img")).toHaveCount(0);
      const [withBox, withoutBox] = [(await ownerRow.boundingBox())!, (await noPicture.boundingBox())!];
      expect([withBox.width, withBox.height]).toEqual([withoutBox.width, withoutBox.height]);
      await expectFits(other);

      // Among the people they follow, on the page and on the screen that lists them.
      const followed = other.waitForResponse((response) => response.url().endsWith(`/api/v1/people/${owner}/follow`) && response.request().method() === "PUT");
      await found.locator(`[data-follow="${owner}"]`).click();
      expect((await followed).status()).toBe(201);
      await other.goto("/people");
      await expectPicture(markIn(other.getByRole("navigation", { name: "Following" }).getByRole("link", { name: `Owner ${tag}` })), owner, version);
      await other.goto("/profile/following");
      await expectPicture(markIn(showing(other).getByRole("listitem").filter({ hasText: `@${owner}` })), owner, version);

      // Beside her review, on the film's page and on the review's own.
      await other.goto(`/films/tmdb-${tmdbId}`);
      await expectPicture(markIn(showing(other).getByRole("article").filter({ hasText: "The keeper counts the ships" })), owner, version);
      await expectFits(other);
      await other.goto(`/reviews/${log.id}`);
      await expect(showing(other).getByRole("heading", { level: 1 })).toContainText(owner);
      await expectPicture(markIn(showing(other).locator("div").filter({ has: other.getByRole("heading", { level: 1 }) }).last()), owner, version);

      // WHO IS NOT SENT IT. A person she blocked gets what a person with no picture gets.
      const picture = `/api/v1/people/${owner}/picture?v=${version}`;
      expect((await other.request.get(picture)).status()).toBe(200);
      const [{ id: readerId }] = await sql`select id from profiles where username = ${reader}`;
      await sql`insert into blocks (blocker_id, blocked_id) values (${ownerId}, ${readerId})`;
      const refused = await other.request.get(picture);
      expect(refused.status()).toBe(404);
      expect(await refused.json()).toEqual({ error: "That picture wasn’t found." });
      const none = await other.request.get(`/api/v1/people/${plainOne}/picture`);
      expect([none.status(), await none.json()]).toEqual([404, { error: "That picture wasn’t found." }]);
      await sql`delete from blocks where blocker_id = ${ownerId}`;

      // A visitor who is not signed in sees it on her public page, until she hides her page from visitors.
      await visitor.goto(`/@${owner}`);
      await expect(visitor.getByRole("heading", { level: 1, name: `Owner ${tag}` })).toBeVisible();
      await expectPicture(markIn(header(visitor)), owner, version);
      await sql`update profiles set hidden_from_visitors = true where id = ${ownerId}`;
      expect((await visitor.request.get(picture)).status()).toBe(404);
      expect((await other.request.get(picture)).status()).toBe(200);
      // Nobody who is not signed in sets or removes a picture, and no address names whose picture to write.
      expect((await visitor.request.delete("/api/v1/me/profile/picture")).status()).toBe(401);
      // The other person removing "their" picture takes nothing of hers.
      expect((await other.request.delete("/api/v1/me/profile/picture")).status()).toBe(200);
      expect((await keptFor(owner))?.version).toBe(version);

      // Once she removes it the other person is shown her initial, in a circle of the same size in the same place.
      const removed = pictureSaved(page, "DELETE");
      await showing(page).getByRole("button", { name: "Remove picture" }).click();
      expect((await removed).status()).toBe(200);
      await other.goto(`/@${owner}`);
      await expect(other.getByRole("heading", { level: 1, name: `Owner ${tag}` })).toBeVisible();
      await expect(markIn(header(other))).toHaveText("O");
      await expect(markIn(header(other)).locator("img")).toHaveCount(0);
      expect(await markIn(header(other)).boundingBox()).toEqual(markBox);
      expect((await other.request.get(picture)).status()).toBe(404);

      // Deleting an account takes its picture with it.
      await sql`insert into profile_pictures (person_id, image, version) values (${ownerId}, ${image}, ${version})`;
      await sql`delete from auth.users where id = ${ownerId}`;
      expect((await sql`select 1 from profile_pictures where person_id = ${ownerId}`).length).toBe(0);
    } finally {
      await tidy(tag, tmdbId);
      for (const one of [page, other, visitor]) await one.context().close();
    }
  });
}

// Pictures of every state at three widths, for a person to look over. Only made when asked for:
//   PICTURE_SHOTS=/some/folder ONLY=profile-pictures npm run test:account
// Never with REPEAT: the list of everyone is of this run's people as the first listed, which two runs at once cannot both be.
test("pictures of every state, for review", async ({ browser }) => {
  const folder = process.env.PICTURE_SHOTS;
  test.skip(!folder, "Set PICTURE_SHOTS to a folder to make them.");
  test.setTimeout(600_000);
  mkdirSync(folder!, { recursive: true });

  const tag = drawTag();
  const address = drawAddress();
  const tmdbId = 80_000_000 + randomInt(10_000_000);
  const owner = `pp_${tag}_wren`;
  const NAMES = ["Inès Varga", "Otto Brandt", "Calla Okonkwo", "Joaquim Lindahl", "Sunniva Ferreira", "Emeka Aziz", "Liesel Morrow", "Tavish Takeda", "Noor Halloran", "Anselm Petrakis"];
  const GROUNDS = [["#2f4858", "#f6ae2d", "#f26419"], ["#5b3758", "#e6c229", "#d1495b"], ["#1b4332", "#95d5b2", "#ffb703"], ["#3d405b", "#e07a5f", "#f2cc8f"], ["#283618", "#dda15e", "#fefae0"], ["#22223b", "#c9ada7", "#9a8c98"]];

  const page = await device(browser, address, { width: 1440, height: 900 });
  const other = await device(browser, address, { width: 1440, height: 900 });
  try {
    await signIn(page, owner, "/profile/account");
    await nameThem(page, owner, "Wren Okafor", "/profile/account");
    const [{ id: ownerId }] = await sql`select id from profiles where username = ${owner}`;
    // The newest people there are, so they lead the list of everyone. Six in ten have a picture.
    for (const [at, name] of NAMES.entries()) {
      const [{ id }] = await sql`insert into auth.users (id) values (gen_random_uuid()) returning id`;
      await sql`insert into profiles (id, username, display_name, created_at) values (${id}, ${`pp_${tag}_p${at}`}, ${name}, now() + interval '30 years' + make_interval(secs => ${at}))`;
      if (at % 5 !== 1 && at % 5 !== 3) {
        const image = await shapes(...(GROUNDS[at % GROUNDS.length] as [string, string, string]));
        await sql`insert into profile_pictures (person_id, image, version) values (${id}, ${image}, ${`${String(at).padStart(4, "0")}${"abcdef012345"}`})`;
      }
    }
    await sql`update profiles set created_at = now() + interval '31 years' where id = ${ownerId}`;
    const [film] = await sql`insert into films (tmdb_id, title, year, release_date, runtime) values (${tmdbId}, 'The Lamp Room', 1968, '1968-05-25', 95) returning id`;
    await sql`insert into logs (user_id, film_id, watched_on, rating, review)
      values (${ownerId}, ${film.id}, current_date - 1, 4.5, 'The keeper counts the ships and the film counts the keeper. It never hurries either of them, and by the end the lamp is the only thing in it that moves.')`;
    await sql`insert into logs (user_id, film_id, watched_on, rating, review)
      select id, ${film.id}, current_date - 2, 3.5, 'Two rooms and a staircase. I kept waiting for the sea and it kept not coming, which I think was the idea.' from profiles where username = ${`pp_${tag}_p1`}`;
    await signIn(other, `pp_${tag}_read`, "/people?show=everyone");
    await nameThem(other, `pp_${tag}_read`, "Halle Nwosu", "/people?show=everyone");

    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }]) {
      await sql`delete from profile_pictures where person_id = ${ownerId}`;
      for (const one of [page, other]) await one.setViewportSize(size);
      const shot = async (from: Page, state: string, fullPage = false) => {
        await from.evaluate(() => document.fonts.ready);
        await from.mouse.move(0, 0);
        await from.screenshot({ path: `${folder}/${state}-${size.width}.png`, fullPage });
      };

      await page.goto("/profile/account");
      await expect(showing(page).getByRole("button", { name: "Add picture" })).toBeEnabled();
      await shot(page, "1-account-no-picture");
      await fileInput(page).setInputFiles({ name: "holiday.png", mimeType: "image/png", buffer: Buffer.from("This is text, whatever it is called.") });
      await expect(showing(page).getByRole("alert").filter({ hasText: "That file isn’t" })).toBeVisible();
      await shot(page, "2-account-refused-file");
      const wide = await sharp(await shapes("#2f4858", "#f6ae2d", "#f26419")).resize(1200, 800, { fit: "cover" }).png().toBuffer();
      await fileInput(page).setInputFiles({ name: "shapes.png", mimeType: "image/png", buffer: wide });
      await expect(frame(page)).toBeFocused();
      await showing(page).getByLabel("Zoom").fill("1.4");
      await frame(page).focus();
      await shot(page, "3-account-framing");
      const saved = pictureSaved(page, "PUT");
      await showing(page).getByRole("button", { name: "Save", exact: true }).click();
      await saved;
      await expect(mine(page)).toBeVisible();
      await expect.poll(() => mine(page).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(PROFILE_PICTURE_PX);
      expect(Math.round((await mine(page).boundingBox())!.width)).toBeGreaterThanOrEqual(PROFILE_PICTURE_SHOWN_PX);
      await shot(page, "4-account-with-picture");
      const { version } = (await keptFor(owner))!;

      await other.goto(`/@${owner}`);
      await expectPicture(markIn(header(other)), owner, version);
      await shot(other, "5-profile-with-picture");
      await other.goto("/people?show=everyone");
      const everyone = other.getByRole("region", { name: "Everyone on Halation" });
      await expectPicture(markIn(everyone.getByRole("listitem").filter({ hasText: `@${owner}` })), owner, version);
      await expect.poll(() => everyone.locator("img").evaluateAll((images: HTMLImageElement[]) => images.filter((img) => img.getBoundingClientRect().top < window.innerHeight).every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
      await shot(other, "6-everyone-pictures-and-initials");
      await other.goto(`/films/tmdb-${tmdbId}`);
      const review = other.getByRole("article").filter({ hasText: "The keeper counts the ships" });
      await review.scrollIntoViewIfNeeded();
      await expectPicture(markIn(review), owner, version);
      await shot(other, "7-review-rows");
    }

    // The welcome step, with a picture added and without, on a phone and a laptop.
    for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 2560, height: 1440 }]) {
      const fresh = await device(browser, address, size);
      await signIn(fresh, `pp_${tag}_new${size.width}`, "/people");
      await fresh.evaluate(() => document.fonts.ready);
      await fresh.screenshot({ path: `${folder}/8-welcome-${size.width}.png` });
      await fileInput(fresh).setInputFiles({ name: "shapes.webp", mimeType: "image/webp", buffer: await shapes("#5b3758", "#e6c229", "#d1495b") });
      await expect(frame(fresh)).toBeFocused();
      await fresh.screenshot({ path: `${folder}/9-welcome-framing-${size.width}.png`, fullPage: true });
      await fresh.context().close();
    }
  } finally {
    await tidy(tag, tmdbId);
    for (const one of [page, other]) await one.context().close();
  }
});
