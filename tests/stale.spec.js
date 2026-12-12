import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SAMPLE = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
const base = { kind: "task", lane: "platform", sprint: "s-2026-12", week: 2, needs: "you", owner: "coordinator", status: "in_progress",
  askedAt: "2026-12-05T09:00:00Z", action: { text: "Rotate the deploy key", how: "do" } };

async function open(page, hash) {
  const board = JSON.parse(JSON.stringify(SAMPLE));
  // asOf is 2026-12-09T10:20Z: S-1 is 4 days old, S-2 was updated an hour ago.
  board.items.push({ ...base, id: "S-1", title: "Untouched for days", updatedAt: "2026-12-05T09:00:00Z" });
  board.items.push({ ...base, id: "S-2", title: "Touched an hour ago", updatedAt: "2026-12-09T09:20:00Z" });
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("an open item with no update for 24 h shows Stale in the list; a fresh one does not", async ({ page }) => {
  await open(page, "#inbox");
  await expect(page.locator('a.item[data-id="S-1"] .stale')).toHaveText("Stale");
  await expect(page.locator('a.item[data-id="S-2"] .stale')).toHaveCount(0);
});

test("the Overview's Sprint progress card counts stale items", async ({ page }) => {
  await open(page, "#overview");
  await expect(page.locator("#h-prog [data-stale]")).toHaveText(" · 1 stale");
});

test("typing in a decision through a minute tick keeps focus and answers nothing", async ({ page }) => {
  const board = JSON.parse(JSON.stringify(SAMPLE));
  delete board.project.asOf; // a live board: the page clock moves, so items cross the stale threshold
  board.items.push({ ...base, id: "S-3", title: "About to go stale", updatedAt: "2026-12-09T10:20:30Z" });
  await page.clock.install({ time: new Date("2026-12-10T10:20:00Z") });
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("about:blank");
  await page.goto("/?data=data/variant.json#inbox/DOC-4");
  const ta = page.getByRole("textbox", { name: "Anything the agent should know (optional)" });
  await ta.click();
  await ta.pressSequentially("pl");
  await page.clock.runFor(61000); // S-3 crosses 24 h during this tick
  await page.keyboard.type("ease ask again"); // the keyboard, not the locator: a locator would re-focus the textarea
  await expect(ta).toBeFocused();
  await expect(ta).toHaveValue("please ask again");
  await expect(page.locator(".read").getByText("Needs a decision").first()).toBeVisible();
  await expect(page.locator(".read").getByText(/^Answered /)).toHaveCount(0);
});
