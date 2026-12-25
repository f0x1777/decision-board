import { test, expect } from "@playwright/test";

async function ready(page) {
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

function header(page, title) {
  return page.locator("button.grp-toggle", { hasText: title });
}

test("a section header collapses its items and keeps the count", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);

  const week = header(page, "Next 7 days");
  await expect(week).toHaveAttribute("aria-expanded", "true");
  const panelId = await week.getAttribute("aria-controls");
  const panel = page.locator(`#${panelId}`);
  await expect(panel).toBeVisible();
  const before = await week.innerText();
  expect(before).toMatch(/Next 7 days/);
  expect(before).toMatch(/· \d+/);
  const overlay = await page.evaluate(() => localStorage.getItem("decision-board:overlay:quarry"));

  await week.click();
  await expect(week).toBeFocused();
  await expect(week).toHaveAttribute("aria-expanded", "false");
  await expect(week).toHaveText(before);
  await expect(panel).toHaveAttribute("aria-hidden", "true");
  await expect(panel.locator(".item").first()).toBeHidden();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("decision-board:collapsed-sections")));
  expect(stored.quarry["due-week"]).toBe(true);
  expect(stored.lumen).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem("decision-board:overlay:quarry"))).toBe(overlay);

  await page.reload();
  await ready(page);
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "false");
  await expect(header(page, "Tomorrow")).toHaveAttribute("aria-expanded", "true");

  await header(page, "Next 7 days").focus();
  await page.keyboard.press("Enter");
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "true");
  await header(page, "Next 7 days").focus();
  await page.keyboard.press("Space");
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "false");
});

test("alt-click toggles every section, and opening an item expands that one", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);

  await header(page, "Tomorrow").click({ modifiers: ["Alt"] });
  for (const title of ["Tomorrow", "Next 7 days", "Later"]) {
    await expect(header(page, title)).toHaveAttribute("aria-expanded", "false");
  }
  await header(page, "Later").click({ modifiers: ["Alt"] });
  for (const title of ["Tomorrow", "Next 7 days", "Later"]) {
    await expect(header(page, title)).toHaveAttribute("aria-expanded", "true");
  }

  await header(page, "Next 7 days").click();
  await expect(page.locator("#g-due-week-items .item").first()).toBeHidden();
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await ready(page);
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('.item[data-id="WEB-9"]')).toBeVisible();

  await header(page, "Next 7 days").click();
  const lastTomorrow = page.locator("#g-due-tomorrow-items .item").last();
  const id = await lastTomorrow.getAttribute("data-id");
  await lastTomorrow.click();
  await expect(page.locator(`.item[data-id="${id}"]`)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("j");
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#g-due-week-items .item").first()).toBeVisible();

  await header(page, "Next 7 days").click();
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "false");
});

test("the choice stays on one project, and other inbox tabs use the same header", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  await header(page, "Next 7 days").click();
  await page.goto("/#/p/lumen/inbox");
  await ready(page);
  await expect(header(page, "Next 7 days")).toHaveAttribute("aria-expanded", "true");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("decision-board:collapsed-sections")));
  expect(stored.quarry["due-week"]).toBe(true);
  expect(stored.lumen).toBeUndefined();

  await page.goto("/#/p/quarry/inbox?tab=waiting");
  await ready(page);
  const waiting = header(page, "In progress by an agent");
  await expect(waiting).toHaveAttribute("aria-expanded", "true");
  await waiting.click();
  await expect(waiting).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#g-wait-agent-items .item").first()).toBeHidden();
  await expect(waiting).toContainText(/· \d+/);
});

test("lite, dark, and reduced motion still collapse", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/?data=data/lite-example.json#inbox");
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const undated = header(page, "No date");
  await expect(undated).toBeVisible();
  const duration = await page.locator(".grp-body").first().evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(duration === "0s" || duration.split(",")[0].trim() === "0s").toBe(true);
  const label = await undated.innerText();
  await undated.click();
  await expect(undated).toHaveAttribute("aria-expanded", "false");
  await expect(undated).toHaveText(label);
  await expect(page.locator(".item").first()).toBeHidden();
  const angle = await undated.locator("svg.chev").evaluate((el) => getComputedStyle(el).transform);
  expect(angle).not.toBe("none");

  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const week = header(page, "Next 7 days");
  const open = await week.locator("svg.chev").evaluate((el) => getComputedStyle(el).transform);
  await week.click();
  const shut = await week.locator("svg.chev").evaluate((el) => getComputedStyle(el).transform);
  expect(shut).not.toBe(open);
});
