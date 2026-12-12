import { test, expect } from "@playwright/test";

async function open(page, { width = 1280, scheme = "light" } = {}) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/#analytics");
  await page.waitForSelector("[data-chart='day']");
  return errors;
}

const day = (page) => page.locator("[data-chart='day']");
const hour = (page) => page.locator("[data-chart='hour']");

test("the day chart has a labelled y axis with round ticks and dated x labels", async ({ page }) => {
  const errors = await open(page);
  await expect(day(page).locator(".an-ytitle")).toHaveText("Events per day (PRs, commits, decisions)");
  const ticks = await day(page).locator(".an-tick span").allTextContents();
  expect(ticks[0]).toBe("0");
  expect(ticks.length).toBeGreaterThanOrEqual(2);
  const step = Number(ticks[1]);
  for (const [i, text] of ticks.entries()) expect(Number(text)).toBe(i * step);
  expect([1, 2, 5, 10, 20, 50]).toContain(step);
  await expect(day(page).locator(".an-col")).toHaveCount(31);
  await expect(day(page).locator(".an-x span").first()).toHaveText("Dec 1");
  await expect(day(page).locator(".an-col.today")).toHaveCount(1);
  await expect(day(page).locator(".an-x span.today")).toBeVisible();
  await expect(day(page).locator(".an-col.off").first()).toBeAttached();
  await expect(day(page).locator(".an-val")).toHaveCount(1);
  await expect(hour(page).locator(".an-x span").first()).toHaveText("00");
  await expect(hour(page).locator(".an-x span").last()).toHaveText("23");
  await expect(hour(page).locator(".an-xtitle")).toContainText("Hour of day (");
  expect(errors).toEqual([]);
});

test("hover and keyboard focus show the same tooltip with the total", async ({ page }) => {
  const errors = await open(page);
  const first = day(page).locator(".an-col").first();
  const label = await first.getAttribute("aria-label");
  await first.hover();
  const tip = day(page).locator(".an-tip");
  await expect(tip).toBeVisible();
  await expect(tip.locator(".when")).toContainText("Dec 1");
  const hovered = await tip.textContent();
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  await first.focus();
  await expect(tip).toBeVisible();
  expect(await tip.textContent()).toBe(hovered);
  await expect(page.locator("#an-day-cap")).toHaveText(label);
  expect(errors).toEqual([]);
});

test("series toggles hide a series, keep one on, and survive a reload", async ({ page }) => {
  const errors = await open(page);
  await expect(day(page).locator(".an-bar i.cm").first()).toBeAttached();
  await page.locator("button[data-series='commit']").click();
  await expect(page.locator("button[data-series='commit']")).toHaveAttribute("aria-pressed", "false");
  await expect(day(page).locator(".an-bar i.cm")).toHaveCount(0);
  await page.reload();
  await page.waitForSelector("[data-chart='day']");
  await expect(page.locator("button[data-series='commit']")).toHaveAttribute("aria-pressed", "false");
  await expect(day(page).locator(".an-bar i.cm")).toHaveCount(0);
  await page.locator("button[data-series='pr']").click();
  await page.locator("button[data-series='you']").click();
  await expect(page.locator("button[data-series='you']")).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("the range control narrows the day chart and the table view shows the values", async ({ page }) => {
  const errors = await open(page);
  await page.locator("button[data-range='7']").click();
  await expect(day(page).locator(".an-col")).toHaveCount(7);
  await expect(page.locator("#an-days span")).toContainText("Dec 3 – Dec 9");
  await page.locator("button[data-range='14']").click();
  await expect(day(page).locator(".an-col")).toHaveCount(14);
  await expect(day(page).locator(".an-x span").first()).toHaveText("Nov 26");
  await page.locator("button[data-fk='chart-table']").click();
  await expect(page.locator("table.an-table caption", { hasText: "Events by day" })).toBeVisible();
  await expect(page.locator("table.an-table").first().locator("tbody tr")).toHaveCount(14);
  expect(errors).toEqual([]);
});

test("the hour chart picks a day and averages over the range", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#an-hours span")).toHaveText("Dec 9");
  await page.locator("[data-hour-controls] select").selectOption("2026-12-01");
  await expect(page.locator("#an-hours span")).toHaveText("Dec 1");
  await expect(page.locator("#an-hour-cap")).toContainText("Dec 1");
  await page.locator("button[data-fk='hour-mode-true']").click();
  await expect(hour(page).locator(".an-ytitle")).toHaveText("Average events per hour");
  await expect(page.locator("[data-hour-controls] select")).toBeDisabled();
  await expect(page.locator("#an-hours span")).toHaveText("average over 9 days");
  expect(errors).toEqual([]);
});

for (const scheme of ["light", "dark"]) {
  test(`the delivery charts fit at 400px (${scheme})`, async ({ page }) => {
    const errors = await open(page, { width: 400, scheme });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide).toBeLessThanOrEqual(1);
    const shown = await day(page).locator(".an-x span").evaluateAll((els) => els.filter((el) => getComputedStyle(el).visibility !== "hidden").length);
    expect(shown).toBeGreaterThan(1);
    expect(shown).toBeLessThan(12);
    const fill = await day(page).locator(".an-bar i.pr").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(fill).toBe(scheme === "dark" ? "rgb(51, 140, 237)" : "rgb(37, 125, 224)");
    expect(errors).toEqual([]);
  });
}
