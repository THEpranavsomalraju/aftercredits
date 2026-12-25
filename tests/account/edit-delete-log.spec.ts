import type { Page } from "@playwright/test";
import { CARD_MIN_FILMS } from "../../lib/config";
import { createAccount, deleteLog, expect, filmPath, homeHeading, layer, logMenu, logThisFilm, nextChange, nextWrite, openEdit, seenHeading, test, toGo } from "./whole-path";

// Changing and deleting one log (#364), in a real browser on the temporary database. Every run is its own people
// and its own films, and takes them away again: see whole-path.ts.
//
// This copy has no key for the model, so nothing is ever sent to the review check: a check is put in the table as
// the check itself would store it (`checkReview`).

const yourLog = (page: Page) => page.getByRole("region", { name: "Your log" });
/** The person's own logs of the film whose page is open. */
const onThisFilm = (page: Page) => page.locator("section", { has: page.locator("#my-logs-on-film") });
/** The words of a review on its own screen. The log window, once it has been opened, holds them too. */
const words = (page: Page, text: string) => page.getByRole("paragraph").filter({ hasText: text });
const closeWindow = (page: Page) => page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

test("a wrong rating and date are fixed in the log window, and the log reads the new way everywhere it shows", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "The Signal Box", year: 1971 }]);
  const ada = walk.person("fixes", "Ada Lindgren");
  const ben = walk.person("reads", "Ben Okoro");
  const page = await walk.device();
  const bens = await walk.device();
  const WORDS = "The lever scene is the whole film: one hand, one decision, and no music to tell you which.";

  await createAccount(page, ada, filmPath(film));
  await logThisFilm(page, "3.5 stars", WORDS);
  await closeWindow(page);
  const [{ id }] = await walk.sql<{ id: string }[]>`select id from logs where user_id = ${await walk.idOf(ada)}`;

  await test.step("the window opens filled with what the log says", async () => {
    const window = await openEdit(page, logMenu(page, film), film);
    await expect(window.getByRole("radio", { name: "3.5 stars", exact: true })).toBeChecked();
    await expect(window.getByLabel("Your review")).toHaveValue(WORDS);
    await expect(window.getByLabel("Watched on", { exact: true })).not.toHaveValue("");

    await window.getByRole("radio", { name: "5 stars", exact: true }).check({ force: true });
    await window.getByLabel("Watched on", { exact: true }).fill("2026-11-02");
    const saved = nextChange(page);
    await window.getByRole("button", { name: "Save", exact: true }).click();
    const answer = await saved;
    expect(answer.status()).toBe(200);
    // Only what changed is sent, so the words are not read by the review check again.
    expect(answer.request().postDataJSON()).toEqual({ rating: 5, watchedOn: "2026-11-02" });
    await expect(window).toBeHidden();
    // The keyboard is back on the menu the window was opened from.
    await expect(logMenu(page, film)).toBeFocused();
  });

  await test.step("it is the same log in the account, changed", async () => {
    expect(await walk.sql`select id, rating::float8 as rating, watched_on::text as watched_on, review from logs where user_id = ${await walk.idOf(ada)}`).toEqual([
      { id, rating: 5, watched_on: "2026-11-02", review: WORDS },
    ]);
  });

  await test.step("the film's page has the new rating and day, beside her and on her review", async () => {
    const mine = onThisFilm(page);
    await expect(mine.getByRole("img", { name: "5 out of 5" })).toBeVisible();
    await expect(mine.getByRole("time")).toHaveText("2 November 2026");
    // The reviews are drawn by the server, which is asked again once the account has the change.
    await expect(page.locator("#reviews").getByRole("article").filter({ hasText: WORDS }).getByRole("img", { name: "5 out of 5" })).toBeVisible();
  });

  await test.step("so do her profile, her log and the review's own screen", async () => {
    await page.goto("/profile");
    const recent = page.getByRole("region", { name: "Recently watched" });
    await expect(recent.getByRole("img", { name: "5 out of 5" })).toBeVisible();
    await expect(recent.getByText("Nov 2")).toBeVisible();

    await page.goto("/profile/log");
    const month = yourLog(page).getByRole("region", { name: "November 2026" });
    await expect(month.getByRole("heading", { name: film.title })).toBeVisible();
    await expect(month.getByRole("img", { name: "5 out of 5" })).toBeVisible();

    await page.goto(`/reviews/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: "Your review" })).toBeVisible();
    await expect(page.getByRole("main").getByRole("img", { name: "5 out of 5" })).toBeVisible();
    await expect(page.getByText("Watched 2 November 2026")).toBeVisible();
  });

  await test.step("another person reads the new rating on the film and on her profile", async () => {
    await createAccount(bens, ben, filmPath(film));
    await expect(bens.locator("#reviews").getByRole("article").filter({ hasText: WORDS }).getByRole("img", { name: "5 out of 5" })).toBeVisible();
    await bens.goto(`/@${ada.username}`);
    await expect(bens.getByRole("region", { name: "Recently watched" }).getByRole("img", { name: "5 out of 5" })).toBeVisible();
  });

  await test.step("a save the account refuses leaves the window open with the reason, and the log as it was", async () => {
    await page.goto("/profile/log");
    const window = await openEdit(page, logMenu(page, film), film);
    await window.getByRole("radio", { name: "1 star", exact: true }).check({ force: true });
    await page.route(/\/api\/v1\/me\/logs\/[0-9a-f-]+$/, (route) => route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } }));
    await window.getByRole("button", { name: "Save", exact: true }).click();
    await expect(window.getByRole("alert")).toHaveText("The site didn’t answer. Nothing was changed. Try again.");
    await expect(window.getByRole("radio", { name: "1 star", exact: true })).toBeChecked();
    await page.unroute(/\/api\/v1\/me\/logs\/[0-9a-f-]+$/);
    await closeWindow(page);
    await expect(yourLog(page).getByRole("img", { name: "5 out of 5" })).toBeVisible();
    expect(await walk.sql`select rating::float8 as rating from logs where id = ${id}`).toEqual([{ rating: 5 }]);
  });
});

test("a rewritten review is held to the check again, and a new rating alone is not", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "Low Tide Atlas", year: 2004 }]);
  const ada = walk.person("rewrites", "Ada Lindgren");
  const page = await walk.device();
  const FIRST = "Boats. Not for me.";
  const SECOND = "The dredging scene at dawn won me over: forty minutes of mud, and I could not look away.";

  await createAccount(page, ada, filmPath(film));
  await logThisFilm(page, "2 stars", FIRST);
  await closeWindow(page);
  const [{ id }] = await walk.sql<{ id: string }[]>`select id from logs where user_id = ${await walk.idOf(ada)}`;
  const check = () => walk.sql`
    select passes, text_hash = encode(sha256(convert_to(review, 'UTF8')), 'hex') as about_these_words, checked_at::text as checked_at
    from review_checks join logs on logs.id = log_id where log_id = ${id}`;

  await test.step("the check put her first words in Thoughts", async () => {
    await walk.checkReview(ada, film, false);
    await page.goto(`/reviews/${id}`);
    await expect(page.getByRole("region", { name: "The review check" }).getByRole("heading", { name: "In Thoughts" })).toBeVisible();
  });

  await test.step("a new rating alone leaves what the check found standing", async () => {
    const [before] = await check();
    const window = await openEdit(page, logMenu(page, film), film);
    await window.getByRole("radio", { name: "2.5 stars", exact: true }).check({ force: true });
    const saved = nextChange(page);
    await window.getByRole("button", { name: "Save", exact: true }).click();
    expect((await saved).request().postDataJSON()).toEqual({ rating: 2.5 });
    await expect(window).toBeHidden();
    await expect(page.getByRole("main").getByRole("img", { name: "2.5 out of 5" })).toBeVisible();
    expect(await check()).toEqual([{ ...before, passes: false, about_these_words: true }]);
    await expect(page.getByRole("region", { name: "The review check" }).getByRole("heading", { name: "In Thoughts" })).toBeVisible();
  });

  await test.step("she rewrites it, and until it is checked again it sits in Reviews, where a review just published sits", async () => {
    const window = await openEdit(page, logMenu(page, film), film);
    await window.getByLabel("Your review").fill(SECOND);
    const saved = nextChange(page);
    await window.getByRole("button", { name: "Save", exact: true }).click();
    const answer = await saved;
    expect(answer.status()).toBe(200);
    expect(answer.request().postDataJSON()).toEqual({ text: SECOND });
    await expect(window).toBeHidden();
    await expect(words(page, SECOND)).toBeVisible();
    await expect(words(page, FIRST)).toHaveCount(0);
    // The old answers are about words that are gone, so they stand for nothing, and nothing of them is shown.
    expect(await check()).toMatchObject([{ passes: false, about_these_words: false }]);
    await expect(page.getByRole("region", { name: "The review check" })).toHaveCount(0);

    await page.goto(filmPath(film));
    await expect(page.locator("#reviews").getByText(SECOND)).toBeVisible();
    await expect(page.getByRole("tablist", { name: "Film sections" })).toHaveCount(0);
  });

  await test.step("once the check has read the new words, it says where they sit", async () => {
    await walk.checkReview(ada, film, true);
    expect(await check()).toMatchObject([{ passes: true, about_these_words: true }]);
    await page.goto(`/reviews/${id}`);
    await expect(page.getByRole("region", { name: "The review check" }).getByRole("heading", { name: "In Reviews" })).toBeVisible();
  });

  await test.step("taking the words off the log takes the review, and what the check kept, with them", async () => {
    const window = await openEdit(page, logMenu(page, film), film);
    await window.getByLabel("Your review").fill("");
    const saved = nextChange(page);
    await window.getByRole("button", { name: "Save", exact: true }).click();
    expect((await saved).request().postDataJSON()).toEqual({ text: "" });
    // With no words there is no review to show, so her log opens.
    await expect(page).toHaveURL("/profile/log");
    await expect(yourLog(page).getByText("No review yet")).toBeVisible();
    expect(await walk.sql`select review, rating::float8 as rating from logs where id = ${id}`).toEqual([{ review: "", rating: 2.5 }]);
  });
});

test("a deleted log and its review are gone from her profile, the film's page and a follower's Home", async ({ walk }) => {
  const [film, kept, ...earlier] = await walk.addFilms([
    { title: "The Night Ferry", year: 1988 },
    { title: "Salt Road", year: 1990 },
    ...Array.from({ length: CARD_MIN_FILMS }, (_, index) => ({ title: `An Older Reel ${index + 1}`, year: 1950 + index * 2 })),
  ]);
  const ada = walk.person("deletes", "Ada Lindgren");
  const ben = walk.person("follows", "Ben Okoro");
  const page = await walk.device();
  const bens = await walk.device();
  // Home also has what anyone wrote lately, and another run of this test may be writing at the same moment. So
  // these words carry this run's own letters, and a film is looked for by its address, which is this run's alone.
  const WORDS = `The crossing in fog is the best ten minutes of the year. I held the armrest. (${walk.tag})`;

  await test.step("she has logged two films, one with a review the check has read, and he follows her", async () => {
    await createAccount(page, ada, filmPath(kept));
    await logThisFilm(page, "3 stars");
    await page.goto(filmPath(film));
    await logThisFilm(page, "4.5 stars", WORDS);
    await closeWindow(page);
    await walk.checkReview(ada, film, true);

    await createAccount(bens, ben, "/profile");
    // His Home is made from his own log, which is put straight in the account.
    await walk.giveLogs(ben, earlier);
    await bens.goto(`/@${ada.username}`);
    const followed = nextWrite(bens, `/api/v1/people/${ada.username}/follow`, "PUT");
    await bens.getByRole("button", { name: new RegExp(`^Follow\\s+${ada.username}$`) }).click();
    expect((await followed).status()).toBe(201);
  });
  const [{ id }] = await walk.sql<{ id: string }[]>`select id from logs where review = ${WORDS} and user_id = ${await walk.idOf(ada)}`;

  await test.step("his Home has her film and her words", async () => {
    await bens.goto("/");
    await expect(homeHeading(bens)).toBeAttached();
    await expect(layer(bens, "Watched by people you follow").locator(`a[href="${filmPath(film)}"]`).first()).toBeVisible();
    await expect(layer(bens, "What they wrote").getByText(WORDS)).toBeVisible();
  });

  await test.step("the window says what goes, and Cancel leaves everything", async () => {
    await page.goto("/profile/log");
    await logMenu(page, film).click();
    await page.getByRole("menuitem", { name: "Delete log" }).click();
    const window = page.getByRole("dialog", { name: "Delete this log?" });
    await expect(window).toContainText(`Your log of ${film.title} on `);
    await expect(window).toContainText("and your review of it will be gone.");
    await window.getByRole("button", { name: "Cancel" }).click();
    await expect(window).toBeHidden();
    await expect(logMenu(page, film)).toBeFocused();
    expect((await walk.logsOf(ada)).map((log) => log.tmdb_id)).toEqual([film.tmdb_id, kept.tmdb_id].sort());
  });

  await test.step("she deletes it from her log, and the keyboard moves to the log beside it", async () => {
    await deleteLog(page, logMenu(page, film));
    await expect(yourLog(page).getByRole("heading", { name: film.title })).toHaveCount(0);
    await expect(yourLog(page).getByRole("heading", { name: kept.title })).toBeVisible();
    await expect(logMenu(page, kept)).toBeFocused();
  });

  await test.step("the account holds the other log and nothing of this one", async () => {
    expect(await walk.logsOf(ada)).toEqual([{ tmdb_id: kept.tmdb_id, rating: 3, review: "", review_private: false, imported: false }]);
    expect(await walk.sql`select 1 from review_checks where log_id = ${id}`).toEqual([]);
  });

  await test.step("it is gone from her profile and from the film's page, where she can log the film again", async () => {
    await page.goto("/profile");
    await expect(page.getByText("1 film logged")).toBeVisible();
    await expect(page.getByRole("region", { name: "Recently watched" }).getByText(film.title)).toHaveCount(0);
    await page.goto(filmPath(film));
    await expect(page.getByRole("button", { name: "Log this film" })).toBeVisible();
    await expect(page.locator("#my-logs-on-film")).toHaveCount(0);
    await expect(page.getByText(WORDS)).toHaveCount(0);
    await page.goto(`/reviews/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: "That review isn’t here" })).toBeVisible();
  });

  await test.step("and from his Home, her profile as he sees it, and the review's address", async () => {
    await bens.goto("/");
    await expect(homeHeading(bens)).toBeAttached();
    // What he follows is drawn, with her other film in it, so the page is not still on its way.
    await expect(layer(bens, "Watched by people you follow").locator(`a[href="${filmPath(kept)}"]`).first()).toBeVisible();
    await expect(bens.getByText(WORDS)).toHaveCount(0);
    await expect(bens.locator(`a[href="${filmPath(film)}"]`)).toHaveCount(0);
    await bens.goto(`/@${ada.username}`);
    await expect(bens.getByRole("region", { name: "Recently watched" }).getByText(kept.title).first()).toBeVisible();
    await expect(bens.getByText(film.title)).toHaveCount(0);
    await bens.goto(`/reviews/${id}`);
    await expect(bens.getByRole("heading", { level: 1, name: "That review isn’t here" })).toBeVisible();
  });
});

