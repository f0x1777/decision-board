import { test, expect } from "@playwright/test";

test("inbox hover preview waits, then shows the title as text", async ({ page }) => {
  await page.goto("/#inbox");
  const item = page.locator("a.item").first();
  await item.waitFor();
  const title = (await item.locator(".t").innerText()).trim();
  const card = page.locator(".hover-card");

  await item.hover();
  await expect(card).toBeHidden();
  await expect(card).toBeVisible({ timeout: 1500 });
  await expect(card.locator(".hover-title")).toHaveText(title);
  await expect(card.locator(".hover-title")).toHaveJSProperty("childElementCount", 0);

  await page.mouse.move(2, 2);
  await expect(card).toBeHidden();
});

test("keyboard focus shows the preview and Escape hides it", async ({ page }) => {
  await page.goto("/#inbox");
  const item = page.locator("a.item").first();
  await item.waitFor();
  await item.focus();
  const card = page.locator(".hover-card");
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
});

test("scrolling the list hides the preview", async ({ page }) => {
  await page.goto("/#inbox");
  const item = page.locator("a.item").first();
  await item.waitFor();
  await item.hover();
  const card = page.locator(".hover-card");
  await expect(card).toBeVisible({ timeout: 1500 });
  await page.locator(".list").evaluate((el) => {
    el.scrollTop = 80;
  });
  await expect(card).toBeHidden();
});
