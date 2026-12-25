import type { Locator } from "@playwright/test";
import { CARD_MIN_FILMS, SEEN_CANON, SEEN_FESTIVALS } from "../../lib/config";
import { expect, fillInNewAccount, homeHeading, layer, seenHeading, test, toGo, type Film } from "./whole-path";

// A whole path (#274): a person's first day. They find the site signed out, create an account, choose a username,
// are asked which films they have seen, rate ten, and get a home page made from those ten. See whole-path.ts.
//
// This copy of the site has no TMDB token, as on GitHub, so "Seen any of these?" shows only its two rows kept by
// hand, with the films the database has under those ids (lib/home/seen-source.ts). The ids are fixed in
// lib/config.ts, so these films are shared by every run of this test (`shared` in whole-path.ts):
// - "The usual canon": places 14 to 20 of SEEN_CANON. Places 0 to 13 belong to new-account-home.spec.ts and
//   personal-home.spec.ts. A row shows its first 21 films, so these seven are on the page whether or not those
//   files have put theirs in yet. A test that takes a place before 21 pushes them off: take places from 21 on.
// - "From the festivals": places 0 to 5 of SEEN_FESTIVALS, which no other file uses.
// - Four more films by the director of the first canon film, under 990,000,001 to 990,000,004, and her own id,
//   990,000,051. The ids from 990,000,000 to 990,000,999 are kept for films like these, shared between runs.

const CANON: Film[] = ["The Tin Sea", "Lamplighters", "A Year of Rain", "North Platform", "The Quiet Mill", "Saltwater Hymn", "Paper Moon Street"].map((title, index) => ({
  tmdb_id: SEEN_CANON[14 + index],
  title,
  year: 1931 + index * 5,
}));
const FESTIVALS: Film[] = ["Glass Season", "The Night Porter’s Son", "Low Sun", "Every Third Thursday", "Slow Harbour", "An Honest Field"].map((title, index) => ({
  tmdb_id: SEEN_FESTIVALS[index],
  title,
  year: 2019 + index,
}));
const DIRECTOR = { id: 990_000_051, name: "Ilona Varga" };
/** The canon film she directed, which the person gives five stars, and the rest of her films, which Home then puts forward. */
const HERS = CANON[0];
const MORE_OF_HERS: Film[] = ["The Weir", "Candle Hours", "A Late Harvest", "Stone Boats"].map((title, index) => ({ tmdb_id: 990_000_001 + index, title, year: 1940 + index * 4 }));
const SHARED = [...CANON, ...FESTIVALS, ...MORE_OF_HERS];

/** Rates a film from its poster in a row, as a pointer does: the stars lie over the poster under it. */
async function rate(row: Locator, film: Film, stars: string) {
  await row.getByRole("button", { name: `Rate ${film.title} (${film.year})` }).hover();
  await row.getByRole("group", { name: `Your rating of ${film.title} (${film.year})` }).getByRole("radio", { name: stars, exact: true }).check({ force: true });
}

