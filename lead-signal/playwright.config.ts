import { defineConfig, devices } from "@playwright/test";

process.env.LEAD_SIGNAL_DB_PATH = ".data/e2e.db";
process.env.PLAYWRIGHT_BROWSERS_PATH = ".cache/ms-playwright";
process.env.LIGHTHOUSE_ENABLED = "false";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  retries: 0,
  reporter: "line",
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
