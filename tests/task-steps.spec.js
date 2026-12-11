import { test, expect } from "@playwright/test";

async function open(page, hash) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(hash);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  return errors;
}

test("Yours to do lists only the person's steps", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = await open(page, "/#/p/quarry/inbox/PLT-18");
  const card = page.getByRole("region", { name: "Your task" });
  await expect(card.locator("li.step")).toHaveCount(2);
  await expect(card).toContainText("Generate the key offline");
  await expect(card).toContainText("Add the public key to KEYS");
  await expect(card).not.toContainText("Coordinator signs a test build");
  await expect(card.getByRole("button", { name: "Mark done" })).toBeVisible();
  // The agent step is still visible as progress, in the Progress pane, outside the card.
  await expect(page.getByText("Coordinator signs a test build").filter({ visible: true })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("Yours to do shows the summary when every step is the agent's", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const errors = await open(page, "/#/p/quarry/inbox/WEB-12");
  const card = page.getByRole("region", { name: "Your task" });
  await expect(card.locator("li.step")).toHaveCount(0);
  await expect(card.locator("[data-task-summary]")).toHaveText("Draft is in the PR preview · 6 sections");
  await expect(card).not.toContainText("R1 and R2");
  await expect(card.getByRole("button", { name: "Mark done" })).toBeVisible();
  expect(errors).toEqual([]);
});
