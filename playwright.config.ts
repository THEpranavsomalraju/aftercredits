import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a real browser clicking through the real app.
// Run them with `npm run test:e2e`.
export default defineConfig({
  testDir: "tests/e2e",
  // On GitHub a stray `test.only` fails the run, and a flaky test gets one retry.
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:3000",
    // Keeps a recording of a failed test so we can see what went wrong.
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Starts the app for the tests. If you already have `npm run dev` open, it uses that.
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
  },
});
