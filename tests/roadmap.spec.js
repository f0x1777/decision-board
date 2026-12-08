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
  await expect(page.locator(".rm-g")).toHaveCount(0);
  await expect(page.locator(".rm-chip")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("decision-board:roadmap-group"))).toBe("none");

  await page.reload();
  await page.waitForSelector(".rm-grid");
  await expect(group.getByRole("button", { name: "None", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".rm-g")).toHaveCount(0);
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

test("each roadmap group shows its progress, and the overall line sums what is shown", async ({ page }) => {
  await openRoadmap(page);
  const platform = page.locator(".rm-g", { has: page.getByRole("heading", { name: "Platform" }) }).locator(".rm-prog");
  await expect(platform).toHaveAttribute("aria-label", /^Platform: \d+ of \d+ done, \d+%\./);
  const total = Number(await platform.getAttribute("data-total"));
  const done = Number(await platform.getAttribute("data-done"));
  expect(total).toBeGreaterThan(0);
  await expect(platform.locator(".rm-ptxt")).toHaveText(`${Math.floor((done / total) * 100)}% · ${done}/${total} done`);

  const overall = page.locator(".rm-sum .rm-prog");
  const sumOfGroups = await page.locator(".rm-g .rm-prog").evaluateAll((els) => els.reduce((n, el) => n + Number(el.dataset.total), 0));
  await expect(overall).toHaveAttribute("data-total", String(sumOfGroups));

  // Agent and None grouping keep the overall line; None has no group headers.
  await page.getByRole("group", { name: "Group" }).getByRole("button", { name: "Agent", exact: true }).click();
  await expect(page.locator(".rm-g .rm-prog").first()).toBeVisible();
  await expect(overall).toHaveAttribute("data-total", String(sumOfGroups));
  await page.getByRole("group", { name: "Group" }).getByRole("button", { name: "None", exact: true }).click();
  await expect(page.locator(".rm-g")).toHaveCount(0);
  await expect(overall).toHaveAttribute("data-total", String(sumOfGroups));
});

test("Everything shows every sprint, undated items and hidden groups, and persists", async ({ page }) => {
  await openRoadmap(page);
  const scope = page.getByRole("group", { name: "Show" });
  await expect(scope.getByRole("button", { name: "This sprint" })).toHaveAttribute("aria-pressed", "true");
  // Sprint scope: an undated item and an item from an older sprint are not on the timeline.
  await expect(page.locator(".rm-l a", { hasText: "Rotate the staging database password" })).toHaveCount(0);
  await expect(page.locator(".rm-l a", { hasText: "Publish 0.9.0" })).toHaveCount(0);
  await page.getByRole("button", { name: "Data", exact: true }).click();
  await expect(page.getByRole("link", { name: /^DAT-7 / })).toHaveCount(0);

  await scope.getByRole("button", { name: "Everything" }).click();
  await expect(scope.getByRole("button", { name: "Everything" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: /^DAT-7 / })).toBeVisible();
  await expect(page.locator(".rm-l a", { hasText: "Publish 0.9.0" })).toBeVisible();
  const undated = page.locator(".rm-l", { hasText: "Rotate the staging database password" });
  await expect(undated).toBeVisible();
  await expect(page.locator(".rm-nd").first()).toHaveText("No dates");
  await expect(page.locator(".crumb")).toContainText("every sprint");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("decision-board:roadmap-scope"))).toBe("all");

  await page.reload();
  await page.waitForSelector(".rm-grid");
  await expect(scope.getByRole("button", { name: "Everything" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".rm-l a", { hasText: "Publish 0.9.0" })).toBeVisible();

  await scope.getByRole("button", { name: "This sprint" }).click();
  await expect(page.locator(".rm-l a", { hasText: "Publish 0.9.0" })).toHaveCount(0);
});

test("the roadmap progress and Everything fit a 400px window", async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto("/#/p/quarry/roadmap");
  await page.waitForSelector(".rm-grid");
  await page.getByRole("group", { name: "Show" }).getByRole("button", { name: "Everything" }).click();
  await expect(page.locator(".rm-sum .rm-prog")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
