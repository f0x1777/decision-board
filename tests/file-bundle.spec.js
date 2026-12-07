import { test, expect } from "@playwright/test";
import path from "node:path";
import { pathToFileURL } from "node:url";

const fileUrl = pathToFileURL(path.resolve("decision-board.html")).href;

function documentUrl(url) {
  return url.split("#")[0].split("?")[0];
}

async function openBundle(page, { breakStorage = false } = {}) {
  const requests = [];
  const consoleErrors = [];
  page.on("request", (req) => requests.push(req.url()));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  if (breakStorage) {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() {
          throw new DOMException("localStorage is disabled", "SecurityError");
        },
      });
    });
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${fileUrl}#inbox`);
  await page.waitForSelector(".item", { timeout: 10000 });
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 },
  );

  const extra = requests.filter((url) => documentUrl(url) !== fileUrl);
  expect(extra, `Network requests: ${extra.join(", ")}`).toEqual([]);
  expect(consoleErrors, `Console errors: ${consoleErrors.join(", ")}`).toEqual([]);
  await expect(page.locator("nav a[aria-current='page']").first()).toContainText("Inbox");
  expect(await page.locator(".item").count()).toBeGreaterThan(0);
}

test("decision-board.html renders the inbox from disk with no network", async ({ page }) => {
  await openBundle(page);
  await expect(page.locator("#memory-banner")).toHaveCount(0);
});

test("decision-board.html shows the memory banner when localStorage throws", async ({ page }) => {
  await openBundle(page, { breakStorage: true });
  const banner = page.locator("#memory-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Not saved here");
  await expect(banner).toContainText("copy your answers before closing");
});
