import { defineConfig, devices } from "@playwright/test";

// Browser tests of the site as it is live: people sign in, and their profiles are in a database.
// Run them with `npm run test:account`, which starts a temporary Postgres first. They need no keys and touch no
// Supabase project: tests/account/fake-auth.mts stands in for Supabase's sign-in. It needs Go.
const AUTH_PORT = "3101";
const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl) throw new Error("Run these with: npm run test:account");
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
      env: {
        NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${AUTH_PORT}`,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "made-up",
        DATABASE_URL: databaseUrl,
        ADMIN_USER_IDS: Object.values(ADMINS).join(","),
      },
    },
  ],
});
