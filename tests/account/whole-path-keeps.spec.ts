import { createAccount, expect, filmPath, nextWrite, signIn, test } from "./whole-path";

// A whole path (#274): the four things a person keeps besides their log. In one browser they save a film to Want
// to watch, make it a favourite, pair it with another as a double bill, and make a list with a film in it. In a
// second browser, which has never seen them, all four are on their profile. See whole-path.ts.

const LINE = "Both end at a railway station, and neither train comes.";
const LIST = "Films to show my sister";

test("Want to watch, a favourite, a double bill and a list made in one browser are all there in a second", async ({ walk }) => {
  const [first, second, third] = await walk.addFilms([
    { title: "The Last Platform", year: 1962 },
    { title: "Timetable for Two", year: 1971 },
    { title: "A Sister’s Sunday", year: 1998 },
  ]);
  const ada = walk.person("keeps", "Ada Lindgren");
  const page = await walk.device();
  await createAccount(page, ada, filmPath(first));

  await test.step("Want to watch, from the film’s page", async () => {
    const button = page.getByRole("button", { name: "Want to watch", exact: true });
    await expect(button).toHaveAttribute("aria-pressed", "false");
    const saved = nextWrite(page, `/api/v1/me/saved/${first.tmdb_id}`, "PUT");
    await button.click();
    expect((await saved).ok()).toBe(true);
    await expect(button).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("a favourite, from the same page", async () => {
    const button = page.getByRole("button", { name: /favourites/ });
    const saved = nextWrite(page, "/api/v1/me/favourites");
    await button.click();
    expect((await saved).ok()).toBe(true);
    await expect(button).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("a double bill: this film, a second one, and what links them", async () => {
    // This copy of the site has no TMDB token, so the search for the second film is answered here, as TMDB answers.
    await page.route("**/api/v1/films?**", (route) =>
      route.fulfill({ json: { films: [{ id: `tmdb-${second.tmdb_id}`, title: second.title, year: second.year, director: "", tmdbId: second.tmdb_id }], more: false } }),
    );
    await page.getByRole("button", { name: "Pair this film" }).click();
    const window = page.getByRole("dialog", { name: "Programme a double bill" });
    await window.getByRole("button", { name: `${second.title}, ${second.year}` }).click();
    await window.getByRole("textbox", { name: "What links them?" }).fill(LINE);
    const saved = nextWrite(page, "/api/v1/me/double-bills");
    await window.getByRole("button", { name: "Add double bill" }).click();
    expect((await saved).ok()).toBe(true);
    await expect(page.getByText("Paired with")).toContainText(second.title);
    await page.unroute("**/api/v1/films?**");
  });

  await test.step("a list, made on the profile, with a film added from the film’s page", async () => {
    await page.goto("/profile");
    const lists = page.getByRole("region", { name: "Lists" });
    await lists.getByRole("button", { name: "New list" }).click();
    await page.getByRole("dialog", { name: "New list" }).getByLabel("Name", { exact: true }).fill(LIST);
    let saved = nextWrite(page, "/api/v1/me/lists", "POST");
    await page.getByRole("button", { name: "Create list" }).click();
    expect((await saved).status()).toBe(201);
    await expect(lists.getByRole("link", { name: new RegExp(LIST) })).toBeVisible();

    await page.goto(filmPath(third));
    await page.getByRole("button", { name: "Add to a list" }).click();
    saved = nextWrite(page, "/films", "PUT");
    await page.getByRole("checkbox", { name: LIST }).check();
    expect((await saved).status()).toBe(200);
    await expect(page.getByRole("button", { name: "In 1 list" })).toBeVisible();
  });

  await test.step("the account holds all four, as hers", async () => {
    const [kept] = await walk.sql`
      select (select count(*)::int from saved_films where user_id = profiles.id) as saved,
        (select count(*)::int from favourites where user_id = profiles.id) as favourites,
        (select count(*)::int from double_bills where user_id = profiles.id) as bills,
        (select count(*)::int from list_films join lists on lists.id = list_id where lists.user_id = profiles.id) as listed
      from profiles where username = ${ada.username}`;
    expect(kept).toEqual({ saved: 1, favourites: 1, bills: 1, listed: 1 });
  });

  await test.step("a second browser, signed in as her, has them all on her profile", async () => {
    const other = await walk.device();
    await signIn(other, ada, "/profile");
    await expect(other).toHaveURL("/profile");
    await expect(other.getByText(`@${ada.username}`).first()).toBeVisible();
    await expect(other.getByRole("region", { name: "Want to watch", exact: true }).getByRole("link", { name: first.title })).toBeVisible();
    await expect(other.getByRole("region", { name: "Favourites" }).getByText(first.title)).toBeVisible();
    const bill = other.getByRole("region", { name: "Double bills" }).getByRole("listitem", { name: `${first.title} and ${second.title}` });
    await expect(bill.getByText(LINE)).toBeVisible();
    await other.getByRole("region", { name: "Lists" }).getByRole("link", { name: new RegExp(LIST) }).click();
    await expect(other.getByRole("heading", { level: 1, name: LIST })).toBeVisible();
    await expect(other.locator("[data-film]").getByRole("heading")).toHaveText([third.title]);
    // And the films' own pages say so too.
    await other.goto(filmPath(first));
    await expect(other.getByRole("button", { name: "Want to watch", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(other.getByRole("button", { name: /favourites/ })).toHaveAttribute("aria-pressed", "true");
    await expect(other.getByText("Paired with")).toContainText(second.title);
  });
});
