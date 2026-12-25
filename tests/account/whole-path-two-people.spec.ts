import type { Page } from "@playwright/test";
import { CARD_MIN_FILMS } from "../../lib/config";
import { createAccount, drawn, expect, filmPath, homeHeading, layer, logThisFilm, nextWrite, test } from "./whole-path";

// A whole path (#274): two people. One follows the other and finds his film and his review on her home page,
// reports his review, and then blocks him, after which neither sees anything of the other. See whole-path.ts.

const HIS = "The ending tells you who she was all along, in the first minute.";
const HERS = "Two hours of weather, and I would sit through two more.";

const reviewsOn = (page: Page) => page.locator("#reviews");

test("one person follows another and sees his film and review on Home, reports the review, then blocks him, and neither sees the other after", async ({ walk }) => {
  const [film, ...others] = await walk.addFilms([
    { title: "A Weather Year", year: 1993 },
    ...Array.from({ length: CARD_MIN_FILMS }, (_, index) => ({ title: `An Earlier Evening ${index + 1}`, year: 1960 + index * 3 })),
  ]);
  const ada = walk.person("ada", "Ada Lindgren");
  const ben = walk.person("ben", "Ben Okoro");
  const page = await walk.device();
  const bens = await walk.device();

  await test.step("each has an account, and each has reviewed the same film", async () => {
    await createAccount(bens, ben, filmPath(film));
    await logThisFilm(bens, "4.5 stars", HIS);
    await createAccount(page, ada, filmPath(film));
    await logThisFilm(page, "4 stars", HERS);
    // Home is made from a person's log once it holds ten films. How a log gets there is walked in
    // whole-path-first-day.spec.ts, so here her earlier films are put straight in the account.
    await walk.giveLogs(ada, others);
  });
  const [adasId, bensId] = [await walk.idOf(ada), await walk.idOf(ben)];

  await test.step("she follows him from his profile", async () => {
    await page.goto(`/@${ben.username}`);
    await expect(page.getByRole("heading", { level: 1, name: ben.name })).toBeVisible();
    const follow = page.getByRole("button", { name: new RegExp(`^Follow(ing)?\\s+${ben.username}$`) });
    await expect(follow).toHaveAttribute("aria-pressed", "false");
    const saved = nextWrite(page, `/api/v1/people/${ben.username}/follow`, "PUT");
    await follow.click();
    expect((await saved).status()).toBe(201);
    await expect(follow).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("her home page now has what he watched and what he wrote", async () => {
    await page.goto("/");
    await expect(homeHeading(page)).toBeAttached();
    const watched = layer(page, "Watched by people you follow");
    await expect(watched.getByRole("link", { name: `${film.title} (${film.year})` })).toBeVisible();
    await expect(watched.getByRole("link", { name: ben.name })).toHaveAttribute("href", `/@${ben.username}`);
    await expect(watched.getByRole("img", { name: "4.5 out of 5" })).toBeVisible();
    await expect(layer(page, "What they wrote").getByText(HIS)).toBeVisible();
  });

  await test.step("she reports his review from the film’s page, and he is told nothing", async () => {
    await page.goto(filmPath(film));
    await reviewsOn(page).getByRole("button", { name: `More: review by ${ben.username}` }).click();
    await page.getByRole("menuitem", { name: "Report review" }).click();
    const window = page.getByRole("dialog", { name: `Report ${ben.username}’s review` });
    await window.getByRole("radio", { name: "Spoilers with no warning" }).check();
    const saved = nextWrite(page, "/reports", "POST");
    await window.getByRole("button", { name: "Report", exact: true }).click();
    expect((await saved).ok()).toBe(true);
    const sent = page.getByRole("dialog", { name: "Report sent" });
    await expect(sent).toBeVisible();
    await sent.getByRole("button", { name: "Done" }).click();
    await expect(sent).toBeHidden();
    expect(await walk.sql`select target_type, reason, status from reports where reporter_id = ${adasId}`).toEqual([{ target_type: "review", reason: "Spoilers with no warning", status: "open" }]);
    // A report hides nothing by itself, and nothing on his pages says there is one.
    await expect(reviewsOn(page).getByText(HIS)).toBeVisible();
    await bens.goto(filmPath(film));
    await expect(reviewsOn(bens).getByText(HIS)).toBeVisible();
    await expect(bens.getByText(/reported|Spoilers with no warning/i)).toHaveCount(0);
  });

  await test.step("she blocks him from his profile, which ends the follow", async () => {
    await page.goto(`/@${ben.username}`);
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Block" }).click();
    await page.getByRole("dialog", { name: `Block ${ben.name}?` }).getByRole("button", { name: "Block", exact: true }).click();
    await expect(page).toHaveURL("/profile/account#blocked");
    await expect(page.getByRole("region", { name: "Blocked" }).getByRole("button", { name: `Unblock ${ben.username}` })).toBeVisible();
    expect(await walk.sql`select blocker_id, blocked_id from blocks where blocker_id in (${adasId}, ${bensId})`).toEqual([{ blocker_id: adasId, blocked_id: bensId }]);
    expect(await walk.sql`select 1 from follows where follower_id in (${adasId}, ${bensId})`).toEqual([]);
  });

  await test.step("she no longer sees his review or his film: not on the film, not on Home, not at his address", async () => {
    await page.goto(filmPath(film));
    await expect(reviewsOn(page).getByText(HERS)).toBeVisible();
    await expect(page.getByText(HIS)).toHaveCount(0);
    await page.goto("/");
    await expect(homeHeading(page)).toBeAttached();
    // Home is back to what it is for a person who follows nobody.
    await expect(page.getByRole("main").getByText("Once you follow someone, what they watch is here too.")).toBeVisible();
    await expect(layer(page, "Watched by people you follow")).toHaveCount(0);
    // Other people's reviews are on Home under "Written lately", so what is asked is that nothing leads to him or to his film.
    await expect(page.getByRole("main").locator(`a[href="/@${ben.username}"]`)).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("link", { name: `${film.title} (${film.year})` })).toHaveCount(0);
    await page.goto(`/@${ben.username}`);
    await expect(drawn(page).getByText("That person isn’t here")).toBeVisible();
  });

  await test.step("and he no longer sees hers, with nothing to say why", async () => {
    await bens.goto(filmPath(film));
    await expect(reviewsOn(bens).getByText(HIS)).toBeVisible();
    await expect(bens.getByText(HERS)).toHaveCount(0);
    await bens.goto(`/@${ada.username}`);
    await expect(drawn(bens).getByText("That person isn’t here")).toBeVisible();
    await bens.goto("/people");
    await expect(drawn(bens)).toBeVisible();
    await expect(bens.locator(`a[href="/@${ada.username}"]`)).toHaveCount(0);
  });
});
