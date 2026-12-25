import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// The order of a person's own profile in two columns (#291), and where it says anything about importing (#271), with accounts and a
// database. See playwright.account.config.ts. Every test uses people and films of its own, because they share
// one database. Every person and film is made up.

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.21" } });

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const INVITATION = "(the invitation to import)";
const SIGN_OUT = "(sign out)";
const DELETE = "(delete account)";

type MadeUpFilm = { tmdbId: number; title: string; year: number };

/** Puts made-up films in the database, as if somebody had opened each before: this copy of the site cannot fetch one. */
async function addFilms(firstTmdbId: number, count: number, name: string): Promise<MadeUpFilm[]> {
  const films = Array.from({ length: count }, (_, n) => ({ tmdbId: firstTmdbId + n, title: `${name} ${n + 1}`, year: 1960 + n }));
  const rows = films.map((film) => ({ tmdb_id: film.tmdbId, title: film.title, year: film.year, release_date: `${film.year}-05-25`, runtime: 95 }));
  await sql`insert into films ${sql(rows)} on conflict (tmdb_id) do nothing`;
  return films;
}

/** A made-up download of ours (halation.json) with one rated log of each film. */
function madeUpDownload(films: MadeUpFilm[]) {
  const logs = films.map((film, n) => ({ title: film.title, year: film.year, tmdbId: film.tmdbId, watchedOn: `2021-03-${String(n + 1).padStart(2, "0")}`, rating: 4, text: "", tags: [] }));
  const text = JSON.stringify({ formatVersion: 1, exportedAt: "2026-12-20T10:00:00.000Z", logs });
  return { name: "halation.json", mimeType: "application/json", buffer: Buffer.from(text) };
}

