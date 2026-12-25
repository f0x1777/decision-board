import { test, expect } from "@playwright/test";

async function ready(page) {
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("a lite board renders, stays quiet, and has an empty state on every sparse view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?data=data/lite-example.json#inbox");
  await ready(page);
  await expect(page).toHaveURL(/#inbox/);
  await expect(page.locator("[data-proj-switch]")).toHaveCount(0);
  await expect(page.locator(".item", { hasText: "Write down what the lamp did" })).toBeVisible();
  await expect(page.locator(".item", { hasText: "Decide the next measurement" })).toBeVisible();
  await expect(page.locator("[data-issues]")).toHaveCount(0);
  await expect(page.locator(".ws small.stale")).toHaveCount(0);

  await page.locator("nav[data-tour='views'] a[href='#overview']").click();
  await expect(page.locator("[data-kpi='needs']")).toContainText("need you");
  await page.locator("nav[data-tour='views'] a[href='#team']").click();
  await expect(page.getByText("No agents on this board")).toBeVisible();
  await page.locator("nav[data-tour='views'] a[href='#roadmap']").click();
  await expect(page.getByText("No dated items in this sprint")).toBeVisible();
  await page.locator("nav[data-tour='views'] a[href='#log']").click();
  await expect(page.getByText("Nothing logged yet")).toBeVisible();
  await page.locator("nav[data-tour='views'] a[href='#analytics']").click();
  await expect(page.locator(".empty")).toBeVisible();
  await page.locator("a.nav[href='#settings']").click();
  await expect(page.getByRole("heading", { name: "Sprint settings" })).toBeVisible();
  await expect(page.locator(".side")).toContainText("No lanes on this board.");
  await expect(page.locator(".side")).not.toContainText("null");
});

test("problems are listed as text and a valid item still renders", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/data/issues.json", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        project: { id: "notes", name: "Notes" },
        items: [
          { id: "OK-1", title: "Keep this one" },
          { title: "Missing an id" },
          { id: "BAD", title: "Bad status", status: "nope" },
          { id: "x y", title: "Bad id" },
        ],
      }),
    }),
  );
  await page.goto("/?data=data/issues.json#inbox");
  await ready(page);
  await expect(page.locator(".item", { hasText: "Keep this one" })).toBeVisible();
  const banner = page.locator(".banner[data-issues]");
  await expect(banner).toContainText("3 issues in board data");
  await banner.getByRole("button", { name: "View", exact: true }).click();
  await expect(banner).toContainText("/items/1/id");
  await expect(banner).toContainText("Item id is missing.");
  await expect(banner).toContainText("/items/2/status");
  await expect(banner).toContainText("/items/3/id");
  await banner.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.locator("[data-issues]")).toHaveCount(0);
  await expect(page.locator(".item", { hasText: "Keep this one" })).toBeVisible();
});

test("an old updatedAt says so, and a missing one stays quiet", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/data/stale.json", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        project: { id: "notes", name: "Notes", updatedAt: "2020-01-01T00:00:00Z" },
        items: [{ id: "N-1", title: "Still here" }],
      }),
    }),
  );
  await page.goto("/?data=data/stale.json#inbox");
  await ready(page);
  await expect(page.locator(".side small.stale")).toHaveText(/Board last updated \d+ days ago/);
  await page.goto("/?data=data/lite-example.json#inbox");
  await ready(page);
  await expect(page.locator(".side small.stale")).toHaveCount(0);
});

test("an empty sprint tells you so", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route("**/data/empty.json", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ project: { id: "notes", name: "Notes" }, items: [] }),
    }),
  );
  await page.goto("/?data=data/empty.json#inbox");
  await ready(page);
  await expect(page.getByText("Nothing needs you")).toBeVisible();
  await page.locator("nav[data-tour='views'] a[href='#overview']").click();
  await expect(page.getByText("This sprint has no items")).toBeVisible();
});

test("mobile targets are at least 44px and the keyboard focus ring is visible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/?data=data/lite-example.json#inbox");
  await ready(page);
  const menu = page.locator(".mbar .ib").first();
  const box = await menu.boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  await menu.click();
  const nav = page.locator("nav[aria-label='Views'] a").first();
  const navBox = await nav.boundingBox();
  expect(navBox.height).toBeGreaterThanOrEqual(44);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?data=data/sample.json#roadmap");
  await ready(page);
  const mask = await page.locator(".rm-wrap").evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage);
  expect(mask).toContain("linear-gradient");
  await page.goto("/?data=data/sample.json#inbox");
  await ready(page);
  await page.keyboard.press("Tab");
  await expect(page.locator("#skip")).toBeFocused();
  const outline = await page.locator("#skip").evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
  await page.keyboard.press("Tab");
  await expect(page.locator(".find")).toBeFocused();
  const width = await page.locator(".find").evaluate((el) => parseFloat(getComputedStyle(el).outlineWidth));
  expect(width).toBeGreaterThanOrEqual(2);
});

test("the page carries a self and inline content security policy", async ({ page }) => {
  await page.goto("/?data=data/lite-example.json#inbox");
  await ready(page);
  const content = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(content).toContain("default-src 'self'");
  expect(content).toContain("script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net");
  // Only GitHub and loopback are allowed for the optional inboxes.
  expect(content).toContain("connect-src 'self' https://api.github.com http://127.0.0.1:*;");
  expect(content.replace("https://cdn.jsdelivr.net", "").replace("https://api.github.com", "").replace("http://127.0.0.1:*", "")).not.toMatch(/https?:\/\//);
  await expect(page.locator(".item").first()).toBeVisible();
});
