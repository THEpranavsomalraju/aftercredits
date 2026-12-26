import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";
import { CARD_MIN_FILMS, PERSONAL_LAYER_MIN_FILMS, PERSONAL_LIKED_MIN_RATING, SEEN_CANON } from "../../lib/config";
import { DOUBLE_BILLS } from "../../lib/films/programme-pools";

// Home once a person has logged films (#345): the layers drawn from their own log. See playwright.account.config.ts.
// Every test uses people of its own, because they share one database. Every person and film is made up.
//
// This copy of the site has no TMDB token on GitHub, so every layer here is drawn from films the tests put in the
// database: a made-up director's films, a run of years, a country's films, the canon kept by hand and a double
// bill kept by hand.
// On a laptop whose .env.local has a token the same layers are there with TMDB's films in some of them, so the
// tests ask for the headings, the lines and the made-up director's films, which TMDB cannot know.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
const ADDRESS = { "x-real-ip": "203.0.113.145" };
test.use({ extraHTTPHeaders: ADDRESS });

/** A director TMDB has nobody for, so her films are only ever the ones put in the database here. */
const DIRECTOR = { id: 999_999_901, name: "Odile Marchetti" };
/** Her films: the first is the one a person rates, and the rest are what the layer puts forward. */
const HERS = ["Glass Harbour", "The Quiet Ferry", "Orchard Road", "A Winter Signal", "Salt Lamp"].map((title, index) => ({ tmdb_id: 945_001 + index, title, year: 2010 + index }));
/** Films from two years next to each other, with nobody credited. The first four are logged, and the rest are what "the years" puts forward. */
const OF_THE_YEARS = ["Tin Roof", "Low Water", "Night Bus North", "Paper Kites", "The Long Table", "Second Platform", "Ash Wednesday Road", "Small Hours"].map((title, index) => ({ tmdb_id: 945_101 + index, title, year: 2001 + (index % 2) }));
/** The four films of the years that are logged are from South Korea, and so are these, which “From South Korea” puts forward. */
const KOREA = ["South Korea"];
const FROM_KOREA = ["Quiet Tide", "The Persimmon Tree", "Ninth Floor", "A Good Umbrella"].map((title, index) => ({ tmdb_id: 945_401 + index, title, year: 1996 + index * 7 }));
/** Made by South Korea with the United States, which counts for the United States, and one listed under France first: neither is put forward. */
const NOT_KOREA = [{ tmdb_id: 945_411, title: "Two Flags", year: 2015, countries: ["South Korea", "United States"] }, { tmdb_id: 945_412, title: "Second Billing", year: 2016, countries: ["France", "South Korea"] }];
/** Animated, from South Korea and from the years. Nobody in these tests logs an animated film, so neither row may put one forward. */
const ANIMATED = [{ tmdb_id: 945_421, title: "The Paper Fox", year: 2020, countries: KOREA }, { tmdb_id: 945_422, title: "Ink and Tide", year: 2001, countries: ["Canada"] }];
/** Films with nothing in common, to make up a log of ten. */
const OTHERS = ["Lantern Hill", "Dry Season", "The Understudy", "Cold Harbour Lane", "Half Light", "A Borrowed Coat", "Signal Box", "The Night Clerk", "Field Notes", "Stone Fruit"].map(
  (title, index) => ({ tmdb_id: 945_201 + index, title, year: 1990 + index * 3 }),
);
/** Saved to watch later. */
const WANTED = ["Open Water", "The Glasshouse", "Slow Train"].map((title, index) => ({ tmdb_id: 945_301 + index, title, year: 1985 + index }));
/** Films of "The usual canon", under ids no other file of tests uses: two for a person to rate, and four older than anything they log. */
const CANON_TO_RATE = [{ tmdb_id: SEEN_CANON[8], title: "Harbour Master", year: 1950 }, { tmdb_id: SEEN_CANON[9], title: "The Rain Year", year: 1955 }];
const CANON_OLDER = ["First Reel", "The Silent Street", "Gaslight Row", "An Early Train"].map((title, index) => ({ tmdb_id: SEEN_CANON[10 + index], title, year: 1921 + index }));
/** A double bill kept by hand, whose films are not in the canon. */
const BILL = DOUBLE_BILLS.find((bill) => bill.films[0].id === 11878)!;
const BILL_FILMS = [{ tmdb_id: BILL.films[0].id, title: "The Bodyguard’s Town", year: BILL.films[0].year }, { tmdb_id: BILL.films[1].id, title: "A Stranger Rides In", year: BILL.films[1].year }];

