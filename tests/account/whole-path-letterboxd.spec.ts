import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { CARD_MIN_FILMS } from "../../lib/config";
import { WITH_TMDB_PORT } from "../../playwright.account.config";
import { createAccount, expect, homeHeading, layer, seenHeading, signIn, test, toGo } from "./whole-path";

// A whole path (#274): a new person brings their Letterboxd history. They create an account, import an export,
// land on a home page made from it, find the films in their log, and undo the import. See whole-path.ts.
//
// The export is made up and written by hand (tests/account/letterboxd-export). A Letterboxd export names films by
// title and year, so the import has to ask TMDB which film each one is, and then for the film itself. This is the
// only test that walks that in a browser. The import screen is therefore opened on the copy of the site whose TMDB
// is made up (WITH_TMDB_PORT in playwright.account.config.ts, tests/account/fake-tmdb.mts), and nothing is put in
// the database beforehand: the site fetches each film as it does when live. Every other step is on the ordinary
// copy, which has no TMDB token, as on GitHub.

const WITH_TMDB = `http://localhost:${WITH_TMDB_PORT}`;
const EXPORT = join(__dirname, "letterboxd-export");

type MadeUpFilm = { id: number; title: string; year: number };
const KNOWN_TO_TMDB = (JSON.parse(readFileSync(join(__dirname, "made-up-tmdb.json"), "utf8")) as { films: MadeUpFilm[] }).films;
const film = (title: string) => KNOWN_TO_TMDB.find((one) => one.title === title)!;

