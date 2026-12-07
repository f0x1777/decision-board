import { test, expect } from "@playwright/test";

const VIEWS = ["inbox", "overview", "analytics", "models", "team", "roadmap", "log", "settings"];
const WIDTHS = [375, 720, 1280];
const THEMES = ["light", "dark"];

for (const view of VIEWS) {
  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      test(`${view} at ${width}px in ${theme} mode`, async ({ page }) => {
        const consoleErrors = [];

        page.on("console", (msg) => {
          if (msg.type() === "error") {
            consoleErrors.push(msg.text());
          }
        });

        page.on("pageerror", (err) => {
          consoleErrors.push(err.message);
        });

        await page.setViewportSize({ width, height: 800 });

        if (theme === "dark") {
          await page.emulateMedia({ colorScheme: "dark" });
        } else {
          await page.emulateMedia({ colorScheme: "light" });
        }

        await page.goto(`/#${view}`);

        await page.waitForSelector(".app");

        await page.waitForFunction(
          () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
          { timeout: 10000 }
        );

        const docWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        const viewportWidth = await page.evaluate(() => window.innerWidth);

        expect(
          docWidth,
          `Horizontal overflow detected: document width (${docWidth}) > viewport width (${viewportWidth})`
        ).toBeLessThanOrEqual(viewportWidth);

        expect(
          consoleErrors,
          `Console errors detected: ${consoleErrors.join(", ")}`
        ).toHaveLength(0);

        const themeAttr = await page.evaluate(() =>
          document.documentElement.getAttribute("data-theme")
        );
        expect(themeAttr).toBe(theme);
      });
    }
  }
}

test("navigation between views works", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await page.waitForSelector(".app");
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 }
  );

  const navViews = ["inbox", "overview", "analytics", "models", "team", "roadmap", "log"];
  for (const view of navViews) {
    const link = page.locator(`nav a[href="#${view}"], nav a[href$="/${view}"]`).first();
    await link.click();
    await page.waitForURL(new RegExp(`#(?:/p/[^/?#]+/)?${view}(?:$|[/?])`), { timeout: 5000 });
  }

  const settingsLink = page.locator(`a[href="#settings"], a[href$="/settings"]`).first();
  await settingsLink.click();
  await page.waitForURL(/#(?:\/p\/[^/?#]+\/)?settings(?:$|[/?])/, { timeout: 5000 });
});

test("inbox shows items", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#inbox");

  await page.waitForSelector(".app");
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 }
  );

  const items = await page.locator(".item").count();
  expect(items).toBeGreaterThan(0);
});

test("command palette opens with keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");

  await page.waitForSelector(".app");
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 }
  );

  await page.keyboard.press("Control+k");

  await expect(page.locator(".pal")).toBeVisible();
});

test("deep link to item works", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#inbox/PLT-12");

  await page.waitForSelector(".app");
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 }
  );

  const readPane = page.locator(".read");
  await expect(readPane).toContainText("PLT-12");
});
