import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SAMPLE = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));

const base = { lane: "platform", sprint: "s-2026-12", week: 2, due: "2026-12-12", needs: "you", links: [] };
const extra = [
  { ...base, id: "T-1", kind: "task", title: "Order the replacement fan", summary: "Pick the 120 mm model and pay the invoice", owner: "you", status: "todo", askedAt: "2026-12-09T08:00:00Z", action: { text: "Order the 120 mm fan", how: "do" } },
  { ...base, id: "T-2", kind: "task", title: "Install the fan", summary: "Needs the fan first", owner: "you", status: "blocked", deps: ["T-1"] },
  { ...base, id: "T-3", kind: "task", title: "Task with no owner", summary: "Nobody was named", status: "todo" },
  { ...base, id: "T-4", kind: "task", title: "Both texts", summary: "Short line", lede: "The longer explanation.", owner: "you", status: "todo" },
];

async function open(page, hash, width = 1280) {
  const board = JSON.parse(JSON.stringify(SAMPLE));
  board.items.push(...extra);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("a task without a lede shows its summary in the detail", async ({ page }) => {
  await open(page, "#inbox/T-1");
  await expect(page.locator(".read-in [data-brief], .read-in [data-task-summary]")).toHaveText("Pick the 120 mm model and pay the invoice");
  await expect(page.getByRole("button", { name: "Mark done" })).toHaveClass(/sig/);
});

test("the summary is not repeated when a lede exists", async ({ page }) => {
  await open(page, "#inbox/T-4");
  await expect(page.locator(".read-in [data-brief]")).toHaveCount(0);
  await expect(page.locator(".read-in .lede")).toHaveText("The longer explanation.");
});

test("a blocked task says so, names the blocker and keeps Mark done secondary", async ({ page }) => {
  await open(page, "#inbox/T-2");
  const card = page.getByLabel("Your task");
  await expect(card).toContainText("Blocked by T-1 Order the replacement fan");
  await expect(card).not.toContainText("Mark it done when it is finished");
  await expect(card.getByRole("button", { name: "Mark done" })).not.toHaveClass(/sig/);
});

test("a list row with no owner does not print undefined", async ({ page }) => {
  await open(page, "#inbox");
  await expect(page.locator('a.item[data-id="T-3"]')).toBeVisible();
  expect(await page.locator("body").innerText()).not.toContain("undefined");
});

test("focus mode shows the summary and the blocked state", async ({ page }) => {
  await open(page, "#inbox/T-2");
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 40 && !(await dialog.locator("#focus-title").innerText()).includes("Install the fan"); i++) await page.keyboard.press("j");
  await expect(dialog.locator("[data-brief]")).toHaveText("Needs the fan first");
  await expect(dialog.locator("[data-blocked]")).toContainText("Blocked by T-1");
  await expect(dialog.getByRole("button", { name: "Mark done" })).not.toHaveClass(/sig/);
});