test("a visitor creates an account, chooses a username, rates ten films they have seen, and gets a home page made from them", async ({ walk }) => {
  const ada = walk.person("day", "Ada Lindgren");
  const page = await walk.device();
  await walk.shared(1, SHARED.map((film) => film.tmdb_id), async (sql) => {
    await sql`insert into films ${sql(SHARED)} on conflict (tmdb_id) do nothing`;
    await sql`
      insert into people_credits (film_id, role, position, name, tmdb_person_id)
      select id, 'director', 0, ${DIRECTOR.name}, ${DIRECTOR.id} from films where tmdb_id in ${sql([HERS, ...MORE_OF_HERS].map((film) => film.tmdb_id))}
      on conflict do nothing`;
  });

  await test.step("signed out, “/” is the page for a first visitor, and its example tabs can be pressed", async () => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "You’re early" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    const tabs = page.getByRole("tablist", { name: "An example review and an example thought" });
    await expect(tabs.getByRole("tab", { name: "Reviews" })).toHaveAttribute("aria-selected", "true");
    await tabs.getByRole("tab", { name: "Thoughts" }).click();
    await expect(tabs.getByRole("tab", { name: "Thoughts" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("tabpanel", { name: "Thoughts" }).getByText("Cinema is back.")).toBeVisible();
  });

  await test.step("“Create account” takes an email and a password, then a username, and lands on “Seen any of these?”", async () => {
    await page.getByRole("link", { name: "Create account" }).first().click();
    await expect(page).toHaveURL("/join");
    // The join page opens on signing in. "New here?" has the way to an account.
    await page.getByRole("button", { name: "Create account" }).click();
    await fillInNewAccount(page, ada);
    await expect(page).toHaveURL("/");
    await expect(seenHeading(page)).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).first()).toBeVisible();
    await expect(toGo(page)).toHaveText(`${CARD_MIN_FILMS} to go`);
    expect(await walk.sql`select display_name from profiles where username = ${ada.username}`).toEqual([{ display_name: ada.name }]);
  });

  const canon = page.getByRole("region", { name: "The usual canon" });
  const festivals = page.getByRole("region", { name: "From the festivals" });
  /** Seven from the canon and three from the festivals: ten films, the first with five stars. */
  const toRate: [Locator, Film, string][] = [
    [canon, HERS, "5 stars"],
    ...CANON.slice(1).map((film, index): [Locator, Film, string] => [canon, film, index % 2 === 0 ? "4 stars" : "3 stars"]),
    ...FESTIVALS.slice(0, 3).map((film): [Locator, Film, string] => [festivals, film, "3.5 stars"]),
  ];

  await test.step("each film rated takes one off the count, and the tenth gives Home at the same address", async () => {
    expect(toRate).toHaveLength(CARD_MIN_FILMS);
    // A row shows two lines of posters until it is asked for the rest.
    for (const row of [canon, festivals]) {
      await expect(row).toBeVisible();
      const more = row.getByRole("button", { name: /^Show more/ });
      if (await more.isVisible()) await more.click();
    }
    for (const [index, [row, film, stars]] of toRate.entries()) {
      await rate(row, film, stars);
      const left = CARD_MIN_FILMS - index - 1;
      if (left > 0) await expect(toGo(page)).toHaveText(`${left} to go`);
    }
    await expect(homeHeading(page)).toBeAttached();
    await expect(seenHeading(page)).toHaveCount(0);
    await expect(page).toHaveURL("/");
    const logs = await walk.logsOf(ada);
    expect(logs.map((log) => log.tmdb_id).sort()).toEqual(toRate.map(([, film]) => film.tmdb_id).sort());
    expect(logs.find((log) => log.tmdb_id === HERS.tmdb_id)?.rating).toBe(5);
  });

  const hers = layer(page, `More from ${DIRECTOR.name}`);
  await test.step("Home says what in her log each layer is from, and is still Home after a reload", async () => {
    await expect(hers.getByText(`You gave ${HERS.title} five stars.`)).toBeVisible();
    for (const film of MORE_OF_HERS) await expect(hers.getByRole("link", { name: `${film.title} (${film.year})` })).toBeVisible();
    // The film she rated is the reason, and is not put forward to her again.
    await expect(hers.getByRole("link", { name: `${HERS.title} (${HERS.year})` })).toHaveCount(0);
    await page.reload();
    await expect(homeHeading(page)).toBeAttached();
    await expect(seenHeading(page)).toHaveCount(0);
    await expect(hers.getByText(`You gave ${HERS.title} five stars.`)).toBeVisible();
  });

  await test.step("her profile counts the ten, and her log has them", async () => {
    await page.getByRole("navigation", { name: "Main" }).first().getByRole("link", { name: "Profile" }).click();
    await expect(page).toHaveURL("/profile");
    await expect(page.getByText(`@${ada.username}`).first()).toBeVisible();
    await expect(page.getByText(`${CARD_MIN_FILMS} films logged`)).toBeVisible();
    await page.goto("/profile/log");
    for (const [, film] of toRate) await expect(page.getByRole("region", { name: "Your log" }).getByRole("heading", { name: film.title })).toBeVisible();
  });

  await test.step("on another device she signs in from the first visitor’s page, and it is Home there too", async () => {
    const phone = await walk.device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await phone.goto("/");
    await expect(phone.getByRole("heading", { level: 1, name: "You’re early" })).toBeVisible();
    await phone.getByRole("link", { name: "Sign in" }).click();
    await expect(phone).toHaveURL("/join");
    await phone.getByLabel("Email").fill(ada.email);
    await phone.getByLabel("Password").fill(ada.password);
    await phone.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(phone).toHaveURL("/");
    await expect(homeHeading(phone)).toBeAttached();
    await expect(layer(phone, `More from ${DIRECTOR.name}`).getByText(`You gave ${HERS.title} five stars.`)).toBeVisible();
  });
});
