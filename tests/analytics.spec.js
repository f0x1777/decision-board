import { test, expect } from "@playwright/test";

async function openAnalytics(page, hash = "/#analytics") {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(hash);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  return errors;
}

test("analytics is in the nav and on the overview cards", async ({ page }) => {
  const errors = await openAnalytics(page, "/#overview");
  await expect(page.locator("nav[data-tour='views'] a[href$='analytics']")).toBeVisible();
  await expect(page.locator("#h-prog").locator("..").getByRole("link", { name: "Analytics" })).toBeVisible();
  await page.locator("#h-prs").locator("..").getByRole("link", { name: "Analytics" }).click();
  await page.waitForURL(/#(?:\/p\/[^/?#]+\/)?analytics(?:$|[/?])/);
  await expect(page.locator("#an-hot")).toHaveText("Hottest hour: Tue 15:00 · 8 events");
  await expect(page.getByRole("button", { name: /Tuesday 15:00, 6 commits, 2 pull requests/ })).toBeVisible();
  await expect(page.locator("table.sr-only caption", { hasText: "Events by day" })).toBeAttached();
  expect(errors).toEqual([]);
});

test("a heatmap cell filters the event list, and a day bar selects that day", async ({ page }) => {
  const errors = await openAnalytics(page);
  await page.getByRole("button", { name: /Tuesday 15:00, 6 commits, 2 pull requests/ }).click();
  await expect(page.locator("#an-list")).toContainText("Tue 15:00");
  await expect(page.locator(".an-ev")).toHaveCount(8);
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(page.locator(".an-ev").first()).toBeVisible();
  await expect(page.locator("#an-list")).toContainText("Events");

  const day = page.getByRole("button", { name: /Tue Dec 1 · / });
  await day.click();
  await page.locator("button[data-when='day']").click();
  await expect(page.locator("#an-hours")).toContainText("Dec 1");
  await expect(page.locator("#an-hour-cap")).toContainText("Dec 1");
  expect(errors).toEqual([]);
});

test("the commit filter drops pull request counts", async ({ page }) => {
  const errors = await openAnalytics(page, "/#analytics?tab=commit");
  await expect(page.locator(".an-kpis .kpi").nth(0)).toContainText("0");
  await expect(page.locator(".an-kpis .kpi").nth(0)).toContainText("open");
  const commits = await page.locator(".an-kpis .kpi").nth(3).locator("b").textContent();
  expect(Number(commits)).toBeGreaterThan(0);
  await expect(page.locator(".an-ev .k", { hasText: /^PR$/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("analytics stays readable in dark mode and with reduced motion", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#analytics");
  await page.waitForSelector("#an-hot");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const duration = await page.locator(".an-col").first().evaluate((el) => getComputedStyle(el).animationDuration);
  expect(duration === "0s" || duration === "0.01s").toBe(true);
  const level = await page.locator('.heat button[data-lv="4"]').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(level).not.toBe("rgba(0, 0, 0, 0)");
  expect(errors).toEqual([]);
});
