import { expect, test, type Page } from "@playwright/test";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.16" } });

// Nobody is shown a page for a moment and then moved to another. Where a person belongs is decided before
// anything is sent: the answer to the request is a redirect, never the wrong page with a jump inside it.
// Every test uses people and usernames of its own, because they share one database.

async function signIn(page: Page, email: string) {
  await page.goto("/join");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

const welcome = (page: Page) => page.getByRole("heading", { name: "Choose your name" });

/** The answer to a request for `path` itself, before any redirect is followed: its status and where it sends the person. */
async function answerTo(page: Page, path: string) {
  const response = await page.request.get(path, { maxRedirects: 0 });
  const location = response.headers().location;
  const to = location ? new URL(location, "http://localhost:3100") : null;
  return { status: response.status(), to: to && to.pathname + to.search, body: await response.text() };
}

/**
 * Watches every document the page loads from now on. `seen` fills with the name of each watched element that
 * was ever in a document, even for one frame.
 */
async function watchFor(page: Page, elements: Record<string, string>) {
  const seen = new Set<string>();
  await page.exposeFunction("sawElement", (name: string) => void seen.add(name));
  await page.addInitScript((watched) => {
    const look = () => {
      for (const [name, selector] of Object.entries(watched)) {
        if (document.querySelector(selector)) void (window as unknown as { sawElement: (name: string) => void }).sawElement(name);
      }
    };
    new MutationObserver(look).observe(document, { childList: true, subtree: true });
    look();
  }, elements);
  return seen;
}

/** The shell around every signed-in page (app/(app)/layout.tsx), and the two screens outside it. */
const SHELL = "#content";
const JOIN_FORM = "input[type=password]";
const WELCOME_SCREEN = 'main[aria-label="Loading"]';

test("a person who is not signed in is answered with a redirect, and never gets a page that needs an account", async ({ page }) => {
  for (const [path, join] of [
    ["/profile", "/join?next=%2Fprofile"],
    ["/profile/account", "/join?next=%2Fprofile%2Faccount"],
    ["/profile/log?year=2025", "/join?next=%2Fprofile%2Flog%3Fyear%3D2025"],
    ["/films?sort=newest", "/join?next=%2Ffilms%3Fsort%3Dnewest"],
    ["/welcome", "/join?next=%2Fwelcome"],
  ]) {
    const answer = await answerTo(page, path);
    expect(answer.status, path).toBe(307);
    expect(answer.to, path).toBe(join);
    expect(answer.body, path).not.toContain('id="content"');
  }

  // "/" is theirs to open: the home page written for a first visitor (#261), which is not the signed-in shell.
  // tests/account/first-visitor-home.spec.ts opens it.
  const home = await answerTo(page, "/");
  expect(home.status).toBe(200);
  expect(home.body).toContain("You’re early");
  expect(home.body).not.toContain('aria-label="Main"');

  const seen = await watchFor(page, { shell: SHELL });
  await page.goto("/profile");
  await expect(page).toHaveURL("/join?next=%2Fprofile");
  await expect(page.getByLabel("Password")).toBeVisible();
  expect([...seen]).toEqual([]);
});

test("a person with no username is answered with a redirect to the welcome step, and never gets the page first", async ({ page }) => {
  await signIn(page, "noflash-new@example.com");
  await expect(welcome(page)).toBeVisible();

  for (const [path, step] of [
    ["/", "/welcome"],
    ["/profile", "/welcome?next=%2Fprofile"],
    ["/films?sort=newest", "/welcome?next=%2Ffilms%3Fsort%3Dnewest"],
  ]) {
    const answer = await answerTo(page, path);
    expect(answer.status, path).toBe(307);
    expect(answer.to, path).toBe(step);
    expect(answer.body, path).not.toContain('id="content"');
  }
  // The welcome step itself, and the pages anyone may open, are still theirs.
  expect((await answerTo(page, "/welcome")).status).toBe(200);
  expect((await answerTo(page, "/promises")).status).toBe(200);

  const seen = await watchFor(page, { shell: SHELL });
  await page.goto("/");
  await expect(page).toHaveURL("/welcome");
  await expect(welcome(page)).toBeVisible();
  await page.goto("/profile");
  await expect(page).toHaveURL("/welcome?next=%2Fprofile");
  await expect(welcome(page)).toBeVisible();
  expect([...seen]).toEqual([]);
});

test("a signed-in person with a username is answered with a redirect from the join page and the welcome step", async ({ page }) => {
  await signIn(page, "noflash-named@example.com");
  await page.getByLabel("Username").fill("noflash_named");
  await page.getByLabel("Name", { exact: true }).fill("No Flash");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.locator(SHELL)).toBeVisible();

  for (const [path, onward] of [
    ["/join", "/"],
    ["/join?next=%2Ffilms", "/"],
    ["/welcome", "/"],
    ["/welcome?next=%2Ffilms%3Fsort%3Dnewest", "/films?sort=newest"],
    // Never to another website, and never back to the welcome step.
    ["/welcome?next=%2F%2Fexample.com", "/"],
    ["/welcome?next=%2Fwelcome", "/"],
  ]) {
    const answer = await answerTo(page, path);
    expect(answer.status, path).toBe(307);
    expect(answer.to, path).toBe(onward);
  }
  // Their own pages are answered as before.
  expect((await answerTo(page, "/")).status).toBe(200);
  expect((await answerTo(page, "/profile")).status).toBe(200);

  const seen = await watchFor(page, { join: JOIN_FORM, welcome: WELCOME_SCREEN });
  await page.goto("/join");
  await expect(page).toHaveURL("/");
  await expect(page.locator(SHELL)).toBeVisible();
  await page.goto("/welcome?next=%2Fpeople");
  await expect(page).toHaveURL("/people");
  await expect(page.locator(SHELL)).toBeVisible();
  expect([...seen]).toEqual([]);
});