/** The export as Letterboxd hands it over: one zip of its files. */
function exportZip() {
  const names = readdirSync(EXPORT).filter((name) => name.endsWith(".csv"));
  const files = Object.fromEntries(names.map((name) => [name, new Uint8Array(readFileSync(join(EXPORT, name)))]));
  return { name: "letterboxd-wp_made_up-2024-05-12.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(files)) };
}

/** What the export holds, counted by hand from its files. */
const LOGGED = ["The Salt Road", "Winter Timetable", "Paper Boats", "The Orchard Gate", "Night Bus to Vigo", "Small Engines", "Glasshouse Summer", "The Understudy’s Year", "Low Tide Radio", "Field Recordings", "Tin Lanterns"];
const WANTED = ["Lighthouse Keepers", "A Ferry at Dusk", "Harbour in Fog"];
const REVIEW = "The crossing takes the whole film, and it should. I sat through the credits.";

test("a new person imports a Letterboxd export, lands on a home page made from it, finds the films in their log, and undoes it", async ({ walk }) => {
  expect(LOGGED.length).toBeGreaterThanOrEqual(CARD_MIN_FILMS);
  const ada = walk.person("lb", "Ada Lindgren");
  const page = await walk.device();
  // The films the made-up TMDB knows sit under ids of their own, shared by every run of this test.
  await walk.shared(2, KNOWN_TO_TMDB.map((one) => one.id), async () => {});
  const savedFor = async () =>
    (await walk.sql<{ tmdb_id: number }[]>`
      select films.tmdb_id from saved_films join films on films.id = saved_films.film_id join profiles on profiles.id = saved_films.user_id
      where username = ${ada.username} order by films.tmdb_id`).map((row) => row.tmdb_id);

  await test.step("a new account starts on “Seen any of these?”, which offers the import", async () => {
    await createAccount(page, ada);
    await expect(seenHeading(page)).toBeVisible();
    await expect(toGo(page)).toHaveText(`${CARD_MIN_FILMS} to go`);
    await page.getByRole("link", { name: "import your history" }).click();
    await expect(page).toHaveURL("/import");
    await expect(page.getByRole("heading", { level: 1, name: "Import your films" })).toBeVisible();
  });

  await test.step("the export is read, and each film is found by its title and year", async () => {
    await page.goto(`${WITH_TMDB}/import`);
    await page.locator('input[type="file"]').setInputFiles(exportZip());
    await expect(page.getByText("Read as a Letterboxd export.")).toBeVisible();
    // Fifteen films: the twelve watched and the three saved for later. TMDB does not have one of them.
    await expect(page.getByText("Matched 14 of 15 films.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "1 film not found" })).toBeVisible();
    await expect(page.getByText("A Film Nobody Has (2020)")).toBeVisible();
    await expect(page.getByText("11 films and 3 films for Want to watch are ready to keep. 1 film not found will be set aside to find later.")).toBeVisible();
    // Nothing is in the account until they say so.
    expect(await walk.logsOf(ada)).toEqual([]);
  });

  await test.step("“Keep these films” saves every viewing to the account", async () => {
    await page.getByRole("button", { name: "Keep these films" }).click();
    await expect(page.getByText("11 films are in your log.")).toBeVisible();
    await expect(page.getByText("That’s 12 logs: each rewatch has its own.")).toBeVisible();
    await expect(page.getByText("2 reviews are private. You can publish them from your log.")).toBeVisible();
    await expect(page.getByText("3 films are in Want to watch.")).toBeVisible();
    await expect(page.getByText("Your log and Want to watch are kept in your account.")).toBeVisible();

    const logs = await walk.logsOf(ada);
    expect(logs).toHaveLength(12);
    expect(logs.every((log) => log.imported)).toBe(true);
    expect([...new Set(logs.map((log) => log.tmdb_id))]).toEqual(LOGGED.map((title) => film(title).id).sort());
    // Rated five stars twice, once for each viewing. The words are on the first, and private until she publishes them.
    expect(logs.filter((log) => log.tmdb_id === film("The Salt Road").id).map((log) => [log.rating, log.review, log.review_private]).sort()).toEqual([[5, "", false], [5, REVIEW, true]]);
    // Watched and never rated.
    expect(logs.filter((log) => log.tmdb_id === film("Tin Lanterns").id).map((log) => log.rating)).toEqual([null]);
    expect(await savedFor()).toEqual(WANTED.map((title) => film(title).id).sort());
  });

  await test.step("Home is now made from her history, and stays so", async () => {
    await page.goto("/");
    await expect(homeHeading(page)).toBeAttached();
    await expect(seenHeading(page)).toHaveCount(0);
    const want = layer(page, "Want to watch");
    await expect(want.getByText("3 films", { exact: true })).toBeVisible();
    for (const title of WANTED) await expect(want.getByRole("link", { name: `${title} (${film(title).year})` })).toBeVisible();
    // Nothing she has logged is put forward to her.
    for (const title of LOGGED) await expect(page.getByRole("main").getByRole("link", { name: `${title} (${film(title).year})` })).toHaveCount(0);
    await page.reload();
    await expect(homeHeading(page)).toBeAttached();
    await expect(layer(page, "Want to watch")).toBeVisible();
  });

  await test.step("the films are in her log, with what the export said of each, and on her profile", async () => {
    await page.goto("/profile");
    await expect(page.getByText("11 films logged")).toBeVisible();
    await page.goto("/profile/log");
    const log = page.getByRole("region", { name: "Your log" });
    for (const title of LOGGED) await expect(log.getByRole("heading", { name: title }).first()).toBeVisible();
    // Two viewings of one film are two rows.
    await expect(log.getByRole("heading", { name: "The Salt Road" })).toHaveCount(2);
    await expect(log.getByText("A Film Nobody Has")).toHaveCount(0);
  });

  await test.step("undoing the import from Account takes all of it back, and Home is “Seen any of these?” again", async () => {
    // What an import added besides its logs is noted in the browser that ran it, and browsers keep such notes for
    // each address apart. The import ran on the copy with the made-up TMDB, so its undo is pressed there too.
    await page.goto(`${WITH_TMDB}/profile/account`);
    await page.getByRole("button", { name: "Undo this import" }).click();
    await expect(page.getByRole("status").filter({ hasText: "your last import added?" })).toBeVisible();
    await page.getByRole("button", { name: "Remove them" }).click();
    // The account has answered for the logs and for Want to watch, and the line that says it is undoing has gone.
    await expect.poll(() => walk.logsOf(ada)).toEqual([]);
    await expect.poll(savedFor).toEqual([]);
    await expect(page.getByText("Undoing that import.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo this import" })).toHaveCount(0);

    await page.goto("/");
    await expect(seenHeading(page)).toBeVisible();
    await expect(toGo(page)).toHaveText(`${CARD_MIN_FILMS} to go`);
    await page.goto("/profile/log");
    await expect(page.getByRole("region", { name: "Your log" }).getByText("Nothing logged yet")).toBeVisible();
  });
});

// A BUG IN THE SITE, FOUND BY THE PATH ABOVE: #358. An undo pressed in a browser other than the one that ran the
// import removes the import's logs, leaves its Want to watch films (and its lists) in the account, and says
// nothing. What an import added besides its logs is noted only in the browser that ran it (lib/import/whole.ts).
// This fails every time until that is fixed. Take the `fixme` off with the fix.
test.fixme("an import is undone from a second browser: its logs and its Want to watch films both go (#358)", async ({ walk }) => {
  const [logged, ...wanted] = await walk.addFilms([
    { title: "The Film She Logged", year: 1981 },
    { title: "Saved For Later One", year: 1990 },
    { title: "Saved For Later Two", year: 1995 },
  ]);
  const ada = walk.person("undo", "Ada Lindgren");
  const savedFor = async () =>
    (await walk.sql<{ tmdb_id: number }[]>`
      select films.tmdb_id from saved_films join films on films.id = saved_films.film_id join profiles on profiles.id = saved_films.user_id
      where username = ${ada.username} order by films.tmdb_id`).map((row) => row.tmdb_id);
  // Our own download: one log, and two films saved for later. It names its TMDB films, so nothing has to be looked up.
  const text = JSON.stringify({
    formatVersion: 1,
    exportedAt: "2026-12-20T10:00:00.000Z",
    logs: [{ title: logged.title, year: logged.year, tmdbId: logged.tmdb_id, watchedOn: "2026-12-01", rating: 4, text: "", tags: [] }],
    wantToWatch: wanted.map((film, index) => ({ filmId: `tmdb-${film.tmdb_id}`, tmdbId: film.tmdb_id, title: film.title, inCatalogue: true, year: film.year, savedAt: `2026-03-0${index + 1}T10:00:00.000Z` })),
  });

  // She imports the file on her laptop.
  const laptop = await walk.device();
  await createAccount(laptop, ada, "/import");
  await laptop.locator('input[type="file"]').setInputFiles({ name: "halation.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await laptop.getByRole("button", { name: "Keep these films" }).click();
  await expect(laptop.getByText("1 film is in your log.")).toBeVisible();
  await expect(laptop.getByText("2 films are in Want to watch.")).toBeVisible();
  expect(await walk.logsOf(ada)).toHaveLength(1);
  expect(await savedFor()).toEqual(wanted.map((film) => film.tmdb_id));

  // She undoes it on her phone, where Account offers the same undo.
  const phone = await walk.device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await signIn(phone, ada, "/profile/account");
  await phone.getByRole("button", { name: "Undo this import" }).click();
  await phone.getByRole("button", { name: "Remove them" }).click();
  await expect.poll(() => walk.logsOf(ada)).toEqual([]);
  await expect(phone.getByText("Undoing that import.")).toHaveCount(0);
  // Everything the import added is gone, not only its logs.
  expect(await savedFor()).toEqual([]);
});
