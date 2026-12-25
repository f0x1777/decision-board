import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The four answers at the top of the Overview, with invented data.
const DEMO = JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));

async function open(page, { mutate = null, hash = "#overview", width = 1400 } = {}) {
  const board = JSON.parse(JSON.stringify(DEMO));
  board.project.asOf = "2026-12-10T12:00:00Z";
  if (mutate) mutate(board);
  await page.route("**/data/answers.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/answers.json${hash}`);
  await page.waitForSelector("[data-home]");
}

const snaps = (done) => [{ date: "2026-12-05", counts: { done: done[0], todo: 5 - done[0] } }, { date: "2026-12-09", counts: { done: done[1], todo: 5 - done[1] } }];

test("the headline says on time, behind, or that the record cannot tell", async ({ page }) => {
  await open(page, { mutate: (b) => { b.snapshots = []; } });
  await expect(page.locator("#h-ov")).toContainText("4 tasks to go in 4 days");
  await expect(page.locator("#h-ov")).not.toContainText(/On time|Behind/);
  await expect(page.locator("[data-answer='done']")).toContainText("Not enough daily record");
  await open(page, { mutate: (b) => { b.items.forEach((it, i) => { it.status = i ? "done" : "todo"; }); b.snapshots = snaps([0, 4]); } });
  await expect(page.locator("#h-ov")).toContainText("On time");
  await open(page, { mutate: (b) => { b.snapshots = snaps([1, 1]); } });
  await expect(page.locator("#h-ov")).toContainText("Behind");
});

test("a whole-board record is not compared with one month's live count", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      b.sprints.push({ id: "s-2027-01", name: "January 2027", start: "2027-01-01", length: "month" });
      b.snapshots = [{ date: "2026-12-02", counts: { done: 80, todo: 20 } }, { date: "2026-12-09", counts: { done: 90, todo: 20 } }];
    },
  });
  await expect(page.locator("#h-ov")).not.toContainText(/On time|Behind/);
  await expect(page.locator("[data-answer='moved']")).toContainText("Counts every month");
  await open(page, { hash: "#overview?sprint=s-2027-01", mutate: (b) => { b.sprints.push({ id: "s-2027-01", name: "January 2027", start: "2027-01-01", length: "month" }); } });
  await expect(page.locator("#h-ov")).toHaveText("January 2027 has not started yet");
  await expect(page.locator("[data-home-kpis]")).toHaveCount(0);
});

test("a queue figure older than six hours says so", async ({ page }) => {
  await open(page, { mutate: (b) => { b.queueStats = { size: 3, perHour: {}, computedAt: "2026-12-09T01:00:00Z" }; } });
  await expect(page.locator("[data-queue-old]")).toBeVisible();
});

test("For you lists five, soonest first, and the rest behind one button", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      for (let i = 0; i < 8; i++) b.items.push({ id: `Y-${i}`, kind: "task", title: `Invented errand ${i}`, sprint: b.currentSprint, status: "todo", needs: "you", due: `2026-12-${20 - i}` });
    },
  });
  const card = page.locator("#h-needs").locator("..");
  const total = Number(await page.locator("[data-kpi='needs'] b").textContent());
  await expect(card.locator(".pv-row")).toHaveCount(total);
  await expect(card.locator(".pv-row:visible")).toHaveCount(5);
  await card.locator("[data-pv-all]").click();
  await expect(card.locator(".pv-row:visible")).toHaveCount(total);
});

for (const width of [390, 768, 1280, 2460]) {
  test(`no sideways scroll at ${width}px in Spanish with long text`, async ({ page }) => {
    await open(page, { width, mutate: (b) => { b.project.locale = "es"; b.items.forEach((it) => { it.title = `${it.title} ${"texto muy largo ".repeat(12)}`; it.exclusive = "Solo la persona dueña de la cuenta puede entrar y hacerlo, nadie más"; }); } });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect(await page.locator(".view>.scroll").evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  });
}