async function signIn(page: Page, email: string, path: string) {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Signs a new person in and gives them a username, which is the first part of their email. */
async function join(page: Page, email: string, path: string) {
  await signIn(page, email, path);
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
}

/** The account's id of a person, by their username. */
async function idOf(username: string): Promise<string> {
  const [person] = await sql`select id from profiles where lower(username) = ${username}`;
  return person.id;
}

/** Logs the film whose page is open, so the person has a log no import made. */
async function logThisFilm(page: Page) {
  await page.getByRole("button", { name: "Log this film" }).click();
  await page.getByRole("radio", { name: "4 stars" }).check({ force: true });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
}

/** Imports a made-up download of these films, and waits until the account has them. */
async function importFilms(page: Page, films: MadeUpFilm[]) {
  await page.goto("/import");
  await page.locator('input[type="file"]').setInputFiles(madeUpDownload(films));
  await page.getByRole("button", { name: "Keep these films" }).click();
  await expect(page.getByText(`${films.length} films are in your log.`)).toBeVisible({ timeout: 60_000 });
}

/**
 * A screen of the profile from top to bottom: every section heading, with the invitation to import, the Sign out
 * button and the Delete account button where they stand among them. A window's own heading is not part of the
 * page's order. The side column comes first in the page, so on a wide screen "Favourites" leads.
 */
function outline(page: Page): Promise<string[]> {
  // The welcome step keeps a <main> of its own on the page, so the profile's is asked for by its place.
  return page.locator("main").first().evaluate((main, [invitation, signOut, deleteAccount]) => {
    const parts = main.querySelectorAll('h2, h3, section[aria-label="Import your films"], form[action="/auth/sign-out"], button');
    return [...parts].flatMap((part) => {
      // A screen the person came from is kept, hidden, so going back is instant. Only what is drawn counts.
      if (part.closest("dialog") || !part.checkVisibility()) return [];
      // A heading inside a section's own list ("Your calls", a month of the log) is not one of the page's sections.
      if (part.tagName === "H3" && !part.closest('section[aria-labelledby="scores"], section[aria-labelledby="your-data"], section[aria-labelledby="import"]')) return [];
      if (part.tagName === "H2" || part.tagName === "H3") return [(part.textContent ?? "").trim()];
      if (part.tagName === "FORM") return [signOut];
      if (part.tagName === "SECTION") return [invitation];
      return (part.textContent ?? "").trim() === "Delete account" ? [deleteAccount] : [];
    });
  }, [INVITATION, SIGN_OUT, DELETE]);
}

const profile = (page: Page) => page.locator("main").first();
const invitation = (page: Page) => page.getByRole("region", { name: "Import your films", exact: true });
/** On the Account screen, once an import is on record. */
const importSection = (page: Page) => page.getByRole("region", { name: "Import", exact: true });
const waysToImport = (page: Page) => profile(page).locator('a[href="/import"]');
const undo = (page: Page) => page.getByRole("button", { name: "Undo this import" });
const meOnFilm = (page: Page) => page.getByRole("button", { name: "Me on film" });

/** The Account screen: the settings, the download, then the two ways out, deleting last. */
const ACCOUNT = ["Account", "Scores", "Your data", SIGN_OUT, DELETE];
/** A new person's sections on a wide screen: the side column's favourites, then the invitation and what a thing is started from. */
const NEW_PERSON = ["Favourites", INVITATION, "Lists", "Double bills", "Your log"];

test("a new person's profile starts with the invitation to import, and has no heading with nothing under it", async ({ page }) => {
  await join(page, "bruna@example.com", "/profile");
  await expect.poll(() => outline(page)).toEqual(NEW_PERSON);
  // Every section that stayed is somewhere a thing is started.
  await expect(page.getByRole("region", { name: "Favourites" }).getByRole("button", { name: "Add a film" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Lists" }).getByRole("button", { name: "New list" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Double bills" }).getByRole("button", { name: "Programme a double bill" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Your log" }).getByRole("button", { name: "Log a film" })).toBeVisible();

  // Where "Me on film" will be, one quiet line says when, and there is no button yet.
  await expect(page.getByText("You on film is printed from your first 10 films.")).toBeVisible();
  await expect(meOnFilm(page)).toHaveCount(0);
  await expect(page.getByText(/taste story/i)).toHaveCount(0);

  // The settings and the ways out are on the Account screen, at its own address, with the side column still there.
  await page.getByRole("link", { name: "Account" }).click();
  await expect(page).toHaveURL("/profile/account");
  await expect.poll(() => outline(page)).toEqual(["Favourites", ...ACCOUNT]);
  await expect(page.getByText("@bruna")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("/profile");

  // One way in, and it leads to the import screen.
  await expect(waysToImport(page)).toHaveCount(1);
  await expect(undo(page)).toHaveCount(0);
  await invitation(page).getByRole("link", { name: "Import your films" }).click();
  await expect(page).toHaveURL("/import");
});

test("a person with films who has never imported still gets the invitation first", async ({ page }) => {
  const [film] = await addFilms(976_001, 1, "Logged by hand");
  await join(page, "calla@example.com", `/films/tmdb-${film.tmdbId}`);
  await logThisFilm(page);
  await page.goto("/profile");
  await expect.poll(() => outline(page)).toEqual(["Favourites", INVITATION, "Recently watched", ...NEW_PERSON.slice(2)]);
  await expect(waysToImport(page)).toHaveCount(1);
  await expect(undo(page)).toHaveCount(0);
});

test("after an import the sections are in the owner's order, importing is only on the Account screen, and deleting the account is last", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const [own, wanted, called] = await addFilms(976_010, 3, "Her own film");
  // Enough films for the "You on film" card, so its place is in the order too.
  const films = await addFilms(976_020, 12, "Imported film");
  await join(page, "dmitri@example.com", `/films/tmdb-${own.tmdbId}`);
  await logThisFilm(page);
  // A film to watch and a call, so every section has something in it.
  await page.goto(`/films/tmdb-${wanted.tmdbId}`);
  await page.getByRole("button", { name: "Want to watch", exact: true }).click();
  await expect(page.getByRole("button", { name: "Want to watch", exact: true })).toHaveAttribute("aria-pressed", "true");
  await sql`insert into record_entries (user_id, film_id, mine, made_at) select ${await idOf("dmitri")}, id, 4, '2026-12-01T10:00:00Z' from films where tmdb_id = ${called.tmdbId}`;
  await importFilms(page, films);

  const order = ["Favourites", "Recently watched", "Want to watch", "Lists", "Double bills", "On the record", "Your log"];
  await page.goto("/profile");
  await expect.poll(() => outline(page)).toEqual(order);
  await expect(invitation(page)).toHaveCount(0);
  // Nothing about importing is among the sections, and the card is behind its button.
  await expect(waysToImport(page)).toHaveCount(0);
  await expect(undo(page)).toHaveCount(0);
  await expect(meOnFilm(page)).toBeVisible();
  await expect(page.locator(".yof-stage")).toHaveCount(0);

  // On a phone it is one column, and the favourites are a row after "Recently watched".
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => outline(page)).toEqual(["Recently watched", "Favourites", ...order.slice(2)]);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect.poll(() => outline(page)).toEqual(order);

  // The log's years open the log for that year, at its own address.
  await page.getByRole("region", { name: "Your log" }).getByRole("link", { name: /^2021/ }).click();
  await expect(page).toHaveURL("/profile/log?year=2021");
  await expect(page.getByRole("heading", { name: "Imported film 1", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Her own film 1" })).toHaveCount(0);
  await page.getByRole("link", { name: "Every year" }).click();
  await expect(page).toHaveURL("/profile/log");
  await expect(page.getByRole("heading", { name: "Her own film 1" })).toBeVisible();

  // The Account screen has the import's controls, above the ways out.
  await page.goto("/profile/account");
  await expect.poll(() => outline(page)).toEqual(["Favourites", "Account", "Scores", "Your data", "Import", SIGN_OUT, DELETE]);
  await expect(importSection(page).getByRole("button", { name: "Undo this import" })).toBeVisible();
  await expect(importSection(page).getByRole("link", { name: "Import more" })).toBeVisible();
  // Nowhere else on the page.
  await expect(waysToImport(page)).toHaveCount(1);
  await expect(undo(page)).toHaveCount(1);

  // The account says so, not the browser: a browser that has never seen the import draws the same pages.
  const elsewhere = await (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "203.0.113.21" } })).newPage();
  await signIn(elsewhere, "dmitri@example.com", "/profile/account");
  await expect(importSection(elsewhere).getByRole("link", { name: "Import more" })).toBeVisible();
  await elsewhere.goto("/profile");
  // The call is kept in the account too (#229), so this browser has the record to show as well.
  await expect.poll(() => outline(elsewhere)).toEqual(order);
  await expect(invitation(elsewhere)).toHaveCount(0);
  await elsewhere.context().close();
});

test("the next person on the same browser sees nothing of the import before them, here or on People", async ({ page }) => {
  test.setTimeout(120_000);
  const films = await addFilms(976_040, 4, "Someone else’s film");
  await join(page, "esme@example.com", "/import");
  await importFilms(page, films);
  await page.goto("/profile/account");
  await expect(undo(page)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  await join(page, "fenna@example.com", "/profile");
  await expect.poll(() => outline(page)).toEqual(NEW_PERSON);
  await expect(undo(page)).toHaveCount(0);
  await expect(page.getByText("Import more")).toHaveCount(0);
  await expect(page.getByText("Someone else’s film")).toHaveCount(0);
  await page.goto("/profile/account");
  await expect.poll(() => outline(page)).toEqual(["Favourites", ...ACCOUNT]);
  await expect(undo(page)).toHaveCount(0);
  await expect(page.getByText("Import more")).toHaveCount(0);

  // Where other people are shown, nothing is said about importing.
  await page.goto("/people");
  await expect(page.getByRole("heading", { name: "People", level: 1 })).toBeVisible();
  await expect(page.locator("main").first().getByText(/import/i)).toHaveCount(0);
});

test("double bills are laid out like the double bill of the day, with edit and delete on each, and a phone shows one until asked", async ({ page }) => {
  const [first, second, third, fourth] = await addFilms(976_060, 4, "Paired film");
  // The fourth film has no running time in our copy, so the profile finds none when it asks.
  await sql`update films set runtime = null where tmdb_id = ${fourth.tmdbId}`;
  await join(page, "greer@example.com", `/films/tmdb-${first.tmdbId}`);
  // The first film is in her log, so its director could be named. This copy has no credits, so only the year is.
  await logThisFilm(page);
  await sql`update films set runtime = 100 where tmdb_id = ${second.tmdbId}`;
  // Two bills in her account, as if she had programmed them before.
  const greer = await idOf("greer");
  const bills: [MadeUpFilm, MadeUpFilm, string][] = [
    [first, second, "Same director, same summer."],
    [third, fourth, "Two endings at one station."],
  ];
  for (const [position, [plays, with_, line]] of bills.entries()) {
    await sql`
      insert into double_bills (user_id, id, first_film_id, second_film_id, line, position)
      select ${greer}, gen_random_uuid(), a.id, b.id, ${line}, ${position} from films a, films b where a.tmdb_id = ${plays.tmdbId} and b.tmdb_id = ${with_.tmdbId}`;
  }
  // The profile asks once for what a film lacks: here the fourth film's running time, and every director.
  const details = page.waitForResponse((response) => response.url().includes("/api/v1/films/details") && response.ok());
  await page.goto("/profile");

  const section = page.getByRole("region", { name: "Double bills" });
  const bill = section.getByRole("listitem", { name: "Paired film 1 and Paired film 2" });
  // The line, each title with its year, and the two running times added up. No label from the Films page.
  await expect(bill.getByText("Same director, same summer.")).toBeVisible();
  await expect(bill.getByRole("term")).toHaveText(["Paired film 1", "Paired film 2"]);
  await expect(bill.getByRole("definition")).toHaveText(["1960", "1961"]);
  await expect(bill.getByText("3h 15m")).toBeVisible();
  await expect(bill.getByRole("link", { name: "Paired film 1 (1960)" })).toBeVisible();
  await expect(page.getByText("Double bill of the day")).toHaveCount(0);
  // The line is set in the reading face, large, exactly as the Films page sets its own.
  const line = await bill.getByText("Same director, same summer.").evaluate((el) => ({ size: getComputedStyle(el).fontSize, face: getComputedStyle(el).fontFamily }));
  expect(line.size).toBe("30px");
  expect(line.face).not.toBe(await section.getByRole("heading", { name: "Double bills" }).evaluate((el) => getComputedStyle(el).fontFamily));
  // A running time is only said when both are known, and it is never "0m". The profile asked, and was told there is none.
  const other = section.getByRole("listitem", { name: "Paired film 3 and Paired film 4" });
  await expect(other.getByText("Two endings at one station.")).toBeVisible();
  await details;
  await expect(other.getByText(/\d+m/)).toHaveCount(0);

  // Each has its controls, and the section has the way to programme another.
  await expect(section.getByRole("button", { name: "Programme a double bill" })).toBeVisible();
  await bill.getByRole("button", { name: "Edit the double bill of Paired film 1 and Paired film 2" }).click();
  await expect(page.getByRole("dialog", { name: "Edit double bill" })).toBeVisible();
  await page.getByRole("dialog", { name: "Edit double bill" }).getByRole("button", { name: "Cancel" }).click();

  // A phone shows one, and the rest when asked.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(bill).toBeVisible();
  await expect(other).toBeHidden();
  await section.getByRole("button", { name: "Show all 2" }).click();
  await expect(other).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });

  // "Delete" asks once, and "Cancel" keeps the bill.
  const deleteIt = other.getByRole("button", { name: "Delete the double bill of Paired film 3 and Paired film 4" });
  await deleteIt.click();
  await expect(other.getByText("Delete it?")).toBeVisible();
  await other.getByRole("button", { name: "Cancel" }).click();
  await expect(other).toBeVisible();
  await deleteIt.click();
  await deleteIt.click();
  await expect(other).toHaveCount(0);
  await expect(bill).toBeVisible();
  // The account has the one that is left, and this browser keeps none.
  await expect.poll(async () => (await sql`select line from double_bills where user_id = ${greer}`).map((one) => one.line)).toEqual(["Same director, same summer."]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("double-bills:v1")))).toEqual([]);
});

