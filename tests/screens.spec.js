import { expect, test } from "@playwright/test";
import { flowBoard } from "./fixtures/flow-board.js";

// Decisions, Log, Goals, Roadmap counts and the Analytics lane share.
async function open(page, board, hash, { width = 1400, height = 900 } = {}) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/boards.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "flow", name: "Flow", src: "data/flow.json" }] }) }));
  await page.route("**/data/flow.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height });
  await page.goto(hash);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  return errors;
}

test("Decisions: pending first, then answered and executed, and a row opens its detail", async ({ page }) => {
  const board = flowBoard();
  board.items.push({ id: "Q-1", kind: "decision", title: "Keep the old importer?", status: "todo", sprint: "s1", owner: "you", askedAt: "2026-12-08T10:00:00Z", question: "q1" });
  board.questions = [{ id: "q1", item: "Q-1", prompt: "Keep it?", options: [{ id: "A", label: "Keep" }, { id: "B", label: "Drop" }], recommended: "B" }];
  board.items.find((i) => i.id === "B-1").status = "done";
  board.register.push({ id: "D6", at: "2026-12-09T09:00:00Z", actor: "operator", kind: "decision", text: "q-7: B «Ship behind a flag» after the review.", items: ["B-1"] });
  const errors = await open(page, board, "/#register");
  const order = await page.locator(".rg-status").evaluateAll((els) => els.map((el) => el.dataset.status));
  expect(order).toEqual(["pending", "answered", "executed"]);
  await expect(page.locator(".rg-status[data-status='pending'] .rg-e")).toContainText("Keep the old importer?");
  await expect(page.locator(".rg-status[data-status='pending'] .rg-e")).toContainText("recommends Drop");
  // Executed: every linked item is on the board and done. D4 also names ZZ-9, which is not, so it stays answered.
  const executed = await page.locator(".rg-status[data-status='executed'] .rg-e").evaluateAll((els) => els.map((el) => el.dataset.id));
  expect(executed.sort()).toEqual(["D3", "D6"]);
  await expect(page.locator(".rg-e[data-id='D6'] .rg-choice")).toHaveText("B Ship behind a flag");
  // The detail pane shows the choice, the full text and the items with their status.
  await page.locator(".rg-e[data-id='D6'] .rg-t").click();
  // The selected row keeps its height (no class collision with other styles).
  const sel = page.locator(".rg-e[data-id='D6']");
  await expect(sel).toHaveAttribute("aria-current", "true");
  expect((await sel.boundingBox()).height).toBeGreaterThan(40);
  const detail = page.locator(".rg-detail [data-detail='D6']");
  await expect(detail).toContainText("Chose B · Ship behind a flag");
  await expect(detail.locator(".rg-d-item")).toContainText("Beta cache");
  // The status chips filter.
  await page.locator(".rg-statuses [data-status='executed']").click();
  expect(await page.locator(".rg-status").evaluateAll((els) => els.map((el) => el.dataset.status))).toEqual(["executed"]);
  expect(errors).toEqual([]);
});

