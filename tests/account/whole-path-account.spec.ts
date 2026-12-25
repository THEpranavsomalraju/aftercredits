import type { Page } from "@playwright/test";
import { createAccount, drawn, expect, filmPath, logThisFilm, nextWrite, signIn, signOut, test, type Person } from "./whole-path";

// Two whole paths (#274) about the account itself, each walked by a person who has something in it, so that what
// they keep is seen to come through. See whole-path.ts.
// - A forgotten password: the emailed link, a new password, the old one refused, and then a change from Account.
// - Leaving: the profile hidden from people without an account, and then the account deleted, with another
//   person's account looked at before and after.
//
// No email is sent: the made-up sign-in server (fake-auth.mts) keeps the link an email would carry, and the test
// reads it from there.

const NO_MATCH = "That email and password don’t match an account.";

/** The links "emailed" to this address so far. */
async function linksSentTo(page: Page, person: Person): Promise<string[]> {
  const answer = await page.request.get(`http://127.0.0.1:3101/test/outbox?email=${encodeURIComponent(person.email)}`);
  return ((await answer.json()) as { links: string[] }).links;
}

test("a person who forgot their password sets a new one from the emailed link, keeps their log, and then changes the password from Account", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "The Spare Key", year: 1976 }]);
  const ada = walk.person("forgot", "Ada Lindgren");
  const page = await walk.device();
  const second = "a second made-up password";
  const third = "a third made-up password";

  await test.step("she has an account with a film in it, and is signed out", async () => {
    await createAccount(page, ada, filmPath(film));
    await logThisFilm(page, "4 stars");
    await signOut(page);
  });

  await test.step("“Forgot password?” sends a link, and the link lets her set a new password and signs her in", async () => {
    await page.getByLabel("Email").fill(ada.email);
    await page.getByRole("button", { name: "Forgot password?" }).click();
    await expect(page.getByLabel("Email")).toHaveValue(ada.email);
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("If that email has an account, a link to set a new password is on its way.")).toBeVisible();
    // The email is sent once the answer is out, so the link may take a moment.
    await expect.poll(() => linksSentTo(page, ada)).toHaveLength(1);
    await page.goto((await linksSentTo(page, ada))[0]);
    await expect(page).toHaveURL(/\/join\/new-password/);
    await page.getByLabel("New password").fill(second);
    await page.getByRole("button", { name: "Save password" }).click();
    await expect(page).toHaveURL(/\/profile\/account$|\/$/);
  });

  await test.step("her log is as she left it", async () => {
    await page.goto("/profile/log");
    await expect(page.getByRole("region", { name: "Your log" }).getByRole("heading", { name: film.title })).toBeVisible();
  });

  await test.step("the old password no longer signs in, and the new one does", async () => {
    await signOut(page);
    await signIn(page, ada, "/join", ada.password);
    await expect(page.getByText(NO_MATCH)).toBeVisible();
    await signIn(page, ada, "/profile/account", second);
    await expect(page).toHaveURL("/profile/account");
    await expect(page.getByText(`@${ada.username}`).first()).toBeVisible();
  });

  await test.step("she changes it again from Account, with the current one", async () => {
    await page.getByRole("button", { name: "Change password" }).click();
    const window = page.getByRole("dialog");
    await window.getByLabel("Current password").fill(second);
    await window.getByLabel("New password").fill(third);
    await window.getByRole("button", { name: "Change password" }).click();
    await expect(window.getByRole("heading", { name: "Password changed" })).toBeVisible();
  });

  await test.step("on another device only the newest password signs in, and her log is there", async () => {
    const other = await walk.device();
    await signIn(other, ada, "/profile/log", second);
    await expect(other.getByText(NO_MATCH)).toBeVisible();
    await signIn(other, ada, "/profile/log", third);
    await expect(other).toHaveURL("/profile/log");
    await expect(other.getByRole("region", { name: "Your log" }).getByRole("heading", { name: film.title })).toBeVisible();
    expect((await walk.logsOf(ada)).map((log) => log.tmdb_id)).toEqual([film.tmdb_id]);
  });
});

const HERS = "The crossing takes the whole film, and it should.";
const THEIRS = "I counted four ferries and believed in every one.";
const NOT_HERE = "That person isn’t here";