// "No reason twice" (#356): a director, and two cinematographers, with films of their own. Brandt directed North
// Pier and the seen half of a second double bill. Reiner shot North Pier and nothing else the person logs. Okafor
// shot Grey Heron.
const BRANDT = { id: 999_999_902, name: "Ilse Brandt" };
const REINER = { id: 999_999_903, name: "Tomas Reiner" };
const OKAFOR = { id: 999_999_904, name: "Mina Okafor" };
const NORTH_PIER = { tmdb_id: 945_501, title: "North Pier", year: 2008 };
const GREY_HERON = { tmdb_id: 945_502, title: "Grey Heron", year: 2014 };
const BY_BRANDT = ["The Lock Keeper", "Ember Days", "A Plain Road", "Thaw"].map((title, index) => ({ tmdb_id: 945_511 + index, title, year: 2009 + index * 2 }));
const SHOT_BY_REINER = ["Blue Hour Ferry", "The Tally Man", "Wet Slate"].map((title, index) => ({ tmdb_id: 945_521 + index, title, year: 2003 + index }));
const SHOT_BY_OKAFOR = ["Harvest Moon Lane", "Tin Whistle", "The Far Field"].map((title, index) => ({ tmdb_id: 945_531 + index, title, year: 2016 + index }));
const SECOND_BILL = DOUBLE_BILLS.find((bill) => bill.films[0].id === 301)!;
const SECOND_BILL_FILMS = [{ tmdb_id: SECOND_BILL.films[0].id, title: "The Sheriff Waits", year: SECOND_BILL.films[0].year }, { tmdb_id: SECOND_BILL.films[1].id, title: "The Station Holds", year: SECOND_BILL.films[1].year }];

test.beforeAll(async () => {
  // None has a poster: a made-up one would be asked of TMDB's image server, which does not have it.
  const all = [...HERS, ...OF_THE_YEARS, ...OTHERS, ...WANTED, ...CANON_TO_RATE, ...CANON_OLDER, ...BILL_FILMS, ...FROM_KOREA, NORTH_PIER, GREY_HERON, ...BY_BRANDT, ...SHOT_BY_REINER, ...SHOT_BY_OKAFOR, ...SECOND_BILL_FILMS];
  await sql`insert into films ${sql(all)} on conflict (tmdb_id) do nothing`;
  await sql`insert into films ${sql([...NOT_KOREA, ...ANIMATED])} on conflict (tmdb_id) do nothing`;
  await sql`insert into film_genres (film_id, genre, position) select id, 'Animation', 0 from films where tmdb_id in ${sql(ANIMATED.map((film) => film.tmdb_id))} on conflict do nothing`;
  await sql`update films set countries = ${KOREA} where tmdb_id in ${sql([...OF_THE_YEARS.slice(0, 4), ...FROM_KOREA].map((film) => film.tmdb_id))}`;
  await sql`
    insert into people_credits (film_id, role, position, name, tmdb_person_id)
    select id, 'director', 0, ${DIRECTOR.name}, ${DIRECTOR.id} from films where tmdb_id in ${sql(HERS.map((film) => film.tmdb_id))}
    on conflict do nothing`;
  const credit = (role: string, person: { id: number; name: string }, films: { tmdb_id: number }[]) => sql`
    insert into people_credits (film_id, role, position, name, tmdb_person_id)
    select id, ${role}, 0, ${person.name}, ${person.id} from films where tmdb_id in ${sql(films.map((film) => film.tmdb_id))}
    on conflict do nothing`;
  await credit("director", BRANDT, [NORTH_PIER, SECOND_BILL_FILMS[0], ...BY_BRANDT]);
  await credit("cinematography", REINER, [NORTH_PIER, ...SHOT_BY_REINER]);
  await credit("cinematography", OKAFOR, [GREY_HERON, ...SHOT_BY_OKAFOR]);
});

