import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";
import { WITH_TMDB_PORT } from "../../playwright.account.config";
import { createAccount, expect, test, type Person, type Walk } from "./whole-path";

// Every public review is read by the review check, however it became public (#372): a file's reviews once they
// are published, and a private review published from its own screen. A private review is never sent.
//
// This is the one file of tests where the check itself runs. It is walked on the copy of the site that has a
// made-up key (WITH_TMDB_PORT in playwright.account.config.ts), and the model is made up too
// (tests/account/fake-review-check.mts): it puts a text of more than SPECIFIC_FROM_WORDS words in Reviews and a
// shorter one in Thoughts. No request leaves the machine.
//
// The export is the made-up one the Letterboxd path uses (tests/account/letterboxd-export). It has two reviews.

const CHECKED = `http://localhost:${WITH_TMDB_PORT}`;
const EXPORT = join(__dirname, "letterboxd-export");
const KNOWN_TO_TMDB = (JSON.parse(readFileSync(join(__dirname, "made-up-tmdb.json"), "utf8")) as { films: { id: number; title: string }[] }).films;

/** The made-up model's rule, as tests/account/fake-review-check.mts has it. That file is loaded into the site, never into a test. */
const SPECIFIC_FROM_WORDS = 10;

/** The two reviews in the export, and where the made-up model puts each. */
const LONG = "The crossing takes the whole film, and it should. I sat through the credits.";
const SHORT = "All that glass, and nobody throws a stone.";

function exportZip() {
  const names = readdirSync(EXPORT).filter((name) => name.endsWith(".csv"));
  const files = Object.fromEntries(names.map((name) => [name, new Uint8Array(readFileSync(join(EXPORT, name)))]));
  return { name: "letterboxd-wp_made_up-2024-05-12.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync(files)) };
}

/** A person's reviews as the account holds them, each with what the check stored for it: null when it stored nothing. */
const reviewsOf = (walk: Walk, person: Person) =>
  walk.sql<{ id: string; review: string; private: boolean; status: string | null; passes: boolean | null }[]>`
    select logs.id, logs.review, logs.review_private as private, review_checks.status, review_checks.passes
    from logs join profiles on profiles.id = logs.user_id left join review_checks on review_checks.log_id = logs.id
    where username = ${person.username} and review <> '' order by review`;

test("a file's reviews are checked once they are published, and a private review when its own screen publishes it", async ({ walk }) => {
  expect(LONG.split(/\s+/).length).toBeGreaterThan(SPECIFIC_FROM_WORDS);
  expect(SHORT.split(/\s+/).length).toBeLessThanOrEqual(SPECIFIC_FROM_WORDS);
  const ada = walk.person("rc", "Ada Lindgren");
  const page = await walk.device();
  await walk.shared(2, KNOWN_TO_TMDB.map((one) => one.id), async () => {});
  const rows = () => reviewsOf(walk, ada);

  await test.step("the import keeps the file's two reviews private, and nothing private is sent to the check", async () => {
    await createAccount(page, ada);
    await page.goto(`${CHECKED}/import`);
    await page.locator('input[type="file"]').setInputFiles(exportZip());
    await expect(page.getByText("Matched 14 of 15 films.")).toBeVisible();
    await page.getByRole("button", { name: "Keep these films" }).click();
    await expect(page.getByText("2 reviews are private. You can publish them from your log.")).toBeVisible();

    // A visit asks about whatever waits. Nothing does: both reviews are private.
    await page.goto(`${CHECKED}/profile/log`);
    await expect(page.getByText("2 reviews are private.")).toBeVisible();
    expect(await rows()).toEqual([
      { id: expect.any(String), review: SHORT, private: true, status: null, passes: null },
      { id: expect.any(String), review: LONG, private: true, status: null, passes: null },
    ]);
  });

  await test.step("“Publish them all” publishes both, and each is checked: one sits in Reviews and one in Thoughts", async () => {
    await page.getByRole("button", { name: "Publish them all" }).click();
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("2 reviews published.")).toBeVisible();
    await expect.poll(rows).toEqual([
      { id: expect.any(String), review: SHORT, private: false, status: "checked", passes: false },
      { id: expect.any(String), review: LONG, private: false, status: "checked", passes: true },
    ]);

    const [short, long] = await rows();
    await page.goto(`${CHECKED}/reviews/${long.id}`);
    await expect(page.getByRole("heading", { name: "In Reviews" })).toBeVisible();
    await page.goto(`${CHECKED}/reviews/${short.id}`);
    await expect(page.getByRole("heading", { name: "In Thoughts" })).toBeVisible();
    await expect(page.getByText("It doesn’t point to anything in the film.")).toBeVisible();
  });

  await test.step("“Make this review private” takes away what the check stored, and “Publish this review” has it checked again", async () => {
    const [short] = await rows();
    await page.getByRole("button", { name: "Make this review private" }).click();
    await expect(page.getByRole("button", { name: "Publish this review" })).toBeVisible();
    await expect.poll(async () => (await rows())[0]).toEqual({ id: short.id, review: SHORT, private: true, status: null, passes: null });
    await expect(page.getByRole("heading", { name: "In Thoughts" })).toHaveCount(0);

    await page.getByRole("button", { name: "Publish this review" }).click();
    await expect.poll(async () => (await rows())[0]).toEqual({ id: short.id, review: SHORT, private: false, status: "checked", passes: false });
    // The screen asks for the check's answer a moment after the save. Opened again, it has it at once.
    await page.reload();
    await expect(page.getByRole("heading", { name: "In Thoughts" })).toBeVisible();
  });
});
