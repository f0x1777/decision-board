import { expect, test } from "@playwright/test";
import { goalsBoard } from "./fixtures/redesign-goals-board.js";

// Real boards carry long titles and long generated ids: nothing may be cut mid-word.
async function open(page, hash, board, width = 1440) {
  await page.route("**/boards.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "g", name: "Demo", src: "data/g.json" }] }) }));
  await page.route("**/data/g.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(hash);
}

const cut = (nodes) => nodes.filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)).map((e) => e.textContent);

test("timeline: bars and row titles are never cut", async ({ page }) => {
  const board = goalsBoard({ locale: "en" });
  for (const it of board.items) it.title = `${it.title} with a deliberately long title that needs more than one line to be read`;
  await open(page, "/#roadmap", board);
  await page.waitForSelector(".rmx .bar");
  expect(await page.locator(".rmx .rm-l b").evaluateAll(cut)).toEqual([]);
  expect(await page.locator(".rmx .bar .bar-m").evaluateAll((els) => els.filter((m) => m.offsetParent && m.getBoundingClientRect().right > m.closest(".bar").getBoundingClientRect().right + 1).map((m) => m.textContent))).toEqual([]);
});

test("settings: two columns on a 1440 screen", async ({ page }) => {
  await open(page, "/#settings", goalsBoard({ locale: "en" }));
  await page.waitForSelector(".set-col");
  const lefts = await page.locator(".set-col").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  expect(new Set(lefts).size).toBeGreaterThan(1);
});

test("phone overview: the decision waiting for you keeps a readable width", async ({ page }) => {
  await open(page, "/#overview", goalsBoard({ locale: "en" }), 390);
  await page.waitForSelector(".view");
  const narrow = await page.locator(".view .qrow .t").evaluateAll((els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().width < 150).map((e) => e.textContent));
  expect(narrow).toEqual([]);
});