test("deleting from the review's own screen opens her log, and a delete the account refuses leaves the review where it is", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "Paper Lanterns", year: 1962 }]);
  const ada = walk.person("leaves", "Ada Lindgren");
  const page = await walk.device();
  const WORDS = "The last lantern going out is a held breath. Nothing else in it is as sure.";

  await createAccount(page, ada, filmPath(film));
  await logThisFilm(page, "4 stars", WORDS);
  await closeWindow(page);
  const [{ id }] = await walk.sql<{ id: string }[]>`select id from logs where user_id = ${await walk.idOf(ada)}`;
  await page.goto(`/reviews/${id}`);
  await expect(words(page, WORDS)).toBeVisible();

  await test.step("refused: the window stays with the reason, and the review is as it was", async () => {
    await page.route(/\/api\/v1\/me\/logs\/[0-9a-f-]+$/, (route) => route.fulfill({ status: 503, json: { error: "The site didn’t answer. Nothing was changed. Try again." } }));
    await logMenu(page, film).click();
    await page.getByRole("menuitem", { name: "Delete log" }).click();
    const window = page.getByRole("dialog", { name: "Delete this log?" });
    await window.getByRole("button", { name: "Delete log" }).click();
    await expect(window.getByRole("alert")).toHaveText("The site didn’t answer. Nothing was changed. Try again.");
    await page.unroute(/\/api\/v1\/me\/logs\/[0-9a-f-]+$/);
    await window.getByRole("button", { name: "Cancel" }).click();
    await expect(words(page, WORDS)).toBeVisible();
    expect(await walk.logsOf(ada)).toHaveLength(1);
  });

  await test.step("deleted: her log opens, empty, and Back does not return to the review", async () => {
    await deleteLog(page, logMenu(page, film));
    await expect(page).toHaveURL("/profile/log");
    await expect(yourLog(page).getByText("Nothing logged yet")).toBeVisible();
    expect(await walk.logsOf(ada)).toEqual([]);
  });
});

