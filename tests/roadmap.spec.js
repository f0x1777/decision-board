import { test, expect } from "@playwright/test";

async function openRoadmap(page) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/roadmap");
  await page.waitForSelector(".rm-grid");
}

test("roadmap groups by lane, agent, or none, and the choice persists", async ({ page }) => {
  await openRoadmap(page);
  const group = page.getByRole("group", { name: "Group" });
  await expect(group.getByRole("button", { name: "Lane", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Platform" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Data" })).toBeVisible();

  await page.getByRole("button", { name: "Data", exact: true }).click();
  await expect(page.getByRole("link", { name: /^DAT-7 / })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^PLT-8 / })).toBeVisible();
  await page.getByRole("button", { name: "All", exact: true }).click();
  await expect(page.getByRole("link", { name: /^DAT-7 / })).toBeVisible();

  await group.getByRole("button", { name: "Agent", exact: true }).click();
  await expect(page.getByRole("heading", { name: "data-agent" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Platform" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");

  await group.getByRole("button", { name: "None", exact: true }).click();
  await expect(page.locator("h2.rm-g")).toHaveCount(0);
  await expect(page.locator(".rm-chip")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("decision-board:roadmap-group"))).toBe("none");

  await page.reload();
  await page.waitForSelector(".rm-grid");
  await expect(group.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("h2.rm-g")).toHaveCount(0);
});

test("a roadmap bar shows the merge mark, and the hover card repeats it", async ({ page }) => {
  await openRoadmap(page);
  const merged = page.getByRole("link", { name: /^PLT-8 / });
  await expect(merged).toContainText("Merged");
  await expect(merged.locator("svg")).toBeVisible();
  await expect(merged).toHaveClass(/merged/);
  await expect(page.getByRole("link", { name: /^DAT-7 / })).toContainText("1/2 merged");
  await expect(page.getByRole("link", { name: /^WEB-9 / })).toContainText("In review");
  await expect(page.getByRole("link", { name: /^PLT-18 / })).not.toContainText("Merged");
  await expect(page.getByRole("link", { name: /^PLT-18 / }).locator(".bar-m")).toHaveCount(0);

  await merged.focus();
  const card = page.locator(".hover-card");
  await expect(card).toBeVisible();
  await expect(card.locator(".hover-merge")).toHaveText("Merged");

  await page.getByRole("link", { name: /^DAT-7 / }).focus();
  await expect(card.locator(".hover-merge")).toHaveText("1/2 merged");
});
