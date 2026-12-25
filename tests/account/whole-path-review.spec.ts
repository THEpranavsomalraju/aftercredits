import { createAccount, deleteLog, expect, filmPanel, filmPath, filmTab, logMenu, logThisFilm, nextChange, nextWrite, openEdit, test } from "./whole-path";

// A whole path (#274): a person logs a film with a rating and a review, and follows the review everywhere it goes:
// the film's page, the tab the review check sorts it into, their profile, their log, the review's own screen, and
// what another person can read of it before and after it is made private. Then they change it, and delete it
// (#364). See whole-path.ts.
//
// This copy has no key for the model, so nothing is ever sent to the review check: a check is put in the table as
// the check itself would store it (`checkReview`).

const HERS = "Fog, mostly. I liked the fog.";
const HERS_NOW = "The fog is the point: you only ever see the lamp, and by the end you are steering by it too.";
const HIS = "The lamp going out in the last shot is the best ending of the year. I sat there floored.";

test("a person logs a film with a rating and a review, finds it on the film, in the right tab, on their profile and in their log, decides who reads it, changes it, and deletes it", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "The Lamp Room", year: 1987 }]);
  const ada = walk.person("writes", "Ada Lindgren");
  const ben = walk.person("reads", "Ben Okoro");
  const page = await walk.device();
  const bens = await walk.device();

  await test.step("someone else has reviewed the film already, and the check put his words in Reviews", async () => {
    await createAccount(bens, ben, filmPath(film));
    await logThisFilm(bens, "5 stars", HIS);
    await walk.checkReview(ben, film, true);
  });

  await test.step("she logs it with a rating and a review, and “Read reviews” opens the reviews with hers on top", async () => {
    await createAccount(page, ada, filmPath(film));
    await logThisFilm(page, "3.5 stars", HERS);
    expect(await walk.logsOf(ada)).toEqual([{ tmdb_id: film.tmdb_id, rating: 3.5, review: HERS, review_private: false, imported: false }]);
    await page.getByRole("dialog").getByRole("link", { name: "Read reviews" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page).toHaveURL(filmPath(film));
    // Not checked yet, so it sits in Reviews, first, above his. With nothing in Thoughts there are no tabs.
    const reviews = page.locator("#reviews");
    await expect(reviews.getByRole("article").first()).toContainText(HERS);
    await expect(reviews.getByText(HIS)).toBeVisible();
    await expect(reviews.getByText(HERS)).toBeInViewport();
    await expect(page.getByRole("heading", { name: "Your rating" })).toBeVisible();
  });

  await test.step("once the check has answered, her words are under Thoughts and his under Reviews", async () => {
    await walk.checkReview(ada, film, false);
    await page.reload();
    await expect(filmTab(page, /^Reviews/)).toHaveText(/Reviews\s*1/);
    await expect(filmTab(page, /^Thoughts/)).toHaveText(/Thoughts\s*1/);
    await expect(filmPanel(page, "Reviews").getByText(HIS)).toBeVisible();
    await expect(page.getByText(HERS)).toBeHidden();
    await filmTab(page, /^Thoughts/).click();
    await expect(page).toHaveURL(`${filmPath(film)}?tab=thoughts`);
    await expect(filmPanel(page, "Thoughts").getByText(HERS)).toBeVisible();
  });

  const [{ id: review }] = await walk.sql<{ id: string }[]>`select id from logs where review = ${HERS} and user_id = ${await walk.idOf(ada)}`;

  await test.step("her profile leads with the film, and her log has it with a link to what she wrote", async () => {
    await page.goto("/profile");
    await expect(page.getByText("1 film logged")).toBeVisible();
    await expect(page.getByRole("region", { name: "Recently watched" }).getByText(film.title).first()).toBeVisible();
    await page.goto("/profile/log");
    const log = page.getByRole("region", { name: "Your log" });
    await expect(log.getByRole("heading", { name: film.title })).toBeVisible();
    await log.getByRole("link", { name: "Reviewed" }).click();
    await expect(page).toHaveURL(`/reviews/${review}`);
    await expect(page.getByRole("heading", { level: 1, name: "Your review" })).toBeVisible();
    await expect(page.getByText(HERS)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Published" })).toBeVisible();
    // Only she is shown what the check found. (The link from here back to the film needs TMDB, which this copy does not have.)
    await expect(page.getByRole("region", { name: "The review check" }).getByRole("heading", { name: "In Thoughts" })).toBeVisible();
  });

  await test.step("the other person reads it on the film, under Thoughts, and at its own address", async () => {
    await bens.goto(`${filmPath(film)}?tab=thoughts`);
    await expect(filmPanel(bens, "Thoughts").getByText(HERS)).toBeVisible();
    await bens.goto(`/reviews/${review}`);
    await expect(bens.getByText(HERS)).toBeVisible();
    await expect(bens.getByRole("heading", { level: 1 }).getByRole("link", { name: ada.username })).toHaveAttribute("href", `/@${ada.username}`);
    // What the check found is hers alone to see.
    await expect(bens.getByRole("region", { name: "The review check" })).toHaveCount(0);
  });

  await test.step("she makes it private, and it is gone for him, from the film and from its address", async () => {
    await page.goto(`/reviews/${review}`);
    const saved = nextWrite(page, /^\/api\/v1\/me\/logs\b/);
    await page.getByRole("button", { name: "Make this review private" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByRole("status").filter({ hasText: "Private review" })).toBeVisible();
    expect((await walk.logsOf(ada))[0].review_private).toBe(true);

    await bens.goto(`${filmPath(film)}?tab=thoughts`);
    // With nothing left in Thoughts the film has one section, Reviews, with his own words in it.
    await expect(bens.locator("#reviews").getByText(HIS)).toBeVisible();
    await expect(bens.getByRole("tablist", { name: "Film sections" })).toHaveCount(0);
    await expect(bens.getByText(HERS)).toHaveCount(0);
    await bens.goto(`/reviews/${review}`);
    await expect(bens.getByRole("heading", { level: 1, name: "That review isn’t here" })).toBeVisible();
    // She still reads it herself, in her log.
    await page.goto("/profile/log");
    await expect(page.getByRole("region", { name: "Your log" }).getByRole("link", { name: "Private review" })).toBeVisible();
  });

  await test.step("she publishes it again, and he can read it again", async () => {
    await page.goto(`/reviews/${review}`);
    const saved = nextWrite(page, /^\/api\/v1\/me\/logs\b/);
    await page.getByRole("button", { name: "Publish this review" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByRole("status").filter({ hasText: "Published" })).toBeVisible();
    expect(await walk.logsOf(ada)).toEqual([{ tmdb_id: film.tmdb_id, rating: 3.5, review: HERS, review_private: false, imported: false }]);
    await bens.goto(`/reviews/${review}`);
    await expect(bens.getByText(HERS)).toBeVisible();
  });

  await test.step("she rewrites it and raises the rating, and it is the same log, back in Reviews until it is checked again", async () => {
    const window = await openEdit(page, logMenu(page, film), film);
    await expect(window.getByLabel("Your review")).toHaveValue(HERS);
    await window.getByRole("radio", { name: "4.5 stars", exact: true }).check({ force: true });
    await window.getByLabel("Your review").fill(HERS_NOW);
    const saved = nextChange(page);
    await window.getByRole("button", { name: "Save", exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(window).toBeHidden();
    await expect(page.getByRole("paragraph").filter({ hasText: HERS_NOW })).toBeVisible();
    await expect(page.getByRole("main").getByRole("img", { name: "4.5 out of 5" })).toBeVisible();
    expect(await walk.logsOf(ada)).toEqual([{ tmdb_id: film.tmdb_id, rating: 4.5, review: HERS_NOW, review_private: false, imported: false }]);
    expect(await walk.sql`select id from logs where user_id = ${await walk.idOf(ada)}`).toEqual([{ id: review }]);

    // What the check found was about the old words. He finds the new ones under Reviews, above his own.
    await bens.goto(filmPath(film));
    await expect(bens.locator("#reviews").getByText(HERS_NOW)).toBeVisible();
    await expect(bens.getByRole("tablist", { name: "Film sections" })).toHaveCount(0);
    await expect(bens.getByText(HERS)).toHaveCount(0);
    // The check reads the new words, and finds a review.
    await walk.checkReview(ada, film, true);
    await page.reload();
    await expect(page.getByRole("region", { name: "The review check" }).getByRole("heading", { name: "In Reviews" })).toBeVisible();
  });

  await test.step("she deletes the log, and nothing of it is left for her or for him", async () => {
    await deleteLog(page, logMenu(page, film));
    await expect(page).toHaveURL("/profile/log");
    await expect(page.getByRole("region", { name: "Your log" }).getByText("Nothing logged yet")).toBeVisible();
    expect(await walk.logsOf(ada)).toEqual([]);
    expect(await walk.sql`select 1 from review_checks where log_id = ${review}`).toEqual([]);

    await bens.goto(filmPath(film));
    await expect(bens.locator("#reviews").getByText(HIS)).toBeVisible();
    await expect(bens.getByText(HERS_NOW)).toHaveCount(0);
    await bens.goto(`/reviews/${review}`);
    await expect(bens.getByRole("heading", { level: 1, name: "That review isn’t here" })).toBeVisible();
    await page.goto(filmPath(film));
    await expect(page.getByRole("heading", { name: "Your rating" })).toHaveCount(0);
  });
});
