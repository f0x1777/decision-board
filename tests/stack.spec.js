import { expect, test } from "@playwright/test";

test("stack shows routing and a change stays pending until it is sent", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#stack");
  await page.waitForSelector(".app");
  const height = await page.locator(".stack-view").evaluate((el) => el.clientHeight);
  expect(height).toBeGreaterThan(200);
  const code = page.locator("article[data-task='code']");
  await expect(code.getByRole("heading", { name: "Code" })).toBeVisible();
  await page.getByRole("heading", { name: /Model guide/ }).click();
  await code.getByText("Ask for a change").click();
  await expect(code.getByText(/using Sonnet, medium effort/)).toBeVisible();
  for (const name of ["Opus", "Sonnet", "Grok", "Codex"]) await expect(page.locator(".mg-tier h3", { hasText: name }).first()).toBeVisible();
  await expect(page.locator(".mg-others")).toContainText("Builder agent");
  await expect(page.locator(".mg-others")).toContainText("Auditor agent");
  await expect(page.locator("article[data-task='audit']").getByRole("heading", { name: "Audit", exact: true })).toBeVisible();
  await code.getByLabel("Default · Code").selectOption("opus");
  await expect(code.locator("[data-state='pending']")).toHaveText("Requested · pending coordinator · Opus / Sonnet");
  await code.getByRole("button", { name: "High" }).click();
  await expect(code.locator("[data-state='pending']")).toHaveCount(2);
  await page.getByRole("button", { name: "Send answers to agent" }).first().click();
  const copied = page.getByText("Answers copied").first();
  const dialog = page.getByRole("dialog", { name: "Send answers to agent" });
  await expect(copied.or(dialog)).toBeVisible();
  const text = (await copied.isVisible())
    ? await page.evaluate(() => navigator.clipboard.readText())
    : await page.getByRole("textbox", { name: "Answers for the agent" }).inputValue();
  expect(text).toContain('"routingOverrides"');
  expect(text).toContain('"taskClass": "code"');
  expect(text).toContain('"primary": "opus"');
  expect(text).toContain('"effort": "high"');
});

test("search opens the stack and a board without a roster explains the fields", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#inbox");
  await page.waitForSelector(".app");
  // Ctrl+K before the board has loaded is lost (a race on main too): wait for the first render.
  await page.waitForSelector("a.item");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search items, issues and pull requests" }).fill("stack");
  await page.getByRole("option", { name: /Open the models view/ }).click();
  await expect(page).toHaveURL(/#(?:\/p\/[^/?#]+\/)?models$/);
  await page.goto("/?data=data/lite-example.json#models");
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  await expect(page.getByText("No roster on this board")).toBeVisible();
  await expect(page.locator(".stack-view")).toContainText("roster");
  await expect(page.locator(".stack-view")).toContainText("routing");
  const height = await page.locator(".stack-view").evaluate((el) => el.clientHeight);
  expect(height).toBeGreaterThan(80);
  await expect(page.getByRole("link", { name: "Models", exact: true })).toHaveCount(0);
});

test("lumen stack shows its roster", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/lumen/stack");
  await page.waitForSelector(".stack-view");
  await page.getByRole("heading", { name: /Model guide/ }).click();
  await expect(page.locator(".mg-tier h3", { hasText: "Sonnet" })).toBeVisible();
  await expect(page.locator("article[data-task='code']").getByRole("heading", { name: "Code" })).toBeVisible();
  await expect(page.locator("article[data-task='research']").getByRole("heading", { name: "Research" })).toBeVisible();
  const height = await page.locator(".stack-view").evaluate((el) => el.clientHeight);
  expect(height).toBeGreaterThan(200);
});

test("stack fits a phone and stays readable in the dark", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/#stack");
  await page.waitForSelector("article[data-task='code']");
  const docWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(docWidth).toBeLessThanOrEqual(375);
  await page.locator("article[data-task='review']").getByText("Ask for a change").click();
  await page.locator("article[data-task='review']").getByRole("button", { name: "Reset to auto" }).click();
  await expect(page.locator("article[data-task='review'] [data-state='pending']")).toBeVisible();
  const after = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(after).toBeLessThanOrEqual(375);
});
