import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Every count on screen equals the length of the list it opens.
const DEMO = JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));

function fixture() {
  const board = JSON.parse(JSON.stringify(DEMO));
  board.people.push({ id: "group-a", name: "Group A", kind: "agent" }, { id: "group-b", name: "Group B", kind: "agent" });
  const statuses = ["done", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"];
  for (let i = 0; i < 28; i++) {
    board.items.push({ id: `N-${i}`, kind: "task", title: `Invented task ${i}`, sprint: board.currentSprint, lane: board.lanes[i % board.lanes.length].id, group: i % 2 ? "group-a" : "group-b", status: statuses[i % statuses.length], needs: i % 3 ? "agent" : "you" });
  }
  return board;
}

async function open(page, board, hash, width) {
  await page.route("**/data/counts.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/counts.json${hash}`);
  await page.waitForSelector(".view");
}

const rows = (page) => page.locator(".list a.item");

/** `{ href, n }` for every link whose text holds a number, inside `selector`. */
const links = (page, selector) =>
  page.locator(selector).evaluateAll((els) =>
    els.map((el) => {
      const value = el.querySelector(".n, b") || el;
      return { href: el.getAttribute("href"), n: Number(value.textContent.match(/\d+/)?.[0] ?? 0), what: el.getAttribute("aria-label") || el.textContent };
    }),
  );

for (const width of [1400, 390]) {
  test(`at ${width}px every lane, group and overview number opens exactly what it counted`, async ({ page }) => {
    test.setTimeout(120000);
    const board = fixture();
    await open(page, board, "#overview", width);
    const all = [
      ...(await links(page, "#side a.lane, #side a.foryou")),
      ...(await links(page, "[data-home-section='groups'] a.lrow, [data-home-section='groups'] a.foryou")),
      ...(await links(page, "table.prog a.count, table.prog a.foryou")),
      ...(await links(page, "[data-kpi='needs'], [data-kpi='moving'], [data-kpi='blocked']")),
      ...(await links(page, "[data-risk-total] a")),
    ];
    for (const lane of board.lanes) expect(all.some((l) => l.href.includes(`lane=${lane.id}`)), lane.id).toBe(true);
    for (const group of ["group-a", "group-b"]) expect(all.some((l) => l.href.includes(`agent=${group}`)), group).toBe(true);
    for (const link of all) {
      await page.evaluate((href) => (location.hash = href), link.href);
      await expect(page.locator("#h-inbox")).toBeVisible();
      await expect(rows(page), `${link.what} ${link.href}`).toHaveCount(link.n);
    }
  });
}

test("an empty filtered list names the filter, links the lists that have items and clears", async ({ page }) => {
  const board = fixture();
  board.items.push({ id: "Q-1", kind: "task", title: "Only finished work", sprint: board.currentSprint, lane: "quiet", status: "done", needs: "agent" });
  board.lanes.push({ id: "quiet", name: "Quiet", color: "#888888" });
  await open(page, board, "#inbox?lane=quiet", 1400);
  const empty = page.locator("[data-empty-filtered]");
  await expect(empty).toContainText("Quiet");
  await expect(empty.getByRole("link", { name: "Done 1" })).toBeVisible();
  await empty.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows(page).first()).toBeVisible();
});

test("the overview says what moved, and says when snapshots are too few", async ({ page }) => {
  const board = fixture();
  board.project.asOf = "2026-12-10T12:00:00Z";
  board.snapshots = [
    { date: "2026-12-09", counts: { done: 10, todo: 5, cancelled: 2 } },
    { date: "2026-12-10", counts: { done: 14, todo: 4, cancelled: 3 }, total: 21 },
  ];
  await open(page, board, "#overview", 390);
  await expect(page.locator("[data-move='1']")).toContainText("4 closed · 3 added · net -1 open");
  await expect(page.locator("[data-move='7']")).toContainText("Not enough daily snapshots yet");
});

test("overview count links drop the action chip, and a prototype tab name is ignored", async ({ page }) => {
  const board = fixture();
  board.items.push({ id: "Q-2", kind: "decision", title: "Pick one", sprint: board.currentSprint, lane: board.lanes[0].id, status: "todo", needs: "you", question: "q-2" });
  board.questions = [...(board.questions || []), { id: "q-2", item: "Q-2", prompt: "Which?", options: [{ id: "A", label: "A" }, { id: "B", label: "B" }] }];
  await open(page, board, "#inbox", 390);
  await page.locator("button[data-act-filter='do']").click();
  await page.evaluate(() => (location.hash = "#overview"));
  const needs = page.locator("[data-kpi='needs']");
  const n = Number(await needs.locator("b").textContent());
  for (const link of await page.locator("table.prog a.count:visible, table.prog a.foryou:visible").all()) {
    const box = await link.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
  }
  await needs.click();
  await expect(rows(page)).toHaveCount(n);
  await page.evaluate(() => (location.hash = "#inbox?tab=__proto__"));
  await expect(page.locator("#h-inbox")).toBeVisible();
  await expect(rows(page).first()).toBeVisible();
});
