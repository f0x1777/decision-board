import { test, expect } from "@playwright/test";
import { largeUndatedBoard } from "./fixtures/large-undated-board.js";

// Regression: a large board whose pull request links have no `updated` time
// used to render "No events in this sprint yet" in Analytics.
test("analytics counts undated linked pull requests on a large board", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.route("**/boards.json", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "big", name: "Big", src: "data/big.json" }] }) }),
  );
  await page.route("**/data/big.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(largeUndatedBoard()) }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#analytics");
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  await expect(page.locator("#an-hot")).toHaveText("80 linked pull requests without an `updated` time");
  await expect(page.locator(".an-kpis .kpi").nth(0)).toContainText("14");
  await expect(page.locator("#an-undated")).toContainText("80 linked pull requests have no `updated` time");
  // Eight of the twelve lanes have pull requests; the other four are named below the table.
  await expect(page.locator("[aria-labelledby='an-groups'] .an-row")).toHaveCount(8);
  await expect(page.locator("[aria-labelledby='an-groups']")).toContainText("Lane 12");
  await expect(page.getByText("No PR or commit activity yet")).toHaveCount(0);
  expect(errors).toEqual([]);
});
