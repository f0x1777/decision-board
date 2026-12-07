import { test, expect } from "@playwright/test";

async function ready(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("the switcher lists both projects and the needs-you counts", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  // A bare address opens the board's home: the Overview when the board has items.
  await expect(page).toHaveURL(/#\/p\/quarry\/overview/);
  const open = page.locator("[data-proj-switch='side']");
  await open.click();
  const pop = page.locator("#proj-pop");
  await expect(pop).toBeVisible();
  await expect(pop.locator("button.proj-row", { hasText: "Quarry" })).toBeVisible();
  await expect(pop.locator("button.proj-row", { hasText: "Lumen" })).toBeVisible();
  const lumen = pop.locator("button.proj-row", { hasText: "Lumen" });
  await expect(lumen).toContainText("2");
  await lumen.click();
  await expect(page).toHaveURL(/#\/p\/lumen\/overview/);
  await expect(page.locator("[data-home] .qrow", { hasText: "LUM-2" })).toBeVisible();
  await expect(page.locator("[data-proj-switch]")).toHaveCount(2);
});

test("set as main is what a bare inbox link opens", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.locator("[data-proj-switch='side']").click();
  await page.locator("#proj-pop").locator("button.proj-row", { hasText: "Lumen" }).click();
  await page.locator("[data-proj-switch='side']").click();
  await page.getByRole("button", { name: "Set as main" }).click();
  await expect(page.locator("#proj-pop")).toHaveCount(0);
  await page.goto("/#inbox");
  await ready(page);
  await expect(page).toHaveURL(/#\/p\/lumen\/inbox/);
  await expect(page.locator(".item", { hasText: "LUM-3" })).toBeVisible();
});

test("needs you lists open items from both projects", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.locator("nav a[href$='/needs']").click();
  await expect(page).toHaveURL(/#\/p\/quarry\/needs/);
  await expect(page.locator(".need .tag", { hasText: "Quarry" }).first()).toBeVisible();
  await expect(page.locator(".need .tag", { hasText: "Lumen" }).first()).toBeVisible();
  await expect(page.locator(".need", { hasText: "LUM-2" })).toBeVisible();
  await page.locator(".need", { hasText: "LUM-2" }).click();
  await expect(page).toHaveURL(/#\/p\/lumen\/inbox\/LUM-2/);
  await expect(page.locator("#detail-title")).toContainText("firmware 1.4");
});

test("p and command palette switch projects", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.keyboard.press("p");
  await expect(page.locator("#proj-pop")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#proj-pop")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.locator(".pal input").fill("lumen");
  await page.locator("#pal-list [role='option']", { hasText: "Lumen" }).first().click();
  await expect(page).toHaveURL(/#\/p\/lumen\/overview/);
});

test("an old item link redirects to the main project", async ({ page }) => {
  await page.goto("/#inbox/PLT-12");
  await ready(page);
  await expect(page).toHaveURL(/#\/p\/quarry\/inbox\/PLT-12$/);
  await expect(page.locator("#detail-title")).toContainText("branch protection");
});

test("one board hides the switcher and keeps the old links", async ({ page }) => {
  await page.goto("/?data=data/sample.json#inbox");
  await ready(page);
  await expect(page.locator("[data-proj-switch]")).toHaveCount(0);
  await expect(page.locator("nav[data-tour='views'] a[href='#inbox']")).toBeVisible();
  await expect(page.locator("nav[data-tour='views'] a[href='#analytics']")).toBeVisible();
  await expect(page.locator("nav a", { hasText: "Needs you" })).toHaveCount(0);
  await expect(page).toHaveURL(/#inbox$/);
});

test("a local color override paints the switcher and stays out of the board", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.locator("[data-proj-switch='side']").click();
  await page.getByRole("button", { name: "Pick a color for Quarry" }).click();
  await page.getByRole("button", { name: "#b45309" }).click();
  await expect(page.locator("[data-proj-switch='side'] .dot")).toHaveCSS("background-color", "rgb(180, 83, 9)");
  const stored = await page.evaluate(() => localStorage.getItem("decision-board:project-colors"));
  expect(stored).toContain("b45309");
  const exported = await page.evaluate(() => localStorage.getItem("decision-board:overlay:quarry") || "");
  expect(exported).not.toContain("project-colors");
});

test("the switcher fits a phone width", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await page.waitForSelector("[data-proj-switch='bar']");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await page.locator("[data-proj-switch='bar']").click();
  const pop = page.locator("#proj-pop");
  await expect(pop).toBeVisible();
  const box = await pop.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
});
