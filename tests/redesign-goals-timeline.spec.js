import { expect, test } from "@playwright/test";
import { goalsBoard } from "./fixtures/redesign-goals-board.js";

async function open(page, hash, { width = 1280, height = 900, board = goalsBoard({ locale: "en" }) } = {}) {
  await page.route("**/boards.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "g", name: "Demo", src: "data/g.json" }] }) }));
  await page.route("**/data/g.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height });
  await page.goto(hash);
}

test("goals: every status chip opens the goals it counts, and a reached goal is achieved", async ({ page }) => {
  await open(page, "/#goals");
  const chips = page.locator("[data-goal-summary]");
  await expect(chips.locator("[data-status='all'] b")).toHaveText("6");
  let sum = 0;
  for (const status of ["behind", "at_risk", "on_track", "achieved", "none"]) sum += Number(await chips.locator(`[data-status='${status}'] b`).textContent());
  expect(sum).toBe(6);
  await chips.locator("[data-status='achieved']").click();
  await expect(page.locator("article.goal")).toHaveCount(1);
  await expect(page.locator("article[data-goal='r3']")).toContainText("Target reached");
});

test("goals: numbers have separators, overdue and unmeasured are said, lane counts open their list", async ({ page }) => {
  await open(page, "/#goals");
  await expect(page.locator("article[data-goal='items']")).toContainText("36,421 renglones");
  await expect(page.locator("article[data-goal='err'] [data-overdue]")).toContainText("Overdue since");
  await expect(page.locator("article[data-goal='new']")).toContainText("Not measured");
  await page.locator("article[data-goal='cov'] [data-goal-lane='all']").click();
  await expect(page).toHaveURL(/lane=a/);
});

test("goals: the numbers table sorts", async ({ page }) => {
  await open(page, "/#goals");
  await page.getByText("See the numbers").click();
  const table = page.locator(".goalx-numbers table");
  await table.getByRole("button", { name: "Progress" }).click();
  await expect(table.locator("tbody tr").first()).toContainText("100%");
});

test("timeline: the late and due-this-week counts open exactly those tasks", async ({ page }) => {
  await open(page, "/#roadmap");
  const late = page.locator("[data-stat='late']");
  await expect(late).toHaveText("1 task is late");
  await late.click();
  await expect(page.locator("dialog .rmx-row")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.locator("[data-stat='week']").click();
  await expect(page.locator("dialog .rmx-row")).toHaveCount(2);
});

test("timeline on a phone: weeks in order, finished and undated folded, no sideways scroll", async ({ page }) => {
  await open(page, "/#roadmap", { width: 390, height: 844 });
  await expect(page.locator(".rm-grid")).toBeHidden();
  const weeks = await page.locator("section.rmx-week").evaluateAll((els) => els.map((el) => el.dataset.week));
  expect(weeks).toEqual(["late", "2026-12-14", "2026-12-21", "2026-12-28"]);
  await expect(page.locator("details[data-week='done'] summary")).toContainText("(2)");
  await expect(page.locator("details[data-week='undated'] summary")).toContainText("(1)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("log: a weekly figure opens exactly the entries it counts", async ({ page }) => {
  await open(page, "/#log");
  const stat = page.locator("[data-audit-summary] button[data-kind='merge']");
  const n = Number(await stat.locator("b").textContent());
  await stat.click();
  await expect(page.locator("li.au")).toHaveCount(n);
  await page.getByRole("button", { name: /Last 7 days/ }).click();
  expect(await page.locator("li.au").count()).toBeGreaterThan(n);
});

test("decisions: a board answer shows its card, not a machine id; accented kinds are one kind", async ({ page }) => {
  await open(page, "/#register");
  const row = page.locator(".rg-e", { hasText: "Publicar la versión pública" });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("ans-A-3");
  expect(await page.locator(".rg-e[data-id='D1']").getAttribute("data-kind")).toBe("decision");
});

test("decisions on a phone: picking one opens its context over the list", async ({ page }) => {
  await open(page, "/#register", { width: 390, height: 844 });
  await page.locator(".rg-e[data-id='D1'] button.rg-pick").click();
  await expect(page.locator("dialog [data-detail='D1']")).toBeVisible();
});
