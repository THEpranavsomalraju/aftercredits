import { expect, test, type Page } from "@playwright/test";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.17" } });

// A person's profile from the first sign-in on, with accounts and a database. See playwright.account.config.ts.
// Every test uses people and usernames of its own, because they share one database.

async function signIn(page: Page, email: string, path = "/films") {
  // A signed-out person who opens a page is sent to /join, which remembers it.
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function chooseName(page: Page, username: string, name: string) {
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
}

const welcome = (page: Page) => page.getByRole("heading", { name: "Choose your name" });

test("a new person chooses a username once, and another person cannot have it", async ({ page, browser }) => {
  await signIn(page, "ada@example.com");
  await expect(welcome(page)).toBeVisible();
  await chooseName(page, "ada", "Ada");
  await expect(page).toHaveURL("/films");

  const elsewhere = await browser.newPage();
  await signIn(elsewhere, "ben@example.com");
  await chooseName(elsewhere, "ada", "Ben");
  await expect(elsewhere.getByText("That username is taken. Choose another.")).toBeVisible();
  await chooseName(elsewhere, "ben", "Ben");
  await expect(elsewhere).toHaveURL("/films");

  // Coming back, from another browser, they go straight to the page they asked for.
  const later = await (await browser.newContext()).newPage();
  await signIn(later, "ada@example.com");
  await expect(later).toHaveURL("/films");
  await later.goto("/profile");
  await expect(later.getByText("@ada")).toBeVisible();
});

test("a person who leaves the welcome step is sent back, and gets a random username when they skip", async ({ page }) => {
  await signIn(page, "cleo@example.com");
  await expect(welcome(page)).toBeVisible();
  await page.goto("/people");
  await expect(page).toHaveURL("/welcome?next=%2Fpeople");

  await page.getByRole("button", { name: "Do this later" }).click();
  await expect(page).toHaveURL("/people");
  await page.goto("/profile");
  await expect(page.getByText(/^@[a-z]+_[a-z]+(_\d+)?$/)).toBeVisible();
});

test("two people on one browser never see each other's profile, or one the browser kept from before", async ({ page }) => {
  await page.goto("/join");
  const kept = JSON.stringify({ username: "from_before", displayName: "From Before", about: "" });
  await page.evaluate((profile) => localStorage.setItem("profile:v1", profile), kept);

  await signIn(page, "dora@example.com");
  await expect(welcome(page)).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveValue("");
  await chooseName(page, "dora", "Dora");
  await expect(page).toHaveURL("/films");
  await page.goto("/profile/account");
  await page.getByRole("button", { name: "Sign out" }).click();

  await signIn(page, "elif@example.com");
  await expect(welcome(page)).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveValue("");
  await chooseName(page, "elif", "Elif");
  await expect(page).toHaveURL("/films");
  await page.goto("/profile");
  await expect(page.getByText("@elif")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("profile:v1"))).toBe(kept);
});

test("what is changed in Edit profile is there after a reload", async ({ page }) => {
  await signIn(page, "finn@example.com", "/profile");
  await chooseName(page, "finn", "Finn");
  await expect(page).toHaveURL("/profile");
  await page.getByRole("button", { name: "Edit profile" }).click();
  await page.getByLabel("Pronouns, if you want them").fill("they / them");
  await page.getByLabel("Link, if you want one").fill("finn.example/writing");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.reload();
  await expect(page.getByText("they / them")).toBeVisible();
  await expect(page.getByRole("link", { name: /finn\.example\/writing/ })).toHaveAttribute("href", "https://finn.example/writing");
});

test("a person holding a file goes back to the film they came from, and to the import screen when they came from none", async ({ browser }) => {
  for (const [email, path, end] of [
    ["gus@example.com", "/films/pears", "/films/pears"],
    // "/" is the first visitor's home page now (#261), so a person who came from no page signs in at /join itself.
    ["hana@example.com", "/join", "/import"],
  ]) {
    const page = await (await browser.newContext()).newPage();
    await page.goto("/try");
    await page.getByLabel("Choose a file").setInputFiles({
      name: "ratings.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Date,Name,Year,Rating\n2026-01-02,A Made-up Film,2019,4\n"),
    });
    // The file is held once it is in the browser's own database.
    await expect.poll(() => page.evaluate(heldFiles)).toBe(1);

    await signIn(page, email, path);
    await expect(welcome(page)).toBeVisible();
    await expect(page.getByText("Your films come next.")).toBeVisible({ visible: end === "/import" });
    await chooseName(page, email.split("@")[0], "Someone");
    await expect(page).toHaveURL(end);
  }
});

/** How many files wait in this browser for the import screen. See lib/import/held-store.ts. */
function heldFiles(): Promise<number> {
  return new Promise((resolve) => {
    const request = indexedDB.open("held-import");
    // Looking must not make the database, or the app would find it without its store.
    request.onupgradeneeded = () => request.transaction!.abort();
    request.onerror = () => resolve(0);
    request.onsuccess = () => {
      const database = request.result;
      const count = database.transaction("held").objectStore("held").count();
      count.onsuccess = () => {
        database.close();
        resolve(count.result);
      };
    };
  });
}
