import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

async function ready(page) {
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

/** The sample with January planned and three December to-dos (1 data, 2 docs) moved there. 18 planned, 3 moved, 3 done. */
async function withMoves(page, locale) {
  const sample = JSON.parse(fs.readFileSync(path.resolve("data/sample.json"), "utf8"));
  sample.sprints.push({ id: "s-2027-01", name: "Enero 2027", start: "2027-01-01", length: "month", offDays: [], weeks: [] });
  if (locale) sample.project.locale = locale;
  let n = 0;
  for (const it of sample.items) {
    if (it.sprint === "s-2026-12" && it.status === "todo" && (it.lane === "docs" || it.lane === "data")) {
      it.sprint = "s-2027-01";
      it.plannedSprint = "s-2026-12";
      n += 1;
    }
  }
  expect(n).toBe(3);
  await page.route("**/data/sample.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(sample) }));
}

test("December reports the original plan, what moved and the progress on what stayed", async ({ page }) => {
  await withMoves(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/overview");
  await ready(page);
  await expect(page.locator(".c-prog [data-plan-line]")).toHaveText("Original plan: 3 of 18 (16%) · Moved to January: 3 · Done of what stayed: 3/15 (20%)");
  // Per lane: docs moved 2 of 4, data moved 1 of 5.
  await expect(page.locator(".c-prog [data-plan-lane='docs']")).toContainText("2 moved");
  await expect(page.locator(".c-prog [data-plan-lane='data']")).toContainText("1 moved");
  await expect(page.locator(".c-prog [data-plan-lane='web']")).toHaveCount(0);
  await expect(page.locator("[data-plan-side]")).toContainText("Original plan 3/18");
  await expect(page.locator("[data-from]")).toHaveCount(0);
});

test("Analytics shows the same numbers, overall and per lane", async ({ page }) => {
  await withMoves(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/analytics");
  await ready(page);
  await expect(page.locator("[data-plan-line]").first()).toContainText("Original plan: 3 of 18 (16%)");
  await page.locator("[data-group-progress] .an-row[data-lane='docs'] .lt-name").click();
  await expect(page.locator("[data-group-progress] [data-plan-lane='docs']")).toBeVisible();
});

test("January marks the cards that moved in, in the list and the reading pane", async ({ page }) => {
  await withMoves(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/inbox?sprint=s-2027-01");
  await ready(page);
  await expect(page.locator(".item .pill.from")).toHaveCount(3);
  await expect(page.locator(".item .pill.from").first()).toHaveText("from December");
  await page.locator(".item").first().click();
  await expect(page.locator("[data-prop='plannedSprint']").first()).toContainText("from December");
  // January planned nothing of its own that moved out, so it has no original-plan line.
  await page.goto("/#/p/quarry/overview?sprint=s-2027-01");
  await expect(page.locator("[data-plan-line]")).toHaveCount(0);
});

test("with project.locale es the numbers and the pill read in Spanish", async ({ page }) => {
  await withMoves(page, "es");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/overview");
  await ready(page);
  await expect(page.locator(".c-prog [data-plan-line]")).toHaveText("Plan original: 3 de 18 (16%) · Movidas a enero: 3 · Hecho sobre lo que quedó: 3/15 (20%)");
  await page.goto("/#/p/quarry/inbox?sprint=s-2027-01");
  await expect(page.locator(".item .pill.from").first()).toHaveText("viene de diciembre");
});