/** Signs a new person in and gives them a username. A signed-out "/" is the first visitor's page, so Home is reached from /join. */
async function join(page: Page, username: string, path = "/") {
  await page.goto(path === "/" ? "/join" : path);
  await page.getByLabel("Email").fill(`${username}@example.com`);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
}

type Logged = { tmdb_id: number; rating?: number | null; watched_on?: string | null; review?: string };

/** Puts logs straight in a person's account, as if they had rated each film before. */
async function giveLogs(username: string, logs: Logged[]) {
  for (const log of logs) {
    await sql`
      insert into logs (user_id, film_id, rating, watched_on, review)
      select profiles.id, films.id, ${log.rating === undefined ? 3.5 : log.rating}, ${log.watched_on ?? null}, ${log.review ?? ""}
      from profiles, films where username = ${username} and tmdb_id = ${log.tmdb_id}`;
  }
}

/** Follows a person through the route, from the person's own signed-in page, the way the Follow button does. */
async function followByRoute(page: Page, username: string): Promise<number> {
  return page.evaluate(async (name) => {
    const { person } = (await (await fetch("/api/v1/me/following")).json()) as { person: string };
    return (await fetch(`/api/v1/people/${name}/follow`, { method: "PUT", headers: { "X-Signed-In-As": person } })).status;
  }, username);
}

const seenHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Seen any of these?" });
const homeHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Home", exact: true });
const layer = (page: Page, name: string | RegExp) => page.getByRole("main").getByRole("region", { name });
const toGo = (page: Page) => page.getByRole("main").getByRole("status").filter({ hasText: "to go" });
/** The TMDB ids of every film the page links to. */
const filmsLinked = (page: Page) =>
  page.getByRole("main").locator('a[href^="/films/tmdb-"]').evaluateAll((links) => [...new Set(links.map((link) => Number(link.getAttribute("href")!.split("tmdb-")[1])))]);
const today = () => new Date().toISOString().slice(0, 10);

/** A log of eight films that the layers are drawn from. Two more, rated on the page, make CARD_MIN_FILMS. */
const EIGHT: Logged[] = [
  { tmdb_id: HERS[0].tmdb_id, rating: 5 },
  { tmdb_id: BILL_FILMS[0].tmdb_id, rating: 4.5 },
  ...OF_THE_YEARS.slice(0, 4).map((film) => ({ tmdb_id: film.tmdb_id, rating: 3 })),
  ...OTHERS.slice(0, 2).map((film) => ({ tmdb_id: film.tmdb_id, rating: 3 })),
];

/**
 * What the first test's person gives the two films of the canon. Every film of the canon these tests use is half
 * of a double bill, so both are rated under PERSONAL_LIKED_MIN_RATING: a bill whose seen half is rated low is
 * not put forward.
 */
const CANON_RATINGS = [3.5, 3];

/**
 * The double bills a log has one half of, liked: the ones Home can put forward (halfSeenBills in
 * lib/home/personal.ts). Home starts from a different one of them each day, so a test that asks for one bill's
 * line needs a log that has only that bill.
 */
