import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.js",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? "github" : "list",
  timeout: 30000,
  use: {
    baseURL: "http://localhost:8000",
    trace: "on-first-retry",
    // Existing smokes assume the first-run tour is already dismissed.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:8000",
          localStorage: [{ name: "decision-board:onboarded", value: "1" }],
        },
      ],
    },
  },
  webServer: {
    command: "python3 -m http.server 8000",
    port: 8000,
    reuseExistingServer: !process.env.CI,
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
      },
    },
  ],
});