test("a double bill made from films found by search names each director and adds up the running times, asks once, and keeps them", async ({ page }) => {
  // Films our database has, as if somebody had opened each before: this copy of the site cannot reach TMDB.
  const [sunset, mulholland] = await addFilms(976_080, 2, "Searched film");
  await sql`update films set runtime = 110 where tmdb_id = ${sunset.tmdbId}`;
  await sql`update films set runtime = 147 where tmdb_id = ${mulholland.tmdbId}`;
  const directors = [[sunset, 0, "Billy Wilder"], [mulholland, 0, "Ana Reyes"], [mulholland, 1, "Jun Sato"]] as const;
  for (const [film, position, name] of directors) {
    await sql`insert into people_credits (film_id, role, position, name) select id, 'director', ${position}, ${name} from films where tmdb_id = ${film.tmdbId}`;
  }
  // The search is answered here, as a search of TMDB answers: an id of "tmdb-" and a number, no director, no running time.
  await page.route("**/api/v1/films?**", (route) =>
    route.fulfill({ json: { films: [sunset, mulholland].map((film) => ({ id: `tmdb-${film.tmdbId}`, title: film.title, year: film.year, director: "", tmdbId: film.tmdbId })), more: false } }),
  );
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/films/details")) asked.push(new URL(request.url()).searchParams.get("ids") ?? "");
  });

  await join(page, "ottoline_bills@example.com", "/profile");
  const section = page.getByRole("region", { name: "Double bills" });
  await section.getByRole("button", { name: "Programme a double bill" }).click();
  const window = page.getByRole("dialog", { name: "Programme a double bill" });
  await window.getByRole("button", { name: "Searched film 1, 1960" }).click();
  await window.getByRole("button", { name: "Searched film 2, 1961" }).click();
  await window.getByRole("textbox", { name: "What links them?" }).fill("Two roads into the same town.");
  await window.getByRole("button", { name: "Add double bill" }).click();

  // Each director with the year, two directors as a film's page names them, and the two running times added up.
  const bill = section.getByRole("listitem", { name: "Searched film 1 and Searched film 2" });
  await expect(bill.getByRole("definition")).toHaveText(["Billy Wilder, 1960", "Ana Reyes and Jun Sato, 1961"]);
  await expect(bill.getByText("4h 17m")).toBeVisible();
  // One request, for both films.
  expect(asked).toEqual([`${sunset.tmdbId},${mulholland.tmdbId}`]);

  // The bill is in her account, which names each film's director and running time, so the next visit shows them
  // and asks for nothing.
  await expect.poll(async () => (await sql`select line from double_bills where user_id = ${await idOf("ottoline_bills")}`).map((one) => one.line)).toEqual(["Two roads into the same town."]);
  await page.reload();
  await expect(bill.getByRole("definition")).toHaveText(["Billy Wilder, 1960", "Ana Reyes and Jun Sato, 1961"]);
  await expect(bill.getByText("4h 17m")).toBeVisible();
  // The edit window keeps them too: turning the bill around moves each film with its details.
  await bill.getByRole("button", { name: /^Edit the double bill/ }).click();
  const edit = page.getByRole("dialog", { name: "Edit double bill" });
  await edit.getByRole("button", { name: "Swap the order" }).click();
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  const turned = section.getByRole("listitem", { name: "Searched film 2 and Searched film 1" });
  await expect(turned.getByRole("definition")).toHaveText(["Ana Reyes and Jun Sato, 1961", "Billy Wilder, 1960"]);
  await expect(turned.getByText("4h 17m")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toHaveLength(1);
});