test("Log: one timeline grouped by day, with kind chips, a weekly summary and PR links", async ({ page }) => {
  const board = flowBoard();
  board.repoActivity[1].title = "Importer core";
  board.repoActivity[1].url = "https://git.example.org/o/r/pull/1";
  board.activity = [{ id: "x1", at: "2026-12-09T09:00:00Z", actor: "you", item: "A-1", text: "confirmed the release package", human: true }];
  const errors = await open(page, board, "/#log");
  const days = await page.locator(".au-day").evaluateAll((els) => els.map((el) => el.dataset.day));
  expect(days[0]).toBe("2026-12-09");
  expect([...days].sort().reverse()).toEqual(days);
  await expect(page.locator("li.au[data-kind='confirm']").first()).toContainText("confirmed the release package");
  const merge = page.locator("li.au[data-kind='merge']", { hasText: "Importer core" });
  await expect(merge.locator("a.pr")).toHaveAttribute("href", "https://git.example.org/o/r/pull/1");
  await expect(page.locator("[data-audit-summary] [data-kind='decision'] b")).toHaveText(/\d+/);
  await page.locator(".au-kinds [data-kind='merge']").click();
  expect(new Set(await page.locator("li.au").evaluateAll((els) => els.map((el) => el.dataset.kind)))).toEqual(new Set(["merge"]));
  await page.getByRole("searchbox", { name: "Search the log" }).fill("importer core");
  await expect(page.locator("li.au")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("Goals: a goal with a previous measurement shows its trend toward the target", async ({ page }) => {
  const board = flowBoard();
  board.goals = [
    { id: "g1", label: "Coverage", unit: "%", baseline: 10, target: 90, current: 40, previous: { value: 30, at: "2026-12-01" }, status: "on_track", lane: "a" },
    { id: "g2", label: "Errors", unit: "%", baseline: 14, target: 10, current: 13, previous: { value: 12 }, status: "behind" },
  ];
  await open(page, board, "/#goals");
  const cards = page.locator("article.goal");
  expect(await cards.evaluateAll((els) => els.map((el) => el.dataset.goal))).toEqual(["g2", "g1"]);
  await expect(page.locator("article[data-goal='g1'] .gtrend")).toHaveAttribute("data-trend", "better");
  await expect(page.locator("article[data-goal='g1'] .gtrend")).toContainText("+10%");
  await expect(page.locator("article[data-goal='g2'] .gtrend")).toHaveAttribute("data-trend", "worse");
  await expect(page.locator("article[data-goal='g1'] .goal-lane")).toHaveText("Alpha");
  await expect(page.locator("[data-goal-summary] [data-status='behind'] b")).toHaveText("1");
});

test("Roadmap and detail count PRs and issues apart, with the same numbers", async ({ page }) => {
  const board = flowBoard();
  const a1 = board.items.find((i) => i.id === "A-1");
  a1.start = "2026-12-02";
  a1.due = "2026-12-12";
  a1.links.push({ type: "issue", number: 70, state: "closed" }, { type: "issue", number: 71, state: "open" });
  await open(page, board, "/#roadmap");
  const row = page.locator(".rm-l", { hasText: "A-1" });
  await expect(row.locator(".wk-pr")).toHaveAttribute("aria-label", "PRs 1/3 merged");
  await expect(row.locator(".iss-prog .rm-ptxt")).toHaveText("1/2 resolved");
  await expect(page.getByRole("link", { name: /^A-1 / })).toContainText("PRs 1/3 merged");
  await page.goto("/#inbox/A-1?tab=waiting");
  await expect(page.locator("#h-linked [data-work]")).toHaveText("PRs 1/3 merged · Issues 1/2 resolved");
});

test("Analytics: merged PRs by lane as a donut whose legend adds up, hidden for one lane", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#analytics");
  const share = page.locator("[data-share]");
  await expect(share.locator("svg.an-donut path")).toHaveCount(2);
  const rows = share.locator("tbody tr");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Beta");
  await expect(rows.first()).toContainText("67%");
  const sum = await share.locator("tbody td.num:not(.sub)").evaluateAll((els) => els.reduce((n, el) => n + Number(el.textContent), 0));
  await expect(share.locator(".an-donut-n")).toHaveText(String(sum));
  await page.goto("/#analytics?lane=a");
  await expect(page.locator("[data-share]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("Decisions and Log read in Spanish on a Spanish board, day headings included", async ({ page }) => {
  const board = flowBoard();
  board.project.locale = "es";
  await open(page, board, "/#register");
  await expect(page.locator(".rg-e[data-id='D1'] .rg-who")).toHaveText("Vos");
  await expect(page.locator(".rg-e[data-id='D4'] .rg-who")).toHaveText("Agente");
  await expect(page.locator(".rg-day[data-day='2026-12-08'] h3")).toContainText("8 dic");
  await page.goto("/#log");
  await expect(page.locator(".au-day[data-day='2026-12-05'] h3")).toContainText("5 dic 2026");
});
