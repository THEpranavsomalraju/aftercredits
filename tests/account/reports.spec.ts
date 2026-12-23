import { expect, test, type APIResponse, type Page } from "@playwright/test";
import postgres from "postgres";

// Sign-ins are limited by network address (RATE_LIMITS in lib/config.ts). Each file of these tests signs in from a
// made-up address of its own, so one file cannot use up another's sign-ins.
test.use({ extraHTTPHeaders: { "x-real-ip": "203.0.113.18" } });

// Reporting, and what an admin does about a report, on the site as it runs: the real sign-in gate (proxy.ts) in
// front of the real routes. See playwright.account.config.ts, which starts this copy with one admin, Odile.
// There are no screens for any of this yet, so each person's own browser asks the routes. Everyone is made up.

const sql = postgres(process.env.TEST_DATABASE_URL!);
test.afterAll(() => sql.end());

const ADMIN_EMAIL = "odile@example.com";

/** Signs a new person in and gives them a username, which is the first part of their email. */
async function join(page: Page, email: string) {
  await page.goto("/profile");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("made-up-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("Username").fill(email.split("@")[0]);
  await page.getByLabel("Name", { exact: true }).fill("Someone");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/profile");
}

/** An answer without the one thing Next writes differently into every page it serves. */
async function pageOf(response: APIResponse): Promise<{ status: number; type: string; body: string }> {
  const body = (await response.text()).replace(/__next_r="[^"]*"/g, "").replace(/nonce="[^"]*"/g, "");
  return { status: response.status(), type: response.headers()["content-type"] ?? "", body };
}

test("a report reaches an admin, who removes the review and closes it, and anyone else gets the missing-address page at every admin route", async ({ page, browser }) => {
  // Nell writes a review. Rita reads it and reports it, and Nell.
  const nell = await (await browser.newContext()).newPage();
  await join(nell, "nell@example.com");
  await sql`insert into films (tmdb_id, title, year, release_date) values (930001, 'Salt Road', 2019, '2019-03-01') on conflict (tmdb_id) do nothing`;
  const [{ id: review }] = await sql`
    insert into logs (user_id, film_id, watched_on, rating, review)
    select p.id, f.id, '2026-12-20', 0.5, 'Everyone who likes this is a fool.' from profiles p, films f
    where p.username = 'nell' and f.tmdb_id = 930001 returning logs.id`;

  await join(page, "rita@example.com");
  const rita = page.request;
  expect((await rita.get(`/api/v1/reviews/${review}`)).status()).toBe(200);

  const first = await rita.post("/api/v1/reports", { data: { target: { type: "review", id: review }, reason: "Calls people names." } });
  expect(first.status()).toBe(201);
  const { report } = (await first.json()) as { report: { id: string; targetType: string; status: string } };
  expect(report).toMatchObject({ targetType: "review", status: "open" });
  // The same report again is the one that was there.
  const again = await rita.post("/api/v1/reports", { data: { target: { type: "review", id: review }, reason: "Once more." } });
  expect(again.status()).toBe(200);
  expect(await again.json()).toEqual({ report });
  expect((await rita.post("/api/v1/reports", { data: { target: { type: "person", username: "nell" }, reason: "And them." } })).status()).toBe(201);
  // A report on a review that was never written is answered the same way.
  const never = "00000000-0000-4000-8000-000000000404";
  expect((await rita.post("/api/v1/reports", { data: { target: { type: "review", id: never }, reason: "Calls people names." } })).status()).toBe(201);
  // Nobody reports themself.
  expect((await rita.post("/api/v1/reports", { data: { target: { type: "person", username: "rita" }, reason: "Me." } })).status()).toBe(400);

  // To Rita and to Nell, each admin route is the page an address with no route gets: the same status, the same
  // content type and the same page, by every method, as a name no route has, here and anywhere else on the site.
  // (Not the same headers: Next names the hand-over in one, at every address under /api/v1/admin, route or not.)
  const routes = [
    "/api/v1/admin/reports",
    `/api/v1/admin/reports/${report.id}/close`,
    `/api/v1/admin/reviews/${review}/remove`,
  ];
  for (const person of [rita, nell.request]) {
    for (const route of routes) {
      const noRoute = route.replace("/admin/re", "/admin/xe");
      const elsewhere = route.replace("/admin/", "/admix/");
      for (const method of ["GET", "POST", "DELETE"]) {
        const [hidden, mistyped, outside] = [
          await pageOf(await person.fetch(route, { method, data: { outcome: "no-action" } })),
          await pageOf(await person.fetch(noRoute, { method, data: { outcome: "no-action" } })),
          await pageOf(await person.fetch(elsewhere, { method, data: { outcome: "no-action" } })),
        ];
        expect(hidden.status, `${method} ${route}`).toBe(404);
        expect(hidden.type).toContain("text/html");
        expect(hidden.body.replaceAll(route, "…"), `${method} ${route}`).toBe(mistyped.body.replaceAll(noRoute, "…"));
        expect(hidden.body.replaceAll(route, "…"), `${method} ${route}`).toBe(outside.body.replaceAll(elsewhere, "…"));
        expect(mistyped.status).toBe(404);
        expect(outside.status).toBe(404);
      }
    }
  }
  // The same when a letter of the address is spelled as a percent and two digits, which Next reads as the letter.
  for (const spelled of ["/api/v1/%61dmin/reports", "/api/v1/%61%64%6D%69%6E/reports"]) {
    const [hidden, missing] = [await pageOf(await rita.get(spelled)), await pageOf(await rita.get("/api/v1/admix/reports"))];
    expect(hidden.status, spelled).toBe(404);
    expect(hidden.type, spelled).toBe(missing.type);
    expect(hidden.type).toContain("text/html");
    expect(hidden.body.replaceAll(spelled, "…").replaceAll("/api/v1/admin/reports", "…"), spelled).toBe(missing.body.replaceAll("/api/v1/admix/reports", "…"));
  }

  // Nothing was done by any of that.
  expect(await sql`select status from reports where id = ${report.id}`).toEqual([{ status: "open" }]);
  expect(await sql`select review_removed_at from logs where id = ${review}`).toEqual([{ review_removed_at: null }]);

  // Odile is the admin. She reads the report, with who made it and the words it is about.
  const odilePage = await (await browser.newContext()).newPage();
  await join(odilePage, ADMIN_EMAIL);
  const odile = odilePage.request;
  const open = await odile.get("/api/v1/admin/reports");
  expect(open.status()).toBe(200);
  const { reports } = (await open.json()) as { reports: { id: string }[] };
  expect(reports.find((one) => one.id === report.id)).toMatchObject({
    reporter: { username: "rita" },
    reason: "Calls people names.",
    target: { type: "review", id: review, review: { words: "shown", text: "Everyone who likes this is a fool.", writer: { username: "nell" }, removed: false } },
  });

  // While the review is up she cannot close the report as removed.
  expect((await odile.post(`/api/v1/admin/reports/${report.id}/close`, { data: { outcome: "review-removed" } })).status()).toBe(400);

  // She removes the review. Rita cannot read it from the next request, and Nell still has her own words.
  const removed = await odile.post(`/api/v1/admin/reviews/${review}/remove`);
  expect(removed.status()).toBe(200);
  expect(await removed.json()).toMatchObject({ review: { id: review } });
  expect((await rita.get(`/api/v1/reviews/${review}`)).status()).toBe(404);
  expect((await nell.request.get(`/api/v1/reviews/${review}`)).status()).toBe(200);
  // Only the words: the log and its rating are as they were.
  expect(await sql`select rating::float8 as rating, review from logs where id = ${review}`).toEqual([{ rating: 0.5, review: "Everyone who likes this is a fool." }]);

  // And closes the report with what she decided.
  const closed = await odile.post(`/api/v1/admin/reports/${report.id}/close`, { data: { outcome: "review-removed" } });
  expect(closed.status()).toBe(200);
  expect(await closed.json()).toEqual({ report: { id: report.id, status: "closed" } });
  const after = (await (await odile.get("/api/v1/admin/reports")).json()) as { reports: { id: string }[] };
  expect(after.reports.some((one) => one.id === report.id)).toBe(false);
});
