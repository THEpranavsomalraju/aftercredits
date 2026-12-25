import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { CARD_MIN_FILMS } from "../../lib/config";
import { WITH_TMDB_PORT } from "../../playwright.account.config";
import { createAccount, expect, homeHeading, layer, seenHeading, signIn, test, toGo, type Walk } from "./whole-path";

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
    await expect(page.getByText("11 films for your log and 3 for Want to watch are ready to keep. 1 film not found will be set aside to find later.")).toBeVisible();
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
    await expect(page.getByRole("status").filter({ hasText: "your last import added:" })).toBeVisible();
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

// UNDOING AN IMPORT FROM A BROWSER THAT DID NOT RUN IT (#358). What an import added besides its logs is kept in the
// account, on the import's own row (`imports.record`), before the import's first write. Any browser she signs in
// on reads it, and undoes the whole import: it says what it removed, and what it left and why.
//
// An import made before the account kept records has none. Another browser then works out what it can from the
// account (recordFromAccount in lib/import/whole.ts), and says what it could not take back.

/** What is said after undoing an import the account has no record of, in a browser that did not run it. */
const ELSEWHERE = [
  "Only the browser that ran that import knows everything it added.",
  "Films and lists restored from a Halation download can’t be told from your own here, so they stay. Undo the import in that browser to remove them.",
  "A watch date the import gave a log you already had stays too.",
];

test("a Letterboxd import is undone on a second browser: its logs and its Want to watch films go, what she did by hand stays, and the screen says so (#358)", async ({ walk }) => {
  const ada = walk.person("lb2", "Ada Lindgren");
  const laptop = await walk.device();
  await walk.shared(2, KNOWN_TO_TMDB.map((one) => one.id), async () => {});
  const savedFor = async () =>
    (await walk.sql<{ tmdb_id: number }[]>`
      select films.tmdb_id from saved_films join films on films.id = saved_films.film_id join profiles on profiles.id = saved_films.user_id
      where username = ${ada.username} order by films.tmdb_id`).map((row) => row.tmdb_id);
  const [handSaved, ...fromFile] = WANTED.map((title) => film(title).id);
  const changed = film("Tin Lanterns").id;

  await createAccount(laptop, ada, "/import");
  const asAda = { "X-Signed-In-As": await walk.idOf(ada) };

  await test.step("she saves a film for later by hand, and then imports an export that lists it too", async () => {
    expect((await laptop.request.put(`${WITH_TMDB}/api/v1/me/saved/${handSaved}`, { headers: asAda, data: {} })).status()).toBe(201);
    await laptop.goto(`${WITH_TMDB}/import`);
    await laptop.locator('input[type="file"]').setInputFiles(exportZip());
    await expect(laptop.getByText("Matched 14 of 15 films.")).toBeVisible();
    await laptop.getByRole("button", { name: "Keep these films" }).click();
    await expect(laptop.getByText("11 films are in your log.")).toBeVisible();
    await expect(laptop.getByText("2 films are in Want to watch.")).toBeVisible();
    expect(await walk.logsOf(ada)).toHaveLength(12);
    expect(await savedFor()).toEqual(WANTED.map((title) => film(title).id).sort());
  });

  await test.step("she rates one of the imported films afterwards", async () => {
    const [{ id }] = await walk.sql<{ id: string }[]>`
      select logs.id from logs join films on films.id = logs.film_id join profiles on profiles.id = logs.user_id
      where username = ${ada.username} and tmdb_id = ${changed}`;
    expect((await laptop.request.patch(`/api/v1/me/logs/${id}`, { headers: asAda, data: { rating: 2 } })).status()).toBe(200);
  });

  await test.step("her phone, which did not run the import, undoes it and says what went and what stayed", async () => {
    const phone = await walk.device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await signIn(phone, ada, "/profile/account");
    await phone.getByRole("button", { name: "Undo this import" }).click();
    // Ten films, not eleven: the one she rated since is hers now. Two for Want to watch, not three: one she saved herself.
    await expect(phone.getByRole("status").filter({ hasText: "your last import added:" })).toHaveText("Remove what your last import added: 10 films from your log and 2 from Want to watch?");
    await phone.getByRole("button", { name: "Remove them" }).click();

    const said = phone.getByRole("status").filter({ hasText: "Removed" });
    // The account has the import's record, so nothing is said about what this browser might not know.
    await expect(said.getByRole("paragraph")).toHaveText(["Removed 10 films from your log and 2 from Want to watch.", "1 log changed since the import, so it stays."]);
    // Said only once the account has answered for all of it.
    expect((await walk.logsOf(ada)).map((log) => [log.tmdb_id, log.rating])).toEqual([[changed, 2]]);
    expect(await savedFor()).toEqual([handSaved]);
    expect(fromFile).toHaveLength(2);
    await expect(phone.getByRole("button", { name: "Undo this import" })).toHaveCount(0);
    // The account has forgotten the record, and still says she has imported.
    expect(await walk.sql`select record from imports join profiles on profiles.id = imports.user_id where username = ${ada.username}`).toEqual([{ record: null }]);
  });

  await test.step("the laptop that ran the import has nothing more to undo", async () => {
    await laptop.goto(`${WITH_TMDB}/profile/account`);
    // The "Import" section is drawn once her log and this browser's note have been read.
    await expect(laptop.getByRole("heading", { name: "Import", exact: true })).toBeVisible();
    await expect(laptop.getByRole("button", { name: "Undo this import" })).toHaveCount(0);
  });
});

