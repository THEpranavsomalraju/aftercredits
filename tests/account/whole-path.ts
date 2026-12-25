import { randomInt } from "node:crypto";
import { expect, test as base, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";

// What the whole-path tests share (#274): tests/account/whole-path-*.spec.ts. Each of those files walks one path a
// new person takes, from the first page to the last, in a real browser on the temporary database. See
// playwright.account.config.ts.
//
// EVERY RUN OF A TEST IS ITS OWN PEOPLE AND ITS OWN FILMS, AND TAKES THEM AWAY AGAIN.
// - People. A username ends in six letters drawn for that run ("wp_ada_k3x9qz"), so the same test can run twice
//   at once, or ten times in a row on one database (REPEAT=10, see CONTRIBUTING.md).
// - Films. A run takes a block of a hundred TMDB ids of its own between 990,001,000 and 998,999,999. No other
//   file of tests uses a TMDB id of nine digits. The few films that have to sit under an id the site fixes (the
//   rows kept by hand in lib/config.ts, and the films the made-up TMDB knows) are shared: see `shared` below.
// - The network address. Sign-ins are limited by address, so a run signs in from one of its own in 198.51.100.0/24,
//   which no other file of tests uses.
// - Afterwards. When the test ends, passed or failed, its people and films are deleted, and the test fails if a
//   row that points at one of them is left. The one thing left is in `rate_limits`: counts under a keyed hash,
//   which cannot be traced back to an address by design, and which expire by themselves.

export type Person = { username: string; email: string; name: string; password: string };
export type Film = { tmdb_id: number; title: string; year: number };

/** A film's page. */
export const filmPath = (film: Pick<Film, "tmdb_id">) => `/films/tmdb-${film.tmdb_id}`;

type Sql = ReturnType<typeof postgres>;

/** The first id of the blocks, and how many blocks there are. */
const FIRST_TMDB_ID = 990_001_000;
const BLOCKS = 89_989;
const BLOCK_SIZE = 100;

const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
const drawTag = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

export class Walk {
  /** Six letters that are this run's alone. */
  readonly tag = drawTag();
  /** The address this run's browsers ask from. */
  readonly address = `198.51.100.${randomInt(1, 255)}`;
  private readonly firstId = FIRST_TMDB_ID + randomInt(BLOCKS) * BLOCK_SIZE;
  private idsTaken = 0;
  private readonly people: Person[] = [];
  private readonly filmIds: number[] = [];
  private readonly contexts: BrowserContext[] = [];
  private readonly releases: (() => Promise<void>)[] = [];

  constructor(
    readonly sql: Sql,
    private readonly browser: Browser,
  ) {}

  /** A person who does not have an account yet. `role` is a short word for who they are in the test. */
  person(role: string, name: string): Person {
    const username = `wp_${role}_${this.tag}`;
    const person = { username, email: `${username}@example.com`, name, password: "made-up-password" };
    this.people.push(person);
    return person;
  }

  /** A browser of its own, with nobody signed in: another device, or another person. */
  async device(options: Parameters<Browser["newContext"]>[0] = {}): Promise<Page> {
    const context = await this.browser.newContext({ ...options, extraHTTPHeaders: { "x-real-ip": this.address } });
    this.contexts.push(context);
    return context.newPage();
  }

  /** A TMDB id nobody else has: the next of this run's block. */
  nextId(): number {
    if (this.idsTaken >= BLOCK_SIZE) throw new Error(`A run has ${BLOCK_SIZE} TMDB ids of its own, and this one asked for more.`);
    return this.firstId + this.idsTaken++;
  }

  /**
   * Puts made-up films in the database, as if somebody had opened each one before, under ids of this run's own.
   * This copy of the site has no TMDB token, so it cannot fetch a film. None has a poster: a made-up one would be
   * asked of TMDB's image server, which does not have it.
   */
  async addFilms(films: { title: string; year: number }[]): Promise<Film[]> {
    const rows = films.map((film) => ({ tmdb_id: this.nextId(), title: film.title, year: film.year, release_date: `${film.year}-05-25`, runtime: 95 }));
    this.filmIds.push(...rows.map((row) => row.tmdb_id));
    await this.sql`insert into films ${this.sql(rows)}`;
    return rows.map(({ tmdb_id, title, year }) => ({ tmdb_id, title, year }));
  }

  /** Credits one person with these films, under a TMDB person id of this run's own. Gives that id. */
  async credit(role: "director" | "cinematography", name: string, films: Film[]): Promise<number> {
    const id = this.nextId();
    await this.sql`
      insert into people_credits (film_id, role, position, name, tmdb_person_id)
      select id, ${role}, 0, ${name}, ${id} from films where tmdb_id in ${this.sql(films.map((film) => film.tmdb_id))}`;
    return id;
  }

  /**
   * Films that sit under ids the site fixes, so every run of a test shares them. `put` adds the ones that are
   * missing, and `tmdbIds` are deleted when the last run that uses them has ended.
   *
   * How two runs at once share them: each holds a shared lock in Postgres, under `key`, for as long as it runs. When
   * a run ends it lets its lock go and tries for the lock alone. It gets it only when no other run holds it, and
   * only then deletes the films. A run that starts meanwhile waits for that to finish, and puts them back.
   */
  async shared(key: number, tmdbIds: readonly number[], put: (sql: Sql) => Promise<unknown>): Promise<void> {
    const held = await this.sql.reserve();
    await held`select pg_advisory_lock_shared(${LOCK_SPACE}::int, ${key}::int)`;
    this.releases.push(async () => {
      try {
        await held`select pg_advisory_unlock_shared(${LOCK_SPACE}::int, ${key}::int)`;
        const [{ alone }] = await held<{ alone: boolean }[]>`select pg_try_advisory_lock(${LOCK_SPACE}::int, ${key}::int) as alone`;
        if (!alone) return;
        await held`delete from films where tmdb_id in ${held(tmdbIds)}`;
        await held`select pg_advisory_unlock(${LOCK_SPACE}::int, ${key}::int)`;
      } finally {
        held.release();
      }
    });
    await put(this.sql);
  }

  /** The account id of a person who has chosen their username. */
  async idOf(person: Person): Promise<string> {
    const [row] = await this.sql<{ id: string }[]>`select id from profiles where username = ${person.username}`;
    if (!row) throw new Error(`${person.username} has no profile yet`);
    return row.id;
  }

  /** Every log of a person's, as the account holds it. */
  logsOf(person: Person) {
    return this.sql<{ tmdb_id: number; rating: number | null; review: string; review_private: boolean; imported: boolean }[]>`
      select films.tmdb_id, logs.rating::float8 as rating, logs.review, logs.review_private, logs.import_id is not null as imported
      from logs join films on films.id = logs.film_id join profiles on profiles.id = logs.user_id
      where username = ${person.username} order by films.tmdb_id`;
  }

  /**
   * Puts logs straight in a person's account, as if they had rated each film on an earlier day. Only for what a
   * path starts from and does not walk: the walking is done in the browser.
   */
  async giveLogs(person: Person, films: Film[], rating = 3.5): Promise<void> {
    await this.sql`
      insert into logs (user_id, film_id, rating)
      select profiles.id, films.id, ${rating} from profiles, films
      where username = ${person.username} and tmdb_id in ${this.sql(films.map((film) => film.tmdb_id))}`;
  }

  /**
   * Stores what the review check found in a log's words as they are now, as the check itself stores it: in place of
   * what an earlier check stored for the log. This copy has no key for the model, so nothing is ever sent to it.
   * `passes` puts the words in Reviews, and a no in Thoughts.
   */
  async checkReview(person: Person, film: Film, passes: boolean): Promise<void> {
    const stored = await this.sql`
      insert into review_checks (log_id, prompt_version, model, text_hash, status,
        about_film, about_film_quote, reaction, reaction_quote, specific, specific_quote, not_watched, not_watched_quote, passes)
      select logs.id, 'made-up', 'made-up', encode(sha256(convert_to(review, 'UTF8')), 'hex'), 'checked',
        true, review, ${passes}, ${passes ? this.sql`review` : null}, ${passes}, ${passes ? this.sql`review` : null}, false, null, ${passes}
      from logs join films on films.id = logs.film_id join profiles on profiles.id = logs.user_id
      where username = ${person.username} and tmdb_id = ${film.tmdb_id} and review <> ''
      on conflict (log_id) do update set text_hash = excluded.text_hash, reaction = excluded.reaction, reaction_quote = excluded.reaction_quote,
        specific = excluded.specific, specific_quote = excluded.specific_quote, about_film_quote = excluded.about_film_quote,
        passes = excluded.passes, checked_at = now()
      returning log_id`;
    expect(stored, `a review by ${person.username} of ${film.title} to check`).toHaveLength(1);
  }

  /** Takes this run's people and films out of the database, and says what is left that points at them. */
  async leaveNothingBehind(): Promise<string[]> {
    for (const context of this.contexts) await context.close();
    const sql = this.sql;
    const usernames = this.people.map((person) => person.username);
    const people = (await sql<{ id: string }[]>`select id from profiles where username in ${sql(usernames.length > 0 ? usernames : [""])}`).map((row) => row.id);
    const ownFilms = this.filmIds.length > 0 ? this.filmIds : [0];
    const films = (await sql<{ id: string }[]>`select id from films where tmdb_id in ${sql(ownFilms)}`).map((row) => row.id);

    if (people.length > 0) {
      // A report outlives the person who made it, and points at what it is about by an id with no rule on it.
      const theirLogs = sql`select id from logs where user_id in ${sql(people)}`;
      await sql`delete from reports where reporter_id in ${sql(people)} or target_id in ${sql(people)} or target_id in (${theirLogs})`;
      // Everything else of a person's goes with their login, as it does when they delete their account.
      await sql`delete from auth.users where id in ${sql(people)}`;
    }
    for (const release of this.releases) await release();
    await sql`delete from films where tmdb_id in ${sql(ownFilms)}`;

    // Every column of the site's tables that holds an id, asked whether it still holds one of these.
    const ids = [...people, ...films];
    if (ids.length === 0) return [];
    const columns = await sql<{ table_name: string; column_name: string }[]>`
      select table_name, column_name from information_schema.columns
      where table_schema = 'public' and data_type = 'uuid' and table_name <> 'goose_db_version'`;
    const left: string[] = [];
    for (const { table_name, column_name } of columns) {
      const [{ rows }] = await sql<{ rows: number }[]>`select count(*)::int as rows from ${sql(table_name)} where ${sql(column_name)} in ${sql(ids)}`;
      if (rows > 0) left.push(`${rows} in ${table_name}.${column_name}`);
    }
    return left;
  }
}

/** The first number of the pair every lock of these tests is taken under, so no lock of the site's own is ever met. */
const LOCK_SPACE = 274;

export const test = base.extend<{ walk: Walk }, { sql: Sql }>({
  sql: [
    async ({}, give) => {
      const sql = postgres(process.env.TEST_DATABASE_URL!);
      await give(sql);
      await sql.end();
    },
    { scope: "worker" },
  ],
  walk: async ({ sql, browser }, give) => {
    const walk = new Walk(sql, browser);
    await give(walk);
    expect(await walk.leaveNothingBehind(), "rows left in the database that point at this test's people or films").toEqual([]);
  },
});

export { expect };

/** The page once it has arrived: not the gray boxes that hold its place. */
export const drawn = (page: Page) => page.locator("main:not([aria-busy])");

/**
 * Creates an account the way a new person does: "Create account" on the join page, an email and a password, then
 * a username and a name on the welcome step. `from` is the page they were on their way to, which is where they land.
 */
export async function createAccount(page: Page, person: Person, from = "/"): Promise<void> {
  // A signed-out "/" is the first visitor's page, so Home is reached from the join page. Any other page sends
  // a signed-out person to the join page itself, and remembers where they were going.
  await page.goto(from === "/" ? "/join" : from);
  await page.getByRole("button", { name: "Create account" }).click();
  await fillInNewAccount(page, person);
  await expect(page).toHaveURL(from);
}

/** The join page's form, already on "Create account", and the welcome step after it. */
export async function fillInNewAccount(page: Page, person: Person): Promise<void> {
  // The form now says "At least 8 characters.", and its one main button creates the account.
  await expect(page.getByText(/^At least \d+ characters\.$/)).toBeVisible();
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Password").fill(person.password);
  await page.getByRole("main").getByRole("button", { name: "Create account" }).first().click();
  await expect(page.getByRole("heading", { name: "Choose your name" })).toBeVisible();
  await page.getByLabel("Username").fill(person.username);
  await page.getByLabel("Name", { exact: true }).fill(person.name);
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Signs in a person who has an account, on the join page a signed-out visit to `path` leads to. */
export async function signIn(page: Page, person: Person, path: string, password = person.password): Promise<void> {
  await page.goto(path);
  await page.getByLabel("Email").fill(person.email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

/** Signs out from the Account screen. */
export async function signOut(page: Page): Promise<void> {
  await page.goto("/profile/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/join/);
}

/**
 * Logs the film whose page is open, in the log window, with a rating and words if there are any. Leaves the window
 * on "Saved to your log", once the account has answered.
 */
export async function logThisFilm(page: Page, stars: string, review = ""): Promise<void> {
  await page.getByRole("button", { name: "Log this film" }).click();
  const window = page.getByRole("dialog");
  await window.getByRole("radio", { name: stars, exact: true }).check({ force: true });
  if (review) await window.getByLabel("Your review").fill(review);
  const saved = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/me/logs" && response.request().method() === "POST");
  await window.getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).status()).toBe(201);
  await expect(window.getByRole("heading", { name: "Saved to your log" })).toBeVisible();
}

/** Resolves with the answer to the next write whose path ends this way, or matches this pattern. Ask for it before the press that sends it. */
export const nextWrite = (page: Page, path: string | RegExp, method?: string) =>
  page.waitForResponse((response) => {
    const asked = response.request().method();
    const { pathname } = new URL(response.url());
    return (typeof path === "string" ? pathname.endsWith(path) : path.test(pathname)) && (method ? asked === method : asked !== "GET");
  });

export const homeHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Home", exact: true });
export const seenHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Seen any of these?" });
/** How many films are left before Home is made, on "Seen any of these?". */
export const toGo = (page: Page) => page.getByRole("main").getByRole("status").filter({ hasText: "to go" });
/** One of the layers of Home, by its heading. */
export const layer = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("region", { name });
/** The menu of one of the person's own logs, by its film. With two logs of one film it matches both. */
export const logMenu = (page: Page, film: Pick<Film, "title">) => page.getByRole("button", { name: new RegExp(`^More: your log of ${film.title}\\b`) });
/** Opens the log window on one of the person's own logs, from the menu given. */
export async function openEdit(page: Page, menu: Locator, film: Pick<Film, "title">): Promise<Locator> {
  await menu.click();
  await page.getByRole("menuitem", { name: "Edit log" }).click();
  const window = page.getByRole("dialog", { name: `Edit your log of ${film.title}` });
  await expect(window).toBeVisible();
  return window;
}
/** Deletes one of the person's own logs from the menu given, and waits for the account to say it is gone. */
export async function deleteLog(page: Page, menu: Locator): Promise<void> {
  await menu.click();
  await page.getByRole("menuitem", { name: "Delete log" }).click();
  const window = page.getByRole("dialog", { name: "Delete this log?" });
  const removed = nextWrite(page, /^\/api\/v1\/me\/logs\/[0-9a-f-]+$/, "DELETE");
  await window.getByRole("button", { name: "Delete log" }).click();
  expect((await removed).status()).toBe(200);
}
/** The answer to the next change of one log. Ask for it before the press that sends it. */
export const nextChange = (page: Page) => nextWrite(page, /^\/api\/v1\/me\/logs\/[0-9a-f-]+$/, "PATCH");
export const filmTab = (page: Page, name: RegExp) => page.getByRole("tablist", { name: "Film sections" }).getByRole("tab", { name });
export const filmPanel = (page: Page, name: "Reviews" | "Thoughts") => page.getByRole("tabpanel", { name });
