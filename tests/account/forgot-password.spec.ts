import { expect, test, type Page } from "@playwright/test";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.47" } });

// Forgot password, and changing a password from Account (#340), with accounts and a database. See
// playwright.account.config.ts. No email is sent: the made-up sign-in server (fake-auth.mts) keeps the link an
// email would carry, and these tests read it from there.
// Every test uses people and usernames of its own, because they share one database.

const SENT = "If that email has an account, a link to set a new password is on its way.";
const NO_MATCH = "That email and password don’t match an account.";

async function signIn(page: Page, email: string, password = "made-up-password", path = "/profile/account") {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function chooseName(page: Page, username: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(username);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(`@${username}`)).toBeVisible();
}

async function signOut(page: Page) {
  await page.goto("/profile/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/join/);
}

/** The links "emailed" to this address so far. */
async function linksSentTo(page: Page, email: string): Promise<string[]> {
  const answer = await page.request.get(`http://127.0.0.1:3101/test/outbox?email=${encodeURIComponent(email)}`);
  return ((await answer.json()) as { links: string[] }).links;
}

/** Asks for a link from the join page, the way a person does. */
async function askForLink(page: Page, email: string) {
  await page.goto("/join");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Forgot password?" }).click();
  // What was typed is still there.
  await expect(page.getByLabel("Email")).toHaveValue(email);
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(SENT)).toBeVisible();
}

test("a person who forgot their password asks for a link, opens it, sets a new one, and only the new one signs in", async ({ page }) => {
  await signIn(page, "forgetful@example.com");
  await chooseName(page, "forgetful");
  await signOut(page);

  await askForLink(page, "forgetful@example.com");
  // The email is sent once the answer is out, so the link may take a moment.
  await expect.poll(() => linksSentTo(page, "forgetful@example.com")).toHaveLength(1);
  const [link] = await linksSentTo(page, "forgetful@example.com");
  expect(new URL(link).pathname).toBe("/auth/recover");

  await page.goto(link);
  await expect(page).toHaveURL("/join/new-password");
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
  await page.getByLabel("New password").fill("a brand new password");
  await page.getByRole("button", { name: "Save password" }).click();
  // Signed in, and sent on.
  await expect(page).toHaveURL("/");
  await page.goto("/profile/account");
  await expect(page.getByText("@forgetful")).toBeVisible();

  await signOut(page);
  await signIn(page, "forgetful@example.com", "made-up-password", "/join");
  await expect(page.getByText(NO_MATCH)).toBeVisible();
  await signIn(page, "forgetful@example.com", "a brand new password");
  await expect(page.getByText("@forgetful")).toBeVisible();

  // The same link a second time: it is used up, and the screen offers another.
  await signOut(page);
  await page.goto(link);
  await expect(page).toHaveURL("/join/new-password?link=expired");
  await expect(page.getByText("That link has expired or was already used. Ask for a new one.")).toBeVisible();
  await expect(page.getByLabel("New password")).toHaveCount(0);
  await page.getByLabel("Email").fill("forgetful@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  await expect.poll(() => linksSentTo(page, "forgetful@example.com")).toHaveLength(2);
});

test("an email with no account gets the same answer, and no link", async ({ page }) => {
  await askForLink(page, "nobody-has-this@example.com");
  // Long enough for a link to have been made, had there been one.
  await askForLink(page, "nobody-has-this@example.com");
  expect(await linksSentTo(page, "nobody-has-this@example.com")).toEqual([]);
});

test("the link carries the page the person was going to, through the welcome step for a person with no username", async ({ page }) => {
  await signIn(page, "unnamed_forgetful@example.com");
  await expect(page.getByRole("heading", { name: "Choose your name" })).toBeVisible();
  await page.context().clearCookies();

  await page.goto("/films");
  await expect(page).toHaveURL("/join?next=%2Ffilms");
  await page.getByLabel("Email").fill("unnamed_forgetful@example.com");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  await expect.poll(() => linksSentTo(page, "unnamed_forgetful@example.com")).toHaveLength(1);

  await page.goto((await linksSentTo(page, "unnamed_forgetful@example.com"))[0]);
  // No welcome step before the password is set.
  await expect(page).toHaveURL("/join/new-password?next=%2Ffilms");
  await page.getByLabel("New password").fill("a brand new password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page).toHaveURL("/welcome?next=%2Ffilms");
});

test("“Set a new password” opens for nobody without a link: a signed-in person goes to Account, a signed-out one to sign in", async ({ page }) => {
  await page.goto("/join/new-password");
  await expect(page).toHaveURL("/join");

  await signIn(page, "simply_in@example.com");
  await chooseName(page, "simply_in");
  await page.goto("/join/new-password");
  await expect(page).toHaveURL("/profile/account");
});

test("a person changes their password from Account with the current one, and their other browser is signed out", async ({ page, browser }) => {
  await signIn(page, "changer@example.com");
  await chooseName(page, "changer");
  const elsewhere = await browser.newPage({ extraHTTPHeaders: { "x-real-ip": "203.0.113.47" } });
  await signIn(elsewhere, "changer@example.com");
  await expect(elsewhere.getByText("@changer")).toBeVisible();

  await page.getByRole("button", { name: "Change password" }).click();
  const window = page.getByRole("dialog");
  await window.getByLabel("Current password").fill("not the password");
  await window.getByLabel("New password").fill("a brand new password");
  await window.getByRole("button", { name: "Change password" }).click();
  await expect(window.getByText("That isn’t your current password.")).toBeVisible();

  await window.getByLabel("Current password").fill("made-up-password");
  await window.getByLabel("New password").fill("a brand new password");
  await window.getByRole("button", { name: "Change password" }).click();
  await expect(window.getByRole("heading", { name: "Password changed" })).toBeVisible();
  await expect(window.getByText("Every other browser signed in to this account is signed out.")).toBeVisible();

  // This browser stays signed in. The other one does not.
  await page.reload();
  await expect(page.getByText("@changer")).toBeVisible();
  await elsewhere.reload();
  await expect(elsewhere).toHaveURL(/\/join/);

  await signOut(page);
  await signIn(page, "changer@example.com", "made-up-password", "/join");
  await expect(page.getByText(NO_MATCH)).toBeVisible();
  await signIn(page, "changer@example.com", "a brand new password");
  await expect(page.getByText("@changer")).toBeVisible();
});

test("an account made with Google has no “Change password”, and is told so only through the emailed link", async ({ page }) => {
  // The made-up sign-in server treats an email with "+google" in it as an account made with Google.
  await signIn(page, "gina+google@example.com");
  await chooseName(page, "gina_google");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change password" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Password", exact: true })).toHaveCount(0);
  await signOut(page);

  // The form says what it says to everyone.
  await askForLink(page, "gina+google@example.com");
  await expect.poll(() => linksSentTo(page, "gina+google@example.com")).toHaveLength(1);
  await page.goto((await linksSentTo(page, "gina+google@example.com"))[0]);
  await expect(page.getByText("This account signs in with Google and has no password. You’re signed in.")).toBeVisible();
  await expect(page.getByLabel("New password")).toHaveCount(0);
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL("/");
});
