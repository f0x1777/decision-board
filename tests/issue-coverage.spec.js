import { test, expect } from "@playwright/test";

test("the roadmap shows issue coverage per group, per item, and for everything shown", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/roadmap");
  await page.waitForSelector(".rm-grid");

  // Platform: #118 and #104 have a merged PR, #125 has none.
  const platform = page.locator(".rm-g", { has: page.getByRole("heading", { name: "Platform" }) }).locator(".iss-prog");
  await expect(platform).toHaveAttribute("data-total", "3");
  await expect(platform).toHaveAttribute("data-merged", "2");
  await expect(platform).toHaveAttribute("data-no-pr", "1");
  await expect(platform).toHaveAttribute("aria-label", "Platform: 3 issues. 2 with a merged PR, 1 no PR");
  await expect(platform.locator(".rm-ptxt")).toHaveText("3 issues · 1 no PR");

  // Data: #121 and #110 have only open PRs, #123 has none.
  const data = page.locator(".rm-g", { has: page.getByRole("heading", { name: "Data" }) }).locator(".iss-prog");
  await expect(data).toHaveAttribute("data-in-pr", "2");

  const overall = page.locator(".rm-iss .iss-prog");
  const sumOfGroups = await page.locator(".rm-g .iss-prog").evaluateAll((els) => els.reduce((n, el) => n + Number(el.dataset.total), 0));
  await expect(overall).toHaveAttribute("data-total", String(sumOfGroups));
  await expect(page.locator(".rm-iss .rm-legend")).toContainText("no PR");

  // An item row: resolved over total. PLT-8 links no issue and shows no bar.
  await expect(page.locator(".rm-l", { hasText: "PLT-12" }).locator(".iss-prog .rm-ptxt")).toHaveText("1/1");
  await expect(page.locator(".rm-l", { hasText: "DAT-7" }).locator(".iss-prog .rm-ptxt")).toHaveText("0/1");
  await expect(page.locator(".rm-l", { hasText: "PLT-8" }).locator(".iss-prog")).toHaveCount(0);
});

test("an item's linked work shows its issue coverage and each issue's pull requests", async ({ page }) => {
  await page.goto("/#/p/quarry/inbox/PLT-10");
  const linked = page.locator("section.linked");
  await expect(linked.locator(".iss-line .iss-prog")).toHaveAttribute("data-merged", "1");
  await expect(linked.locator(".iss-line .rm-legend")).toHaveText("1 with a merged PR");
  const prs = linked.locator("[data-issue-prs]");
  await expect(prs).toHaveText("PR#120#142");
  await expect(prs.locator("span", { hasText: "#120" })).toHaveAttribute("title", "Merged");
  // Only the one issue chip lists pull requests; pull request chips do not.
  await expect(prs).toHaveCount(1);
});
