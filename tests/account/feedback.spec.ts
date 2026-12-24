import { expect, test, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.83" } });

// "Report a problem" on the site as it runs (#283): the link at the foot of a page, the window, what the database
// keeps, and the admins' screen. See playwright.account.config.ts, which starts this copy with the admin this
// file signs in as. Everyone is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const ADMIN_EMAIL = "feedback_admin@example.com";

/** Signs a new person in and gives them a username, which is the first part of their email. */
async function join(page: Page, email: string, path: string) {
  // A signed-out person who opens a page is sent to /join, which remembers it.
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(path);
}

test("a person reports a problem from the foot of a page, and only an admin reads it", async ({ page, browser }) => {
  const words = "The posters on this page never load.\n<b>Not bold</b>, and nothing else is either.";

  await join(page, "petra@example.com", "/films?order=newest");
  await page.getByRole("contentinfo").getByRole("button", { name: "Report a problem" }).click();
  const window = page.getByRole("dialog", { name: "Report a problem" });
  const send = window.getByRole("button", { name: "Send" });
  // Nothing to send yet.
  await expect(send).toBeDisabled();
  await window.getByLabel("What happened, or what you’d change").fill(words);

  // The kind is a choice a person can take back.
  const broken = window.getByRole("button", { name: "Something is broken" });
  const change = window.getByRole("button", { name: "Something I’d change" });
  await change.click();
  await expect(change).toHaveAttribute("aria-pressed", "true");
  await change.click();
  await expect(change).toHaveAttribute("aria-pressed", "false");
  await broken.click();
  await expect(broken).toHaveAttribute("aria-pressed", "true");
  await expect(window.getByText("Halation is in beta.")).toBeVisible();

  await send.click();
  const sent = page.getByRole("dialog", { name: "Sent" });
  await expect(sent.getByRole("status")).toHaveText(words);

  // The database has it, with who sent it and the page they were on.
  expect(await sql`select p.username, f.kind, f.message, f.page from feedback f join profiles p on p.id = f.user_id`).toEqual([
    { username: "petra", kind: "broken", message: words, page: "/films?order=newest" },
  ]);

  // Closed and opened again, the window is empty.
  await sent.getByRole("button", { name: "Close" }).click();
  await page.getByRole("contentinfo").getByRole("button", { name: "Report a problem" }).click();
  await expect(window.getByLabel("What happened, or what you’d change")).toHaveValue("");
  await expect(broken).toHaveAttribute("aria-pressed", "false");
  await window.getByRole("button", { name: "Cancel" }).click();

  // A second one with no kind, from another page.
  await page.goto("/profile");
  await page.getByRole("contentinfo").getByRole("button", { name: "Report a problem" }).click();
  await window.getByLabel("What happened, or what you’d change").fill("A way to sort the log by rating.");
  await send.click();
  await expect(sent.getByRole("status")).toHaveText("A way to sort the log by rating.");

  // To Petra the admins' screen is not there.
  expect((await page.request.get("/admin/feedback")).status()).toBe(404);

  // The admin reads both, the newest first, each as text.
  const admin = await (await browser.newContext()).newPage();
  await join(admin, ADMIN_EMAIL, "/admin/feedback");
  await expect(admin.getByRole("heading", { name: "Feedback" })).toBeVisible();
  const messages = admin.getByRole("main").getByRole("listitem");
  await expect(messages).toHaveCount(2);
  await expect(messages.nth(0)).toContainText("@petra");
  await expect(messages.nth(0)).toContainText("A way to sort the log by rating.");
  await expect(messages.nth(0).getByRole("link", { name: "/profile" })).toHaveAttribute("href", "/profile");
  await expect(messages.nth(1)).toContainText("Something is broken");
  await expect(messages.nth(1)).toContainText("<b>Not bold</b>, and nothing else is either.");
  await expect(messages.nth(1).locator("b")).toHaveCount(0);
  await expect(messages.nth(1).getByRole("link", { name: "/films?order=newest" })).toHaveAttribute("href", "/films?order=newest");

  // What Petra sent goes when her account does.
  await sql`delete from auth.users where id in (select id from profiles where username = 'petra')`;
  await admin.reload();
  await expect(admin.getByText("Nothing sent yet")).toBeVisible();
});
