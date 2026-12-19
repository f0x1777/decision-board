import { defineConfig } from "@playwright/test";

// PORT picks another port when 8000 is taken (PORT=8123 npx playwright test).
const port = Number(process.env.PORT) || 8000;
const origin = `http://localhost:${port}`;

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
    baseURL: origin,
    trace: "on-first-retry",
    // Existing smokes assume the first-run tour is already dismissed.
    storageState: {
      cookies: [],
      origins: [
        {
          origin,
          localStorage: [
          { name: "decision-board:onboarded", value: "1" },
          // The existing specs predate the compact default and look at every panel. density.spec.js opts back in.
          { name: "decision-board:density", value: "full" },
        ],
        },
      ],
    },
  },
  webServer: {
    command: `python3 -m http.server ${port}`,
    port,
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
