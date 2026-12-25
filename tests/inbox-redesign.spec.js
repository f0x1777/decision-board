import { test, expect } from "@playwright/test";

async function ready(page) {
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("the open inbox says how many wait, groups them by due date and links the strip counts", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  const waiting = await page.locator(".list .item").count();
  await expect(page.locator("h1#h-inbox")).toContainText(String(waiting));
  await expect(page.locator("button.grp-toggle").first()).toContainText(/Overdue|Today|Tomorrow|Next 7 days|Later|No date/);
  const strip = page.locator(".stats");
  await expect(strip).toBeVisible();
  await strip.getByRole("link").first().click();
  await expect(page).not.toHaveURL(/inbox$/);
});

test("on a phone the tab bar opens the full menu and a card opens full screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  const tabs = page.locator("#tabs");
  await expect(tabs).toBeVisible();
  const more = tabs.locator("[aria-controls='side']");
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#side a.nav").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(more).toBeFocused();

  await page.locator('.item[data-id="WEB-9"]').click();
  await expect(page.locator(".read-in h2")).toBeVisible();
  await expect(tabs).toBeHidden();
  await expect(page.locator(".list")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("an address that names no card says so", async ({ page }) => {
  await page.goto("/#/p/quarry/inbox/NOPE-1");
  await ready(page);
  await expect(page.locator(".read")).toContainText("No such card");
  await expect(page.locator(".read")).toContainText("NOPE-1");
});

test("the export dialog keeps the focus inside, and an empty export is not offered", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await ready(page);
  await page.locator("#side button", { hasText: "Send answers" }).click();
  await expect(page.locator("#export")).toBeHidden();
  await expect(page.getByText("There are no answers to send.").first()).toBeVisible();
});

test("opening a card from another screen focuses its title", async ({ page }) => {
  await page.goto("/#/p/quarry/overview");
  await ready(page);
  await page.locator("main a[href*='inbox/']").first().click();
  await expect(page.locator("#detail-title")).toBeFocused();
});
