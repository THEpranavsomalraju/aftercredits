import { defineConfig, devices } from "@playwright/test";

// Browser tests of the site as it is live: people sign in, and their profiles are in a database.
// Run them with `npm run test:account`, which starts a temporary Postgres first. They need no keys and touch no
// Supabase project: tests/account/fake-auth.mts stands in for Supabase's sign-in. It needs Go.
const AUTH_PORT = "3101";
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error("Run these with: npm run test:account");

// To chase a test that fails now and then: `ONLY=whole-path REPEAT=10 npm run test:account` runs the files with
// "whole-path" in their names, each test ten times. A test must use people and films of its own on every run for
// that to work, as the whole-path tests do (tests/account/whole-path.ts). See CONTRIBUTING.md.
const only = process.env.ONLY;
const repeat = Number(process.env.REPEAT ?? 1);

/**
 * A second copy of the same build, for the one path that needs TMDB: importing a Letterboxd export, whose films are
 * found by title (tests/account/whole-path-letterboxd.spec.ts). It has a made-up token, and every question it asks
 * TMDB is answered inside it by tests/account/fake-tmdb.mts, so nothing leaves the machine. Every other test runs on
 * the first copy, which has no token, as on GitHub. Both share the database and the sign-in, and a browser's
 * sign-in on one is good on the other, because both are "localhost".
 *
 * It is also the one copy where the review check is on (tests/account/review-check-waiting.spec.ts): it has a
 * made-up key, and the model's address is a name that leads nowhere, which tests/account/fake-review-check.mts
 * answers inside the copy. No test asks the real model. The first copy has no key, so nothing is checked there.
 */
export const WITH_TMDB_PORT = "3102";

const appEnv = {
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${AUTH_PORT}`,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "made-up",
  DATABASE_URL: databaseUrl,
  // Said, and empty, so a key in a laptop's .env.local or shell is never read: the review check is off unless a
  // copy below turns it on with a made-up key.
  ANTHROPIC_API_KEY: "",
};
/**
 * The admins of this copy of the site, each with the one file of tests that signs in as them, so no two files
 * give the same person a username: tests/account/reports.spec.ts, then tests/account/reviews-thoughts.spec.ts, then
 * tests/account/feedback.spec.ts, then tests/account/block-report.spec.ts.
 * All of it is made up.
 */
const ADMINS = {
  "odile@example.com": "0d11e000-0000-4000-8000-00000000ad31",
  "appeals_admin@example.com": "a99ea150-0000-4000-8000-00000000ad32",
  "feedback_admin@example.com": "feedbac0-0000-4000-8000-00000000ad33",
  "reports_admin@example.com": "be90a750-0000-4000-8000-00000000ad34",
};

export default defineConfig({
  testDir: "tests/account",
  ...(only && { testMatch: `**/*${only}*.spec.ts` }),
  repeatEach: repeat,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://localhost:3100" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node tests/account/fake-auth.mts",
      url: `http://127.0.0.1:${AUTH_PORT}`,
      env: { AUTH_PORT, TEST_DATABASE_URL: databaseUrl, ADMINS: JSON.stringify(ADMINS) },
    },
    {
      command: "npm run build && npm run start -- --port 3100",
      url: "http://localhost:3100/join",
      timeout: 180_000,
      env: { ...appEnv, ADMIN_USER_IDS: Object.values(ADMINS).join(",") },
    },
    {
      // Started once the first copy answers, so the build is there.
      command: `npm run start -- --port ${WITH_TMDB_PORT}`,
      url: `http://localhost:${WITH_TMDB_PORT}/join`,
      env: {
        ...appEnv,
        TMDB_READ_TOKEN: "made-up",
        ANTHROPIC_API_KEY: "made-up",
        ANTHROPIC_BASE_URL: "http://review-check.invalid",
        NODE_OPTIONS: "--import=./tests/account/fake-tmdb.mts --import=./tests/account/fake-review-check.mts",
      },
    },
  ],
});