test("a person hides their profile from people without an account, then deletes the account, and another person’s account is untouched", async ({ walk }) => {
  const [film] = await walk.addFilms([{ title: "Four Ferries", year: 1968 }]);
  const mara = walk.person("leaves", "Mara Lindqvist");
  const tess = walk.person("stays", "Tess Arden");
  const page = await walk.device();
  const tesss = await walk.device();
  const visitor = await walk.device();

  await test.step("two people have each reviewed a film, and the one who stays follows the one who will leave", async () => {
    await createAccount(page, mara, filmPath(film));
    await logThisFilm(page, "4 stars", HERS);
    await createAccount(tesss, tess, filmPath(film));
    await logThisFilm(tesss, "5 stars", THEIRS);
    await tesss.goto(`/@${mara.username}`);
    const follow = tesss.getByRole("button", { name: new RegExp(`^Follow(ing)?\\s+${mara.username}$`) });
    const saved = nextWrite(tesss, `/api/v1/people/${mara.username}/follow`, "PUT");
    await follow.click();
    expect((await saved).status()).toBe(201);
    await expect(follow).toHaveAttribute("aria-pressed", "true");
  });
  const tessBefore = await walk.sql`select to_jsonb(logs)::text as row from logs where user_id = ${await walk.idOf(tess)}`;
  const marasId = await walk.idOf(mara);

  await test.step("a visitor without an account can open her profile", async () => {
    await visitor.goto(`/@${mara.username}`);
    await expect(visitor.getByRole("heading", { level: 1, name: mara.name })).toBeVisible();
    await expect(visitor.getByRole("main").getByText(film.title).first()).toBeVisible();
  });

  await test.step("she turns on the switch, and the visitor gets the page a username nobody has gets", async () => {
    await page.goto("/profile/account");
    const hide = page.getByRole("switch", { name: "Hide my profile from people without an account" });
    await expect(hide).not.toBeChecked();
    const saved = nextWrite(page, "/api/v1/me/profile/visitors", "PUT");
    await hide.click();
    expect((await saved).status()).toBe(200);
    await expect(hide).toBeChecked();

    await visitor.goto(`/@${mara.username}`);
    await expect(visitor.getByRole("main").getByText(NOT_HERE)).toBeVisible();
    expect(await visitor.content()).not.toContain(mara.name);
    // A person with an account still reads it.
    await tesss.goto(`/@${mara.username}`);
    await expect(tesss.getByRole("heading", { level: 1, name: mara.name })).toBeVisible();
    await expect(tesss.getByRole("main").getByText(HERS)).toBeVisible();
  });

  await test.step("she deletes her account, and is signed out", async () => {
    await page.getByRole("button", { name: "Delete account" }).click();
    const window = page.getByRole("dialog");
    await page.getByLabel(`Type ${mara.username} to confirm`).fill(mara.username);
    const deleted = nextWrite(page, "/api/v1/me", "DELETE");
    await window.getByRole("button", { name: "Delete account" }).click();
    expect((await deleted).ok()).toBe(true);
    await expect(window.getByText("You’re signed out.")).toBeVisible();
    await window.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL("/join");
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/join/);
  });

  await test.step("nothing of hers is left: her profile, her review and the follow are gone for everyone", async () => {
    expect(await walk.sql`select 1 from profiles where username = ${mara.username}`).toEqual([]);
    expect(await walk.sql`select 1 from auth.users where id = ${marasId}`).toEqual([]);
    expect(await walk.sql`select 1 from logs where user_id = ${marasId}`).toEqual([]);
    expect(await walk.sql`select 1 from follows where followee_id = ${marasId} or follower_id = ${marasId}`).toEqual([]);

    await tesss.goto(`/@${mara.username}`);
    await expect(drawn(tesss).getByText(NOT_HERE)).toBeVisible();
    await tesss.goto(filmPath(film));
    await expect(tesss.locator("#reviews").getByText(THEIRS)).toBeVisible();
    await expect(tesss.getByText(HERS)).toHaveCount(0);
    await visitor.goto(`/@${mara.username}`);
    await expect(visitor.getByRole("main").getByText(NOT_HERE)).toBeVisible();
  });

  await test.step("the other person’s account is exactly as it was, for her and for a visitor", async () => {
    expect(await walk.sql`select to_jsonb(logs)::text as row from logs where user_id = ${await walk.idOf(tess)}`).toEqual(tessBefore);
    await tesss.goto("/profile");
    await expect(tesss.getByText(`@${tess.username}`).first()).toBeVisible();
    await expect(tesss.getByText("1 film logged")).toBeVisible();
    await tesss.goto("/profile/following");
    await expect(drawn(tesss).getByText("You’re not following anyone.")).toBeVisible();
    await visitor.goto(`/@${tess.username}`);
    await expect(visitor.getByRole("heading", { level: 1, name: tess.name })).toBeVisible();
    await expect(visitor.getByRole("main").getByText(film.title).first()).toBeVisible();
  });
});
