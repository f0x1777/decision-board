import { test, expect } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

const TITLES = [
  "Welcome to the board",
  "Views",
  "Search",
  "The list",
  "Item detail",
  "Exact confirmation",
  "Attachments",
  "Send answers to agent",
  "Analytics",
  "Settings",
  "You are set",
];

async function cardTitle(page) {
  return (await page.locator(".tour-card h2").innerText()).trim();
}

async function pressPrimary(page) {
  const next = page.locator(".tour-card").getByRole("button", { name: /^(Start tour|Next|Done)$/ });
  await expect(next).toBeVisible();
  const label = (await next.innerText()).trim();
  await next.evaluate((el) => el.click());
  return label;
}

test("tour runs from welcome to done", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".tour-card");
  await expect(card).toBeVisible();
  await expect(card.locator("h2")).toHaveText(TITLES[0]);

  await page.keyboard.press("ArrowRight");
  await expect(card.locator("h2")).toHaveText("Views");
  await page.keyboard.press("ArrowLeft");
  await expect(card.locator("h2")).toHaveText(TITLES[0]);

  const seen = [];
  for (let i = 0; i < TITLES.length; i++) {
    const title = await cardTitle(page);
    seen.push(title);
    const label = await pressPrimary(page);
    if (label === "Done") break;
    await expect(card.locator("h2")).not.toHaveText(title);
  }
  expect(seen).toEqual(TITLES);
  await expect(card).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("decision-board:onboarded"))).toBe("1");

  await page.reload();
  await expect(page.locator("#tour")).toHaveCount(0);
  await page.goto("/#inbox");
  await expect(page.locator(".item").first()).toBeVisible();
});

test("skip stores the flag and stays dismissed", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".tour-card")).toBeVisible();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.locator("#tour")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("decision-board:onboarded"))).toBe("1");
  await page.reload();
  await expect(page.locator("#tour")).toHaveCount(0);
});

test("escape skips the tour", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".tour-card")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#tour")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("decision-board:onboarded"))).toBe("1");
});

test("tour card stays on a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const card = page.locator(".tour-card");
  await expect(card).toBeVisible();
  const box = await card.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(376);
  await page.getByRole("button", { name: "Start tour" }).click();
  await expect(card.locator("h2")).toHaveText("Views");
  const views = await card.boundingBox();
  expect(views.y).toBeGreaterThanOrEqual(52);
  expect(views.y + views.height).toBeLessThanOrEqual(700);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(overflow).toBe(true);
});

test("needs-you count, checklist, cheat sheet, sounds and replay", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("decision-board:onboarded", "1"));
  await page.goto("/");
  await expect(page).toHaveTitle(/^\(\d+\) /);
  await expect(page.locator("#tour")).toHaveCount(0);

  await page.keyboard.press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Focus Confirm as is");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  await page.goto("/#overview");
  const list = page.getByRole("region", { name: "Getting started" });
  await expect(list).toBeVisible();
  await expect(list).toContainText("Confirm or decide once");
  await list.getByRole("button", { name: "Dismiss" }).click();
  await expect(list).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("region", { name: "Getting started" })).toHaveCount(0);

  await page.goto("/#settings");
  const sound = page.getByRole("switch", { name: /Feedback sounds/ });
  await expect(sound).not.toBeChecked();
  await sound.click();
  expect(await page.evaluate(() => localStorage.getItem("decision-board:sound"))).toBe("on");

  await page.getByRole("button", { name: "Replay the guided tour" }).click();
  await expect(page.locator(".tour-card h2")).toHaveText("Welcome to the board");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await expect(page.locator("#tour")).toHaveCount(0);
});

test("a skipped tour stays skipped after localStorage is wiped", async ({ page }) => {
  await page.goto("/");
  const card = page.locator(".tour-card");
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Skip", exact: true }).evaluate((el) => el.click());
  await expect(card).toHaveCount(0);

  // Hosts like sandboxed frames drop localStorage between visits; the cookie survives.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("main")).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator(".tour-card")).toHaveCount(0);
});