/** Our own download: one log, and two films saved for later. It names its TMDB films, so nothing has to be looked up. */
async function importOwnDownload(walk: Walk, role: string) {
  const [logged, ...wanted] = await walk.addFilms([
    { title: "The Film She Logged", year: 1981 },
    { title: "Saved For Later One", year: 1990 },
    { title: "Saved For Later Two", year: 1995 },
  ]);
  const ada = walk.person(role, "Ada Lindgren");
  const savedFor = async () =>
    (await walk.sql<{ tmdb_id: number }[]>`
      select films.tmdb_id from saved_films join films on films.id = saved_films.film_id join profiles on profiles.id = saved_films.user_id
      where username = ${ada.username} order by films.tmdb_id`).map((row) => row.tmdb_id);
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

  // On her phone, Account offers the same undo.
  const phone = await walk.device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await signIn(phone, ada, "/profile/account");
  return { ada, laptop, phone, wanted, savedFor };
}

/** What the account has noted of her imports: one row for each, with whether it has a record. */
const importsOf = (walk: Walk, person: { username: string }) =>
  walk.sql<{ noted: boolean }[]>`select record is not null as noted from imports join profiles on profiles.id = imports.user_id where username = ${person.username}`;

test("our own download is undone on a second browser, all of it: the films it put back go too (#358)", async ({ walk }) => {
  const { ada, laptop, phone, savedFor } = await importOwnDownload(walk, "undo_all");
  // The record was in the account before anything the import added.
  expect(await importsOf(walk, ada)).toEqual([{ noted: true }]);

  await phone.getByRole("button", { name: "Undo this import" }).click();
  // The films a download puts back keep the moments they were first saved. The account's record names them.
  await expect(phone.getByRole("status").filter({ hasText: "your last import added:" })).toHaveText("Remove what your last import added: 1 film from your log and 2 from Want to watch?");
  await phone.getByRole("button", { name: "Remove them" }).click();
  // Said only once the account has answered for all of it. She has no films now, and the result is still said.
  await expect(phone.getByRole("status").filter({ hasText: "Removed" }).getByRole("paragraph")).toHaveText(["Removed 1 film from your log and 2 from Want to watch."]);
  await expect(phone.getByText("Undoing that import.")).toHaveCount(0);
  // Everything the import added is gone, not only its logs.
  expect(await walk.logsOf(ada)).toEqual([]);
  expect(await savedFor()).toEqual([]);
  await expect(phone.getByRole("button", { name: "Undo this import" })).toHaveCount(0);
  expect(await importsOf(walk, ada)).toEqual([{ noted: false }]);

  // The laptop still has its own note of the import. Her profile there invites an import again, which it does
  // once her log and the import's records are read, and Account has nothing of the import left to undo.
  await laptop.goto("/profile");
  await expect(laptop.getByRole("region", { name: "Import your films" })).toBeVisible();
  const read = laptop.waitForResponse((response) => response.url().endsWith("/api/v1/me/imports") && response.ok());
  await laptop.goto("/profile/account");
  await read;
  await expect(laptop.getByRole("heading", { name: "Import", exact: true })).toHaveCount(0);
});

