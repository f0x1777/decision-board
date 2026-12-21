import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

async function ready(page) {
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

/** The sample with a planned January sprint; `asOf` moves "today" (the sample is frozen at 2026-12-09). */
async function board(page, asOf) {
  const sample = JSON.parse(fs.readFileSync(path.resolve("data/sample.json"), "utf8"));
  sample.sprints.push({ id: "s-2027-01", name: "January sprint", start: "2027-01-01", length: "month", offDays: [], weeks: [] });
  if (asOf) sample.project.asOf = asOf;
  await page.route("**/data/sample.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(sample) }));
}

const picker = (page) => page.locator(".sprintcard [data-sprint-pick]");

test("the month selector is visible on every view and defaults to the month that contains today", async ({ page }) => {
  await board(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const view of ["inbox", "overview", "analytics", "roadmap", "team", "settings"]) {
    await page.goto(`/#/p/quarry/${view}`);
    await ready(page);
    await expect(picker(page), view).toBeVisible();
    await expect(picker(page), view).toHaveValue("s-2026-12");
  }
  await expect(picker(page).locator("option")).toHaveText(["Sprint 0.8", "November sprint", "December sprint · current", "January sprint"]);
  await expect(page.locator(".sprintcard [data-sprint-back]")).toHaveCount(0);
});

test("when today is in January the board opens on January with no parameter", async ({ page }) => {
  await board(page, "2027-01-12T15:00:00Z");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox");
  await ready(page);
  await expect(picker(page)).toHaveValue("s-2027-01");
  await expect(page).not.toHaveURL(/sprint=/);
  await expect(page.locator(".sprintcard b")).toHaveText("January sprint");
});

test("the choice is remembered per board, and Back to the current month forgets it", async ({ page }) => {
  await board(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/overview");
  await ready(page);
  await picker(page).selectOption("s-2027-01");
  await expect(page).toHaveURL(/sprint=s-2027-01/);
  await expect(page.locator(".sprintcard b")).toHaveText("January sprint");
  await expect(page.locator(".sprintcard [data-sprint-back]")).toHaveText("Back to the current month");

  // A fresh load of an address with no sprint opens the month the viewer chose.
  await page.goto("/?fresh=1#/p/quarry/inbox");
  await ready(page);
  await expect(picker(page)).toHaveValue("s-2027-01");
  await expect(page).toHaveURL(/inbox\?sprint=s-2027-01/);

  await page.locator(".sprintcard [data-sprint-back]").click();
  await expect(picker(page)).toHaveValue("s-2026-12");
  await expect(page).not.toHaveURL(/sprint=/);
  await page.reload();
  await ready(page);
  await expect(picker(page)).toHaveValue("s-2026-12");
  await expect(page).not.toHaveURL(/sprint=/);
});
