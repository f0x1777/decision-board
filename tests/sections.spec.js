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

  const decide = header(page, "Decide");
  await expect(decide).toHaveAttribute("aria-expanded", "true");
  const panelId = await decide.getAttribute("aria-controls");
  const panel = page.locator(`#${panelId}`);
  await expect(panel).toBeVisible();
  const before = await decide.innerText();
  expect(before).toMatch(/Decide/);
  expect(before).toMatch(/· \d+/);
  const overlay = await page.evaluate(() => localStorage.getItem("decision-board:overlay:quarry"));

  await decide.click();
  await expect(decide).toBeFocused();
  await expect(decide).toHaveAttribute("aria-expanded", "false");
  await expect(decide).toHaveText(before);
  await expect(panel).toHaveAttribute("aria-hidden", "true");
  await expect(panel.locator(".item").first()).toBeHidden();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("decision-board:collapsed-sections")));
  expect(stored.quarry.decision).toBe(true);
  expect(stored.lumen).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem("decision-board:overlay:quarry"))).toBe(overlay);

  await page.reload();
  await ready(page);
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "false");
  await expect(header(page, "Confirm")).toHaveAttribute("aria-expanded", "true");

  await header(page, "Decide").focus();
  await page.keyboard.press("Enter");
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "true");
  await header(page, "Decide").focus();
  await page.keyboard.press("Space");
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "false");
});

test("alt-click toggles every section, and opening an item expands that one", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);

  await header(page, "Confirm").click({ modifiers: ["Alt"] });
  for (const title of ["Confirm", "Decide", "Yours to do"]) {
    await expect(header(page, title)).toHaveAttribute("aria-expanded", "false");
  }
  await header(page, "Yours to do").click({ modifiers: ["Alt"] });
  for (const title of ["Confirm", "Decide", "Yours to do"]) {
    await expect(header(page, title)).toHaveAttribute("aria-expanded", "true");
  }

  await header(page, "Decide").click();
  await expect(page.locator("#g-decision-items .item").first()).toBeHidden();
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await ready(page);
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('.item[data-id="WEB-9"]')).toBeVisible();

  await header(page, "Decide").click();
  const lastConfirm = page.locator("#g-confirm-items .item").last();
  const id = await lastConfirm.getAttribute("data-id");
  await lastConfirm.click();
  await expect(page.locator(`.item[data-id="${id}"]`)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("j");
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#g-decision-items .item").first()).toBeVisible();

  await header(page, "Decide").click();
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "false");
});

test("the choice stays on one project, and other inbox tabs use the same header", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  await header(page, "Decide").click();
  await page.goto("/#/p/lumen/inbox");
  await ready(page);
  await expect(header(page, "Decide")).toHaveAttribute("aria-expanded", "true");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("decision-board:collapsed-sections")));
  expect(stored.quarry.decision).toBe(true);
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
  const yours = header(page, "Yours to do");
  await expect(yours).toBeVisible();
  const duration = await page.locator(".grp-body").first().evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(duration === "0s" || duration.split(",")[0].trim() === "0s").toBe(true);
  const label = await yours.innerText();
  await yours.click();
  await expect(yours).toHaveAttribute("aria-expanded", "false");
  await expect(yours).toHaveText(label);
  await expect(page.locator(".item").first()).toBeHidden();
  const angle = await yours.locator("svg.chev").evaluate((el) => getComputedStyle(el).transform);
  expect(angle).not.toBe("none");

  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const decide = header(page, "Decide");
  const open = await decide.locator("svg.chev").evaluate((el) => getComputedStyle(el).transform);
  await decide.click();
  const shut = await decide.locator("svg.chev").evaluate((el) => getComputedStyle(el).transform);
  expect(shut).not.toBe(open);
});