test(`deleting down to ${CARD_MIN_FILMS - 1} films takes “Me on film” and Home back to how they were before the tenth`, async ({ walk }) => {
  const films = await walk.addFilms(Array.from({ length: CARD_MIN_FILMS }, (_, index) => ({ title: `Reel Number ${index + 1}`, year: 1970 + index })));
  const ada = walk.person("nine", "Ada Lindgren");
  const page = await walk.device();

  await createAccount(page, ada, "/profile");
  await walk.giveLogs(ada, films);

  await test.step(`with ${CARD_MIN_FILMS} films she has her card and her own Home`, async () => {
    await page.goto("/");
    await expect(homeHeading(page)).toBeAttached();
    await page.goto("/profile/log");
    await expect(page.getByRole("button", { name: "Me on film" })).toBeVisible();
    await expect(yourLog(page).getByRole("listitem")).toHaveCount(CARD_MIN_FILMS);
  });

  await test.step("she deletes one, and the card steps back to its line without a reload", async () => {
    await deleteLog(page, logMenu(page, films[0]));
    await expect(yourLog(page).getByRole("listitem")).toHaveCount(CARD_MIN_FILMS - 1);
    await expect(page.getByText(`You on film is printed from your first ${CARD_MIN_FILMS} films.`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Me on film" })).toHaveCount(0);
    expect(await walk.logsOf(ada)).toHaveLength(CARD_MIN_FILMS - 1);
  });

  await test.step("Home is “Seen any of these?” again, one film short", async () => {
    await page.getByRole("link", { name: "Home", exact: true }).click();
    await expect(seenHeading(page)).toBeVisible();
    await expect(toGo(page)).toHaveText("1 to go");
  });
});

test("editing one of two logs of a film leaves the rewatch exactly as it was", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "Twice Round The Bay", year: 1999 }]);
  const ada = walk.person("twice", "Ada Lindgren");
  const page = await walk.device();

  await createAccount(page, ada, "/profile");
  const adasId = await walk.idOf(ada);
  // Two viewings, put straight in the account as logs made on earlier days.
  await walk.sql`
    insert into logs (user_id, film_id, rating, watched_on, review)
    select ${adasId}, films.id, viewing.rating, viewing.watched_on::date, viewing.review
    from films, (values (3.0, '2026-03-01', 'The first time, half asleep.'), (4.5, '2026-09-14', '')) as viewing (rating, watched_on, review)
    where tmdb_id = ${film.tmdb_id}`;
  const everyColumn = (day: string) => walk.sql`select to_jsonb(logs)::text as row from logs where user_id = ${adasId} and watched_on = ${day}`;
  const [rewatchBefore] = await everyColumn("2026-09-14");

  await page.goto(filmPath(film));
  const mine = onThisFilm(page);
  await expect(mine.getByRole("listitem")).toHaveCount(2);

  await test.step("she opens the first viewing, by its day, and changes its rating and its words", async () => {
    const window = await openEdit(page, page.getByRole("button", { name: `More: your log of ${film.title}, watched 1 March 2026` }), film);
    await expect(window.getByRole("radio", { name: "3 stars", exact: true })).toBeChecked();
    await expect(window.getByLabel("Watched on", { exact: true })).toHaveValue("2026-03-01");
    await window.getByRole("radio", { name: "2 stars", exact: true }).check({ force: true });
    await window.getByLabel("Your review").fill("The first time, half asleep. My fault, not the film’s.");
    const saved = nextChange(page);
    await window.getByRole("button", { name: "Save", exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(window).toBeHidden();
  });

  await test.step("the page has both viewings, the one changed and the other as it was", async () => {
    await expect(mine.getByRole("listitem")).toHaveCount(2);
    await expect(mine.getByRole("listitem").filter({ hasText: "1 March 2026" }).getByRole("img", { name: "2 out of 5" })).toBeVisible();
    await expect(mine.getByRole("listitem").filter({ hasText: "14 September 2026" }).getByRole("img", { name: "4.5 out of 5" })).toBeVisible();
    // The newest viewing is still the rating that counts for her.
    await expect(mine.getByRole("heading").getByRole("img", { name: "4.5 out of 5" })).toBeVisible();
  });

  await test.step("in the account there are still two logs, and the rewatch is byte for byte what it was", async () => {
    expect(await everyColumn("2026-09-14")).toEqual([rewatchBefore]);
    expect(await walk.sql`select rating::float8 as rating, review from logs where user_id = ${adasId} order by watched_on`).toEqual([
      { rating: 2, review: "The first time, half asleep. My fault, not the film’s." },
      { rating: 4.5, review: "" },
    ]);
  });

  await test.step("deleting the rewatch leaves the first viewing, whose rating is then hers", async () => {
    await deleteLog(page, page.getByRole("button", { name: `More: your log of ${film.title}, watched 14 September 2026` }));
    await expect(mine.getByRole("listitem")).toHaveCount(1);
    await expect(mine.getByRole("heading").getByRole("img", { name: "2 out of 5" })).toBeVisible();
    expect(await walk.sql`select watched_on::text as watched_on from logs where user_id = ${adasId}`).toEqual([{ watched_on: "2026-03-01" }]);
  });
});
