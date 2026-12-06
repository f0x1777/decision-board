import { test, expect } from "@playwright/test";

async function openBoard(page, hash = "/#/p/quarry/inbox") {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(hash);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  return errors;
}

test("focus walks one pending item and leaves on escape", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = await openBoard(page);
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#focus-progress")).toHaveText(/^1 of \d+$/);
  await expect(dialog.locator("#focus-title")).toContainText("0042");
  await expect(dialog.getByText("Blocking 3 · 6h")).toBeVisible();
  await expect(dialog.getByText("DAT-11, search, data-agent")).toBeVisible();
  await expect(dialog.locator(".diff .changed")).toContainText("batch_size");
  await expect(dialog.locator(".diff .changed")).toContainText("2000");
  await expect(dialog.locator(".diff .changed")).toContainText("5000");
  await expect(dialog.locator(".diff .same")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "5 unchanged — show" })).toBeVisible();
  await expect(dialog.getByText("Recommended: Confirm as is — The snapshot replay finished with zero errors.")).toBeVisible();
  await expect(dialog.locator(".btn.sig")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: /Close/ })).toBeVisible();
  await expect(dialog.locator(".wchip").first()).toHaveAttribute("title", "Backfill document language for existing rows");
  const card = await dialog.boundingBox();
  expect(card.width).toBeLessThanOrEqual(720);
  expect(card.x).toBeGreaterThan(80);
  const dot = await dialog.locator(".lane-tag .dot").boundingBox();
  expect(dot.height).toBeLessThan(20);
  expect(dot.width).toBeLessThan(20);
  const mark = await dialog.locator(".blockmark").boundingBox();
  const lede = await dialog.locator(".lede").boundingBox();
  expect(lede.y).toBeGreaterThan(mark.y + mark.height + 4);
  await dialog.getByRole("button", { name: "5 unchanged — show" }).click();
  await expect(dialog.locator(".diff .same")).toHaveCount(5);

  const first = await dialog.locator("#focus-title").innerText();
  await page.keyboard.press("s");
  await expect(dialog.locator("#focus-title")).not.toHaveText(first);
  await page.keyboard.press("k");
  await expect(dialog.locator("#focus-title")).toHaveText(first);

  await page.keyboard.press("y");
  await expect(dialog.getByRole("button", { name: "Confirm — can't be undone?" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "Confirm as is" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("enter on the close button leaves focus mode", async ({ page }) => {
  await openBoard(page);
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await dialog.getByRole("button", { name: /Close/ }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".item", { hasText: "0042" })).toBeVisible();
});

test("header button, search, and number keys decide", async ({ page }) => {
  await openBoard(page);
  await page.locator("[data-focus-open='header']").click();
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+k");
  await page.getByRole("combobox", { name: "Search items, issues and pull requests" }).fill("focus mode");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("j");
  await expect(dialog.locator("#focus-title")).toContainText("CSV importer");
  await expect(dialog.getByText("Blocking 2 · 2h")).toBeVisible();
  await expect(dialog.getByText("Low risk")).toBeVisible();
  await expect(dialog.getByText("Reversible")).toBeVisible();
  await page.keyboard.press("1");
  await expect(dialog.locator("#focus-title")).not.toContainText("CSV importer");
});

test("detail shows recommendation, chips, and stays quiet without them", async ({ page }) => {
  await openBoard(page, "/#/p/quarry/inbox/WEB-9");
  const read = page.locator(".read");
  await expect(read.getByText("Recommended").first()).toBeVisible();
  await expect(read.getByText("Low risk")).toBeVisible();
  await expect(read.getByRole("link", { name: /LIN-119/ })).toHaveAttribute("href", /linear\.app/);

  await page.goto("/#/p/quarry/inbox/DOC-4");
  await expect(page.locator(".read").getByRole("link", { name: /docs#58/ })).toBeVisible();
  await expect(page.locator(".read").getByText("Merged").first()).toBeVisible();

  await page.goto("/#/p/quarry/inbox/PLT-18");
  await expect(page.locator(".read")).not.toContainText("Blocking");
  await expect(page.locator(".read")).not.toContainText("Before and after");
  await expect(page.locator(".read")).not.toContainText("Accept recommendation");
});

test("needs you lists the heavier block first", async ({ page }) => {
  await openBoard(page, "/#/p/quarry/needs");
  const titles = page.locator("a.need .t");
  await expect(titles.first()).toContainText("0042");
  await expect(page.locator("a.need.stuck").first()).toContainText("0042");
});

test("focus fits a phone in the dark theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 375, height: 700 });
  const errors = await openBoard(page);
  await page.keyboard.press("f");
  await expect(page.getByRole("dialog", { name: "Focus" })).toBeVisible();
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  expect(theme).toBe("dark");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(overflow).toBe(true);
  expect(errors).toEqual([]);
});
