import { test, expect } from "@playwright/test";
import path from "node:path";
import { pathToFileURL } from "node:url";

async function ready(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("the agent tree filters the inbox and a project without agents stays quiet", async ({ page }) => {
  await page.goto("/");
  await ready(page);
  await page.goto("/#/p/quarry/overview");
  await ready(page);
  // The Overview no longer repeats the agent tree: the sidebar's Agents nav is the one place for it.
  await expect(page.getByRole("region", { name: "Agents", exact: true })).toHaveCount(0);
  const tree = page.getByRole("navigation", { name: "Agents" });
  await expect(tree).toBeVisible();
  await expect(tree.getByRole("link", { name: /coordinator/ })).toBeVisible();
  await expect(tree.getByRole("link", { name: /4 pending/ })).toBeVisible();
  await tree.getByRole("link", { name: /builder/ }).click();
  await expect(page).toHaveURL(/agent=builder/);
  await expect(page.locator(".item", { hasText: "GA-12" })).toBeVisible();
  await expect(page.locator(".item", { hasText: "0042" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Clear agent filter builder" })).toBeVisible();

  await page.goto("/#/p/lumen/overview");
  await ready(page);
  await expect(page.getByRole("navigation", { name: "Agents" })).toHaveCount(0);
});

test("pings can be turned on when the board is fetched", async ({ page }) => {
  await page.goto("/#/p/quarry/settings");
  await ready(page);
  const ping = page.locator("#ping-on");
  await expect(ping).toBeEnabled();
  await expect(ping).not.toBeChecked();
  await ping.check();
  await expect(ping).toBeChecked();
});

test("an inline board does not offer a poll", async ({ page }) => {
  const fileUrl = pathToFileURL(path.resolve("decision-board.html")).href;
  await page.goto(`${fileUrl}#settings`);
  await page.waitForSelector("#ping-on");
  await expect(page.locator("#ping-on")).toBeDisabled();
});
