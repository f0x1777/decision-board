import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("a long project tagline is clamped to two lines in the sidebar, full text on hover", async ({ page }) => {
  const board = JSON.parse(readFileSync(new URL("../data/lite-example.json", import.meta.url), "utf8"));
  const long = "Status: " + "everything that was in staging is now live, the urgent fixes landed and the next packages wait for an exact confirmation. ".repeat(6);
  board.project = { ...board.project, tagline: long };
  await page.route("**/data/long-tagline.json", (route) =>
    route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?data=data/long-tagline.json#inbox");
  await page.waitForSelector(".app");
  const tag = page.locator(".side .ws small.tagline");
  await expect(tag).toHaveAttribute("title", long);
  const box = await tag.boundingBox();
  const lh = await tag.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.45);
  expect(box.height).toBeLessThanOrEqual(lh * 2 + 2);
});
