import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// The order of a person's own profile, and where it says anything about importing (#271), with accounts and a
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
const CARD = "(you on film)";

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
 * The profile from top to bottom: every section heading, with the invitation to import, the Sign out button and
 * the Delete account button where they stand among them. A window's own heading is not part of the page's order,
 * and the "You on film" card is one part, whatever headings it has inside.
 */
function outline(page: Page): Promise<string[]> {
  // The welcome step keeps a <main> of its own on the page, so the profile's is asked for by its place.
  return page.locator("main").first().evaluate((main, [invitation, signOut, deleteAccount, card]) => {
    const parts = main.querySelectorAll('h2, section[aria-label="Import your films"], section[aria-labelledby="yof-name"], form[action="/auth/sign-out"], button');
    return [...parts].flatMap((part) => {
      if (part.closest("dialog")) return [];
      if (part.matches('section[aria-labelledby="yof-name"]')) return [card];
      if (part.closest('section[aria-labelledby="yof-name"]')) return [];
      if (part.tagName === "H2") return [(part.textContent ?? "").trim()];
      if (part.tagName === "FORM") return [signOut];
      if (part.tagName === "SECTION") return [invitation];
      return (part.textContent ?? "").trim() === "Delete account" ? [deleteAccount] : [];
    });
  }, [INVITATION, SIGN_OUT, DELETE, CARD]);
}

const profile = (page: Page) => page.locator("main").first();
const invitation = (page: Page) => page.getByRole("region", { name: "Import your films", exact: true });
/** The last section, once an import is on record. */
const importSection = (page: Page) => page.getByRole("region", { name: "Import", exact: true });
const waysToImport = (page: Page) => profile(page).locator('a[href="/import"]');
const undo = (page: Page) => page.getByRole("button", { name: "Undo this import" });

/** What every profile ends with: the settings, the download, then the two ways out, deleting last. */
const FOOT = ["Scores", "Your data", SIGN_OUT, DELETE];
const NEW_PERSON = [INVITATION, "Favourites", "Lists", "Double bills", "Your log", ...FOOT];

test("a new person's profile starts with the invitation to import, and has no heading with nothing under it", async ({ page }) => {
  await join(page, "bruna@example.com", "/profile");
  await expect.poll(() => outline(page)).toEqual(NEW_PERSON);
  // Every section that stayed is somewhere a thing is started.
  await expect(page.getByRole("region", { name: "Favourites" }).getByRole("button", { name: "Add a film" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Lists" }).getByRole("button")).toBeVisible();
  await expect(page.getByRole("region", { name: "Double bills" }).getByRole("button", { name: "Programme a double bill" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Your log" }).getByRole("button", { name: "Log a film" })).toBeVisible();

  // Under the invitation, what the profile will make of their films is two quiet lines, and neither is a heading.
  await expect(page.getByText("Your taste story appears after your first 3 films.")).toBeVisible();
  await expect(page.getByText("You on film is printed from your first 10 films.")).toBeVisible();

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
  await expect.poll(() => outline(page)).toEqual([INVITATION, "Recently watched", ...NEW_PERSON.slice(1)]);
  await expect(waysToImport(page)).toHaveCount(1);
  await expect(undo(page)).toHaveCount(0);
});

test("after an import the sections are in the owner's order, importing is only at the bottom, and deleting the account is last", async ({ page, browser }) => {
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
  const call = { film: { filmId: `tmdb-${called.tmdbId}`, tmdbId: called.tmdbId, title: called.title, year: called.year }, mine: 4, madeAt: "2026-12-01T10:00:00.000Z" };
  await page.evaluate((record) => localStorage.setItem("record:v1", record), JSON.stringify([call]));
  await importFilms(page, films);

  const order = [CARD, "Recently watched", "Favourites", "Want to watch", "Lists", "Double bills", "On the record", "Your log", "Scores", "Your data", "Import", SIGN_OUT, DELETE];
  await page.goto("/profile");
  await expect.poll(() => outline(page)).toEqual(order);
  await expect(invitation(page)).toHaveCount(0);
  await expect(importSection(page).getByRole("button", { name: "Undo this import" })).toBeVisible();
  await expect(importSection(page).getByRole("link", { name: "Import more" })).toBeVisible();
  // Nowhere else on the page.
  await expect(waysToImport(page)).toHaveCount(1);
  await expect(undo(page)).toHaveCount(1);

  // The account says so, not the browser: a browser that has never seen the import draws the same page.
  const elsewhere = await (await browser.newContext({ extraHTTPHeaders: { "x-real-ip": "203.0.113.21" } })).newPage();
  await signIn(elsewhere, "dmitri@example.com", "/profile");
  await expect(importSection(elsewhere).getByRole("link", { name: "Import more" })).toBeVisible();
  // The call was planted in the first browser only, so this one has no record to show.
  await expect.poll(() => outline(elsewhere)).toEqual(order.filter((part) => part !== "On the record"));
  await elsewhere.context().close();
});

test("the next person on the same browser sees nothing of the import before them, here or on People", async ({ page }) => {
  test.setTimeout(120_000);
  const films = await addFilms(976_040, 4, "Someone else’s film");
  await join(page, "esme@example.com", "/import");
  await importFilms(page, films);
  await page.goto("/profile");
  await expect(undo(page)).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();

  await join(page, "fenna@example.com", "/profile");
  await expect.poll(() => outline(page)).toEqual(NEW_PERSON);
  await expect(undo(page)).toHaveCount(0);
  await expect(page.getByText("Import more")).toHaveCount(0);
  await expect(page.getByText("Someone else’s film")).toHaveCount(0);

  // Where other people are shown, nothing is said about importing.
  await page.goto("/people");
  await expect(page.getByRole("heading", { name: "People", level: 1 })).toBeVisible();
  await expect(page.locator("main").first().getByText(/import/i)).toHaveCount(0);
});