test("an import the account has no record of, made before it kept them, is undone on a second browser as far as the account shows, and the screen says what stays (#358)", async ({ walk }) => {
  const { ada, laptop, phone, wanted, savedFor } = await importOwnDownload(walk, "undo_old");
  // As an import made before the account kept records: its row is there, with nothing on it. Her phone reads the
  // account again once Account is drawn there.
  await expect(phone.getByRole("button", { name: "Undo this import" })).toBeVisible();
  await walk.sql`update imports set record = null where user_id = ${await walk.idOf(ada)}`;
  await phone.reload();

  await phone.getByRole("button", { name: "Undo this import" }).click();
  // The films a download puts back keep the moments they were first saved, so nothing here says they are the import's.
  await expect(phone.getByRole("status").filter({ hasText: "your last import added:" })).toHaveText("Remove what your last import added: 1 film from your log?");
  await phone.getByRole("button", { name: "Remove them" }).click();
  await expect(phone.getByRole("status").filter({ hasText: "Removed" }).getByRole("paragraph")).toHaveText(["Removed 1 film from your log.", ...ELSEWHERE]);
  expect(await walk.logsOf(ada)).toEqual([]);
  expect(await savedFor()).toEqual(wanted.map((film) => film.tmdb_id));

  // The laptop still has the import's note, and still offers the undo. There it takes the two films back.
  await laptop.goto("/profile/account");
  await laptop.getByRole("button", { name: "Undo this import" }).click();
  await expect(laptop.getByRole("status").filter({ hasText: "your last import added:" })).toHaveText("Remove what your last import added: 2 films from Want to watch?");
  await laptop.getByRole("button", { name: "Remove them" }).click();
  // She has no films now, and the result is still said.
  await expect(laptop.getByRole("status").filter({ hasText: "Removed" }).getByRole("paragraph")).toHaveText(["Removed 2 films from Want to watch."]);
  expect(await savedFor()).toEqual([]);
  await expect(laptop.getByRole("button", { name: "Undo this import" })).toHaveCount(0);
});

test("a watch date an import gave a log that was already there is taken back on a second browser (#358)", async ({ walk }) => {
  const [seen] = await walk.addFilms([{ title: "Rated Before Its Date", year: 1984 }]);
  const ada = walk.person("undo_date", "Ada Lindgren");
  const logged = () =>
    walk.sql<{ watched_on: string | null; rating: number | null }[]>`
      select watched_on::text, rating::float8 as rating from logs join profiles on profiles.id = logs.user_id where username = ${ada.username}`;
  /** Our own download with the one film in it: first with its rating alone, then with the day it was watched. */
  const download = (watchedOn?: string) => ({
    name: "halation.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ formatVersion: 1, exportedAt: "2026-12-20T10:00:00.000Z", logs: [{ title: seen.title, year: seen.year, tmdbId: seen.tmdb_id, rating: 4, text: "", tags: [], ...(watchedOn && { watchedOn }) }] })),
  });

  const laptop = await walk.device();
  await createAccount(laptop, ada, "/import");
  await test.step("she imports a file that has her rating and no date, and then one that has the date", async () => {
    await laptop.locator('input[type="file"]').setInputFiles(download());
    await laptop.getByRole("button", { name: "Keep these films" }).click();
    await expect(laptop.getByText("1 film is in your log.")).toBeVisible();
    expect(await logged()).toEqual([{ watched_on: null, rating: 4 }]);

    await laptop.goto("/import");
    await laptop.locator('input[type="file"]').setInputFiles(download("2026-12-01"));
    await laptop.getByRole("button", { name: "Keep these films" }).click();
    await expect(laptop.getByText("1 log in your log has a watch date now.")).toBeVisible();
    await expect.poll(logged).toEqual([{ watched_on: "2026-12-01", rating: 4 }]);
    // The second import added no log, and the account still has a row for it, with its record.
    expect((await importsOf(walk, ada)).map((one) => one.noted).sort()).toEqual([true, true]);
  });

  await test.step("her phone, which ran neither import, takes the date back and leaves the log", async () => {
    const phone = await walk.device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await signIn(phone, ada, "/profile/account");
    await phone.getByRole("button", { name: "Undo this import" }).click();
    await expect(phone.getByRole("status").filter({ hasText: "your last import" })).toHaveText("Take back the watch date your last import gave 1 log?");
    await phone.getByRole("button", { name: "Undo it" }).click();
    await expect(phone.getByRole("status").filter({ hasText: "watch date" }).getByRole("paragraph")).toHaveText(["1 log the import gave a watch date is back as it was."]);
    expect(await logged()).toEqual([{ watched_on: null, rating: 4 }]);
    // The account has forgotten the record of the import that was undone, and keeps the other.
    expect((await importsOf(walk, ada)).map((one) => one.noted).sort()).toEqual([false, true]);
  });
});