function billsHalfSeen(log: Logged[]) {
  const ratings = new Map(log.map((film) => [film.tmdb_id, film.rating === undefined ? 3.5 : film.rating]));
  return DOUBLE_BILLS.filter((bill) => {
    const seen = bill.films.filter((film) => ratings.has(film.id));
    return seen.length === 1 && (ratings.get(seen[0].id) ?? 0) >= PERSONAL_LIKED_MIN_RATING;
  });
}

test("under ten films is “Seen any of these?” with what is left, the tenth rating gives the new home, and every layer says what in the log it is from", async ({ page }) => {
  expect(CARD_MIN_FILMS).toBe(EIGHT.length + CANON_TO_RATE.length);
  // One half-seen double bill and no other, so the bill on the page is the same whatever the day.
  expect(billsHalfSeen([...EIGHT, ...CANON_TO_RATE.map((film, at) => ({ tmdb_id: film.tmdb_id, rating: CANON_RATINGS[at] }))])).toEqual([BILL]);
  await join(page, "home_rater");
  await expect(seenHeading(page)).toBeVisible();
  // What the films are for, said up front, with the import in the same line and the card second.
  await expect(page.getByText(`Rate ${CARD_MIN_FILMS} films or import your history, and Home is made from them.`)).toBeVisible();
  await expect(page.getByRole("link", { name: "import your history" })).toHaveAttribute("href", "/import");
  await expect(toGo(page)).toHaveText(`${CARD_MIN_FILMS} to go`);
  await expect(page.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toBeVisible();

  const [{ id: person }] = await sql<{ id: string }[]>`select id from profiles where username = 'home_rater'`;
  await giveLogs("home_rater", EIGHT);
  await sql`insert into saved_films (user_id, film_id) select ${person}, id from films where tmdb_id in ${sql(WANTED.map((film) => film.tmdb_id))}`;
  await page.reload();
  await expect(seenHeading(page)).toBeVisible();
  await expect(toGo(page)).toHaveText("2 to go");

  // The count follows each rating as it is saved.
  const canon = page.getByRole("region", { name: "The usual canon" });
  const rate = async (film: { title: string; year: number }, stars: string) => {
    await canon.getByRole("button", { name: `Rate ${film.title} (${film.year})` }).hover();
    await canon.getByRole("group", { name: `Your rating of ${film.title} (${film.year})` }).getByRole("radio", { name: stars, exact: true }).check({ force: true });
  };
  await rate(CANON_TO_RATE[0], `${CANON_RATINGS[0]} stars`);
  await expect(toGo(page)).toHaveText("1 to go");
  await expect(seenHeading(page)).toBeVisible();

  // The tenth: the page gives way to the person's own home, at the same address.
  await rate(CANON_TO_RATE[1], `${CANON_RATINGS[1]} stars`);
  await expect(homeHeading(page)).toBeAttached();
  await expect(seenHeading(page)).toHaveCount(0);
  await expect(page).toHaveURL("/");
  expect(await sql`select count(*)::int as logs from logs where user_id = ${person}`).toEqual([{ logs: CARD_MIN_FILMS }]);

  // Want to watch, with how many.
  const want = layer(page, "Want to watch");
  await expect(want.getByText("3 films", { exact: true })).toBeVisible();
  for (const film of WANTED) await expect(want.getByRole("link", { name: `${film.title} (${film.year})` })).toBeVisible();

  // More from a director: the line names the film in the log it is drawn from, and that film is not put forward.
  const hers = layer(page, `More from ${DIRECTOR.name}`);
  await expect(hers.getByText(`You gave ${HERS[0].title} five stars.`)).toBeVisible();
  for (const film of HERS.slice(1)) await expect(hers.getByRole("link", { name: `${film.title} (${film.year})` })).toBeVisible();
  await expect(hers.getByRole("link", { name: new RegExp(HERS[0].title) })).toHaveCount(0);

  // A double bill half seen: the line kept by hand, and the rating of the half that is in the log.
  const bill = layer(page, "A double bill you’ve half seen");
  await expect(bill.getByText(BILL.line)).toBeVisible();
  await expect(bill.getByText("You gave it")).toBeVisible();
  await expect(bill.getByRole("img", { name: "4.5 out of 5" })).toBeVisible();

  // The years watched most: counted from the log.
  const years = layer(page, "2001 to 2002");
  await expect(years.getByText("Four of your ten films are from these two years.")).toBeVisible();
  expect(await years.getByRole("listitem").count()).toBeGreaterThanOrEqual(PERSONAL_LAYER_MIN_FILMS);
  // None of their four films of these years is animated, so no animated film is put forward.
  await expect(years.getByRole("link", { name: new RegExp(ANIMATED[1].title) })).toHaveCount(0);

  // The country the log leans to: the four films of the years are from South Korea, counted from the log.
  const country = layer(page, "From South Korea");
  await expect(country.getByText("Four of your ten films are from South Korea.")).toBeVisible();
  expect(await country.getByRole("listitem").count()).toBeGreaterThanOrEqual(PERSONAL_LAYER_MIN_FILMS);
  // Never a film the United States made too, or one that lists another country first.
  for (const film of NOT_KOREA) await expect(country.getByRole("link", { name: new RegExp(film.title) })).toHaveCount(0);
  // Nor an animated one: none of their four films from South Korea is animated.
  await expect(country.getByRole("link", { name: new RegExp(ANIMATED[0].title) })).toHaveCount(0);

  // Older than the log: the oldest film logged is one of the two rated a moment ago.
  const older = layer(page, "Older than your log");
  await expect(older.getByText(`Nothing you’ve logged is from before ${CANON_TO_RATE[0].year}.`)).toBeVisible();
  expect(await older.getByRole("listitem").count()).toBeGreaterThanOrEqual(PERSONAL_LAYER_MIN_FILMS);

  // The layers keep their order.
  const headings = await page.getByRole("main").getByRole("heading", { level: 2 }).allTextContents();
  const order = ["Want to watch", `More from ${DIRECTOR.name}`, "A double bill you’ve half seen", "2001 to 2002", "From South Korea", "Older than your log"];
  expect(headings.filter((heading) => order.includes(heading))).toEqual(order);

  // A film in the log is never put forward. The one exception is drawn as seen: the half of the double bill they rated.
  const loggedIds = [...EIGHT.map((log) => log.tmdb_id), ...CANON_TO_RATE.map((film) => film.tmdb_id)];
  const linked = await filmsLinked(page);
  expect(linked.filter((id) => loggedIds.includes(id))).toEqual([BILL_FILMS[0].tmdb_id]);
  // And a film is on the page once: no layer under the carousel repeats another's.
  const inLayers = await page.getByRole("main").locator('section a[href^="/films/tmdb-"][aria-label]').evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(new Set(inLayers).size).toBe(inLayers.length);

  // No reason is given twice: every line beside a layer is said once.
  const lines = await page.getByRole("main").locator("section p").filter({ hasText: /^(You gave|You’ve logged|Nothing you’ve logged|\w+ of your|All \w+ of your)/ }).allTextContents();
  expect(lines.length).toBeGreaterThanOrEqual(4);
  expect(new Set(lines).size).toBe(lines.length);

  // No score of any kind, nothing made up, one quiet way back, and the line about following.
  await expect(page.getByRole("main").getByText(/Everyone|Your taste|% match|Loved by|Mara Quill/)).toHaveCount(0);
  await expect(page.getByRole("main").getByText("Once you follow someone, what they watch is here too.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Find people" })).toHaveAttribute("href", "/people");
  await expect(layer(page, "Watched by people you follow")).toHaveCount(0);

  // The page is the same on a second visit the same day.
  const first = await page.getByRole("main").locator('section a[href^="/films/tmdb-"][aria-label]').evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  await page.reload();
  await expect(hers).toBeVisible();
  expect(await page.getByRole("main").locator('section a[href^="/films/tmdb-"][aria-label]').evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(first);

  await page.getByRole("main").getByRole("link", { name: "Seen any of these?" }).click();
  await expect(page).toHaveURL("/seen");
  await expect(seenHeading(page)).toBeVisible();
});

test("the ninth and tenth films rated one straight after the other: Home waits for the tenth to be in the account, and then arrives", async ({ page }) => {
  await join(page, "home_two_at_once");
  await giveLogs("home_two_at_once", EIGHT);
  await page.reload();
  await expect(toGo(page)).toHaveText("2 to go");

  // Every write to the account is held here until the test lets it go, so the order of things is the test's own.
  const held: (() => void)[] = [];
  await page.route("**/api/v1/me/logs/batch", async (route) => {
    await new Promise<void>((letGo) => held.push(letGo));
    await route.continue();
  });
  // Each time the page asks the server for Home again. A link's own early fetch of the page is not one.
  const askedAgain: string[] = [];
  page.on("request", (request) => {
    const headers = request.headers();
    if (new URL(request.url()).pathname === "/" && request.method() === "GET" && headers.rsc && !Object.keys(headers).some((name) => name.includes("prefetch"))) askedAgain.push(request.url());
  });
  const saved = async () => (await sql<{ logs: number }[]>`select count(*)::int as logs from logs join profiles on profiles.id = logs.user_id where username = 'home_two_at_once'`)[0].logs;

  const canon = page.getByRole("region", { name: "The usual canon" });
  const rate = async (film: { title: string; year: number }, stars: string) => {
    await canon.getByRole("button", { name: `Rate ${film.title} (${film.year})` }).hover();
    await canon.getByRole("group", { name: `Your rating of ${film.title} (${film.year})` }).getByRole("radio", { name: stars, exact: true }).check({ force: true });
  };

  // Both are rated before the server has answered for either. The count on screen follows the presses.
  await rate(CANON_TO_RATE[0], "4 stars");
  await expect(toGo(page)).toHaveText("1 to go");
  await rate(CANON_TO_RATE[1], "3 stars");
  await expect(toGo(page)).toHaveText("0 to go");
  await expect.poll(() => held.length).toBe(1);
  expect(await saved()).toBe(EIGHT.length);

  // The ninth is saved, and the row that goes with it is asked for and answered. The tenth is sent, and held.
  const ninthSaved = page.waitForResponse((response) => response.url().endsWith("/api/v1/me/logs/batch"));
  const rowAnswered = page.waitForResponse((response) => response.request().method() === "POST" && Boolean(response.request().headers()["next-action"]));
  held[0]();
  await ninthSaved;
  await rowAnswered;
  await expect.poll(() => held.length).toBe(2);
  // One more question to the server and its answer, so anything the page meant to ask on the ninth has been asked.
  expect(await page.evaluate(async () => (await fetch("/api/v1/me/following")).status)).toBe(200);
  expect(await saved()).toBe(EIGHT.length + 1);

  // The account holds nine, so the server would answer with this page again. It has not been asked.
  expect(askedAgain).toEqual([]);
  await expect(seenHeading(page)).toBeVisible();

  // The tenth is saved, and only now is the server asked. Home arrives, at the same address.
  held[1]();
  await expect(homeHeading(page)).toBeAttached();
  await expect(seenHeading(page)).toHaveCount(0);
  await expect(page).toHaveURL("/");
  expect(await saved()).toBe(CARD_MIN_FILMS);
  expect(askedAgain).toHaveLength(1);
});

test("following someone adds what they watched and what they wrote under the carousel, and reviews written lately come last", async ({ page, browser }) => {
  // Two other people: one the reader follows, and one they do not.
  for (const username of ["home_followed", "home_stranger"]) {
    const other = await (await browser.newContext({ extraHTTPHeaders: ADDRESS })).newPage();
    await join(other, username, "/people");
    await other.context().close();
  }
  await giveLogs("home_followed", [{ tmdb_id: OTHERS[8].tmdb_id, rating: 4.5, watched_on: today(), review: "The second half is the one I would keep." }]);
  await giveLogs("home_stranger", [{ tmdb_id: OTHERS[9].tmdb_id, rating: 4, watched_on: today(), review: "It knows what it is, and it stops when it is done." }]);

  await join(page, "home_follower", "/profile");
  await giveLogs("home_follower", [...EIGHT, { tmdb_id: OTHERS[4].tmdb_id, rating: 3, watched_on: today(), review: "My own, which my home page leaves out." }, { tmdb_id: OTHERS[5].tmdb_id }]);

  // Following nobody: the page is theirs already, with the line about following and what a stranger wrote lately.
  await page.goto("/");
  await expect(homeHeading(page)).toBeAttached();
  await expect(layer(page, `More from ${DIRECTOR.name}`)).toBeVisible();
  await expect(page.getByRole("main").getByText("Once you follow someone, what they watch is here too.")).toBeVisible();
  await expect(layer(page, "Watched by people you follow")).toHaveCount(0);
  await expect(layer(page, "What they wrote")).toHaveCount(0);
  const lately = layer(page, "Written lately");
  await expect(lately.getByText("across Halation")).toBeVisible();
  await expect(lately.getByText("It knows what it is, and it stops when it is done.")).toBeVisible();
  await expect(lately.getByText("The second half is the one I would keep.")).toBeVisible();
  await expect(page.getByRole("main").getByText("My own, which my home page leaves out.")).toHaveCount(0);

  // After a follow the same page has two more layers, first under the carousel.
  expect(await followByRoute(page, "home_followed")).toBe(201);
  await page.goto("/");
  const watched = layer(page, "Watched by people you follow");
  await expect(watched.getByRole("link", { name: `${OTHERS[8].title} (${OTHERS[8].year})` })).toBeVisible();
  await expect(watched.getByRole("link", { name: "Someone" })).toHaveAttribute("href", "/@home_followed");
  await expect(watched.getByRole("img", { name: "4.5 out of 5" })).toBeVisible();
  await expect(watched.getByRole("link", { name: "Everything they logged" })).toHaveAttribute("href", "/people");
  const wrote = layer(page, "What they wrote");
  await expect(wrote.getByText("The second half is the one I would keep.")).toBeVisible();
  await expect(wrote.getByRole("link", { name: "Read review" })).toBeVisible();

  const headings = await page.getByRole("main").getByRole("heading", { level: 2 }).allTextContents();
  const order = ["Watched by people you follow", "What they wrote", `More from ${DIRECTOR.name}`, "Written lately"];
  expect(headings.filter((heading) => order.includes(heading))).toEqual(order);
  // A review is on the page once: what the followed person wrote is not also under "Written lately".
  await expect(page.getByRole("main").getByText("The second half is the one I would keep.")).toHaveCount(1);
  await expect(layer(page, "Written lately").getByText("It knows what it is, and it stops when it is done.")).toBeVisible();
  await expect(page.getByRole("main").getByText("Once you follow someone, what they watch is here too.")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("link", { name: "Seen any of these?" })).toHaveAttribute("href", "/seen");
});

test("a person who follows someone and has too few films keeps “Seen any of these?”, with a link to what those people watched", async ({ page, browser }) => {
  const other = await (await browser.newContext({ extraHTTPHeaders: ADDRESS })).newPage();
  await join(other, "home_seen_followed", "/people");
  await other.context().close();

  await join(page, "home_few_films", "/profile");
  await giveLogs("home_few_films", EIGHT.slice(0, 3));
  expect(await followByRoute(page, "home_seen_followed")).toBe(201);
  await page.goto("/");
  await expect(seenHeading(page)).toBeVisible();
  await expect(toGo(page)).toHaveText(`${CARD_MIN_FILMS - 3} to go`);
  await expect(page.getByRole("main").getByRole("link", { name: "What people you follow watched" })).toHaveAttribute("href", "/people");
});

test("an import of ten films or more lands on the new home", async ({ page }) => {
  const films = [...HERS.slice(0, 1), ...OF_THE_YEARS.slice(0, 3), ...OTHERS.slice(0, 8)];
  const text = JSON.stringify({
    formatVersion: 1,
    exportedAt: "2026-12-20T10:00:00.000Z",
    logs: films.map((film, index) => ({ title: film.title, year: film.year, tmdbId: film.tmdb_id, watchedOn: `2019-01-${String(index + 1).padStart(2, "0")}`, rating: index === 0 ? 5 : 3, text: "", tags: [] })),
  });

  await join(page, "home_importer");
  await expect(seenHeading(page)).toBeVisible();
  await page.getByRole("link", { name: "import your history" }).click();
  await expect(page).toHaveURL("/import");
  // The page she shows, because the welcome step she came from is kept, hidden, with a file input of its own for a picture (#371).
  await page.locator("main").filter({ visible: true }).locator('input[type="file"]').setInputFiles({ name: "halation.json", mimeType: "application/json", buffer: Buffer.from(text) });
  await page.getByRole("button", { name: "Keep these films" }).click();
  await expect(page.getByText(`${films.length} films are in your log.`)).toBeVisible();

  await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL("/");
  await expect(homeHeading(page)).toBeAttached();
  await expect(seenHeading(page)).toHaveCount(0);
  await expect(layer(page, `More from ${DIRECTOR.name}`).getByText(`You gave ${HERS[0].title} five stars.`)).toBeVisible();
});

test("no film of the log is the reason for two layers: the cinematographer and the double bill a director’s line would repeat give way", async ({ page }) => {
  await join(page, "home_no_repeat", "/profile");
  await giveLogs("home_no_repeat", [
    // Brandt directed both of these, so her line names both. Reiner shot the first, and the second is half of a double bill.
    { tmdb_id: NORTH_PIER.tmdb_id, rating: 5 },
    { tmdb_id: SECOND_BILL_FILMS[0].tmdb_id, rating: 5 },
    { tmdb_id: GREY_HERON.tmdb_id, rating: 5 },
    ...OTHERS.slice(0, 7).map((film) => ({ tmdb_id: film.tmdb_id, rating: 3 })),
  ]);
  await page.goto("/");
  await expect(homeHeading(page)).toBeAttached();

  const hers = layer(page, `More from ${BRANDT.name}`);
  await expect(hers.getByText(`You gave ${NORTH_PIER.title} and ${SECOND_BILL_FILMS[0].title} five stars each.`)).toBeVisible();

  // Reiner's only film in the log is North Pier, which is named already. Okafor is named for a film of her own.
  await expect(layer(page, `Shot by ${REINER.name}`)).toHaveCount(0);
  const shot = layer(page, `Shot by ${OKAFOR.name}`);
  await expect(shot.getByText(`You gave ${GREY_HERON.title} five stars.`)).toBeVisible();
  for (const film of SHOT_BY_OKAFOR) await expect(shot.getByRole("link", { name: `${film.title} (${film.year})` })).toBeVisible();

  // The double bill's seen half is the other film her line names, so the bill is left out, and nothing stands in for it.
  await expect(layer(page, "A double bill you’ve half seen")).toHaveCount(0);
  await expect(page.getByRole("main").getByText("You gave it")).toHaveCount(0);

  // Each film of the log is named once on the page.
  for (const film of [NORTH_PIER, SECOND_BILL_FILMS[0], GREY_HERON]) await expect(page.getByRole("main").getByText(new RegExp(`You gave .*${film.title}`))).toHaveCount(1);
});
