import { expect, test } from "@playwright/test";
import { bareBoard, flowBoard } from "./fixtures/flow-board.js";

async function open(page, board, hash, { width = 1280, height = 900, dark = false } = {}) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await page.route("**/boards.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "flow", name: "Flow", src: "data/flow.json" }] }) }));
  await page.route("**/data/flow.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width, height });
  await page.goto(hash);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  return errors;
}

async function noSideways(page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(1);
}

// ---------- decisions register ----------

test("the register lists decisions by day, newest first, and the nav shows it", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#register");
  await expect(page.locator("nav a[href$='register']")).toBeVisible();
  await expect(page.locator("#h-rg")).toHaveText("Decisions");
  await expect(page.locator("#rg-count")).toHaveText("· 5 decisions");
  const days = await page.locator(".rg-day").evaluateAll((els) => els.map((el) => el.dataset.day));
  expect(days).toEqual(["2026-12-09", "2026-12-08", "2026-12-05", "2026-12-01"]);
  await expect(page.locator(".rg-day[data-day='2026-12-08'] .rg-e")).toHaveCount(2);
  // entries link to their items; an id that is not an item stays text.
  const d4 = page.locator(".rg-e[data-id='D4']");
  await expect(d4.locator("a.iid", { hasText: "B-1" })).toHaveAttribute("href", /#inbox\/B-1|#\/p\/flow\/inbox\/B-1/);
  await expect(d4.locator("span.iid", { hasText: "ZZ-9" })).toBeVisible();
  await expect(page.locator(".rg-e[data-id='D2'] a.rg-src")).toHaveAttribute("href", "https://example.org/policy");
  expect(errors).toEqual([]);
});

test("register filters: search, who, kind, range, and item combine", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#register");
  const ids = () => page.locator(".rg-e").evaluateAll((els) => els.map((el) => el.dataset.id));

  await page.getByRole("searchbox", { name: "Search decisions" }).fill("rollback");
  await expect(page.locator("#rg-count")).toHaveText("· 1 of 5");
  expect(await ids()).toEqual(["D2"]);
  await page.getByRole("searchbox", { name: "Search decisions" }).fill("");
  expect(await ids()).toEqual(["D5", "D4", "D3", "D2", "D1"]);

  // Search comes first; who, kind, item and range sit behind Filters.
  await page.locator(".rg-more summary").click();
  await page.getByLabel("Who").selectOption("operator");
  expect(await ids()).toEqual(["D3", "D1"]);
  await page.getByLabel("Kind").selectOption("cut");
  expect(await ids()).toEqual(["D3"]);
  await page.getByLabel("Who").selectOption("");
  await page.getByLabel("Kind").selectOption("");

  // asOf is Dec 9: 7 days is Dec 3..9, today is Dec 9.
  await page.getByRole("button", { name: "7 days" }).click();
  expect(await ids()).toEqual(["D5", "D4", "D3", "D2"]);
  await page.getByRole("button", { name: "Today" }).click();
  expect(await ids()).toEqual(["D5"]);
  await page.getByRole("button", { name: "Custom" }).click();
  await page.locator("[data-fk='rg-from']").fill("2026-12-05");
  await page.locator("[data-fk='rg-to']").fill("2026-12-08");
  expect(await ids()).toEqual(["D4", "D3", "D2"]);
  await page.getByRole("button", { name: "All", exact: true }).click();

  await page.getByLabel("Item").selectOption("A-1");
  await page.waitForURL(/tab=A-1/);
  expect(await ids()).toEqual(["D2", "D1"]);
  await page.getByLabel("Who").selectOption("bot");
  expect(await ids()).toEqual(["D2"]);
  await page.getByLabel("Who").selectOption("agent");
  await expect(page.getByText("Nothing matches these filters")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.locator("#rg-count")).toHaveText("· 5 decisions");
  expect(errors).toEqual([]);
});

test("an item's detail shows its decisions and links to the register", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#inbox/B-1");
  const block = page.locator(".rg-item");
  await expect(block.locator("h3")).toContainText("Decisions");
  await expect(block.locator(".rg-e")).toHaveCount(3);
  await expect(page.locator(".rg-item").getByText("Drop the dark variant")).toBeVisible();
  await block.getByRole("link", { name: /decisions|register/i }).click();
  await page.waitForURL(/register.*tab=B-1/);
  await expect(page.locator("#rg-count")).toHaveText("· 3 of 5");
  expect(errors).toEqual([]);
});

test("an item with no decisions shows no block, and a board without a register hides the nav entry", async ({ page }) => {
  const errors = await open(page, bareBoard(), "/#inbox/A-2");
  await expect(page.locator(".rg-item")).toHaveCount(0);
  await expect(page.locator("nav a[href$='register']")).toHaveCount(0);
  await page.goto("/#register");
  await expect(page.getByText("No decisions recorded yet")).toBeVisible();
  await expect(page.locator(".empty pre")).toContainText('"id": "D12"');
  expect(errors).toEqual([]);
});

// ---------- roadmap pipeline ----------

test("the roadmap pipeline shows group, item and pull requests with stage chips, and a funnel", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#roadmap");
  await page.getByRole("link", { name: "Pipeline" }).click();
  await page.waitForURL(/tab=pipeline/);

  const chip = (stage) => page.locator(`.pl-chips .rm-chip[data-stage='${stage}']`);
  // 6 PRs: lane PR 50 (queue), 1 released, 2 review, 3 draft, 4 merged -> integrated, 5 queue.
  await expect(page.locator(".crumb")).toContainText("6 pull requests");
  await expect(chip("draft").locator(".pl-c")).toHaveText("1");
  await expect(chip("review").locator(".pl-c")).toHaveText("1");
  await expect(chip("queue").locator(".pl-c")).toHaveText("2");
  await expect(chip("integrated").locator(".pl-c")).toHaveText("1");
  await expect(chip("released").locator(".pl-c")).toHaveText("1");
  await expect(page.locator("#pl-funnel .fn i")).toHaveCount(5);

  const alpha = page.locator(".pl-g[data-group='a']");
  await expect(alpha.locator("h2")).toContainText("Alpha");
  await expect(alpha.locator(".pl-direct .pl-pr")).toHaveCount(1);
  const a1 = alpha.locator(".pl-it[data-item='A-1']");
  await expect(a1.locator(".pl-pr")).toHaveCount(3);
  await expect(a1.locator(".pl-pr[data-stage='released'] .stg")).toHaveText("Released");
  await expect(a1.locator(".pl-pr[data-stage='review'] .stg")).toHaveText("In review");
  await expect(alpha.getByText("1 item without pull requests")).toBeVisible();

  // Filter by stage: queue holds the lane PR and B-1's PR 5.
  await chip("queue").click();
  await expect(page.locator(".pl-pr")).toHaveCount(2);
  await expect(page.locator(".pl-it")).toHaveCount(1);
  await expect(page.locator(".pl-it[data-item='B-1'] .pl-pr")).toHaveCount(1);
  await chip("released").click();
  await expect(page.locator(".pl-pr")).toHaveCount(3);
  await page.getByRole("button", { name: /^All/ }).click();
  await expect(page.locator(".pl-pr")).toHaveCount(6);

  // The timeline stays one click away.
  await page.getByRole("link", { name: "Timeline" }).click();
  await expect(page.locator(".pl")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the pipeline uses the default stages when the board names none, and says what is missing", async ({ page }) => {
  const board = flowBoard();
  delete board.project.stages;
  const errors = await open(page, board, "/#roadmap?tab=pipeline");
  await expect(page.locator(".pl-chips .rm-chip[data-stage='integrated']")).toContainText("Integrated");
  await expect(page.locator(".pl-chips .rm-chip[data-stage='closed']")).toBeVisible();
  expect(errors).toEqual([]);
});

test("the pipeline says what to add when no pull request is linked", async ({ page }) => {
  const errors = await open(page, bareBoard(), "/#roadmap?tab=pipeline");
  await expect(page.getByText("No pull requests linked yet")).toBeVisible();
  await expect(page.locator(".empty pre")).toContainText('"stage": "review"');
  expect(errors).toEqual([]);
});

// ---------- flow analytics ----------

test("analytics draws merged per day, cycle and queue time, lanes, the funnel and the burn-up", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#analytics");
  const merged = page.locator("[data-flow='merged']");
  await expect(merged.locator(".fl-col")).toHaveCount(31);
  await expect(merged.locator(".fl-avg")).toHaveCount(31);
  await expect(merged.locator(".an-cap")).toContainText("3 pull requests merged");
  await expect(merged.locator("table.sr-only tbody tr")).toHaveCount(31);
  await expect(merged.locator(".fl-col").nth(4)).toHaveAttribute("aria-label", /Dec 5 · 1 merged pull request · 7-day average 0.43/);

  // cycle 6h, 24h, 72h -> median 1d, p90 3d. queue 1h. ci 10 and 20 -> median 15m, 30m total.
  const times = page.locator("[data-flow='times']");
  await expect(times.locator("[data-stat='cycle']")).toContainText("24h");
  await expect(times.locator("[data-stat='cycle']")).toContainText("p90 3d");
  await expect(times.locator("[data-stat='queue']")).toContainText("1h");
  await expect(times.locator("[data-stat='ci']")).toContainText("15m");
  await expect(times.locator("[data-stat='ci']")).toContainText("30m total");

  const lanes = page.locator("[data-flow='lanes'] .an-row");
  await expect(lanes).toHaveCount(2);
  await expect(lanes.first()).toContainText("Beta");
  await expect(lanes.first()).toContainText("2 merged");
  await expect(lanes.first()).toContainText("median cycle");

  const funnel = page.locator("[data-flow='funnel']");
  await expect(funnel.locator("li[data-stage='integrated'] b")).toHaveText("2");
  await expect(funnel.locator("li[data-stage='released'] b")).toHaveText("1");

  const burn = page.locator("[data-flow='burnup']");
  await expect(burn.locator("svg.fl-burn polyline")).toHaveCount(2);
  await expect(burn.locator(".an-cap")).toContainText("0 of 3 done on Dec 9");
  await expect(burn.locator("table.sr-only tbody tr")).toHaveCount(3);
  await expect(page.locator(".fl-missing")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the lane filter narrows the flow sections, and commit and decision tabs hide them", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#analytics?lane=a");
  await expect(page.locator("[data-flow='merged'] .an-cap")).toContainText("1 pull request merged");
  await expect(page.locator("[data-flow='lanes'] .an-row")).toHaveCount(1);
  await page.goto("/#analytics?tab=commit");
  await expect(page.locator("[data-flow-root]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("analytics empty states say which field is missing", async ({ page }) => {
  const errors = await open(page, bareBoard(), "/#analytics");
  const need = (id) => page.locator(`.fl-missing[data-missing='${id}']`);
  await expect(need("merged")).toContainText("mergedAt");
  await expect(need("lanes")).toContainText("lane");
  await expect(need("funnel")).toContainText("links");
  await expect(need("burnup")).toContainText("snapshots");
  await expect(page.locator("[data-stat='cycle'] .fl-need")).toContainText("openedAt");
  await expect(page.locator("[data-stat='queue'] .fl-need")).toContainText("queueEnteredAt");
  await expect(page.locator("[data-stat='ci'] .fl-need")).toContainText("ciMinutes");
  expect(errors).toEqual([]);
});

test("the bundled sample shows flow data from its links and snapshots", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#analytics");
  await page.waitForSelector(".app");
  await expect(page.locator("[data-flow='merged'] .fl-col").first()).toBeVisible();
  await expect(page.locator("[data-flow='burnup'] svg.fl-burn")).toBeVisible();
  await expect(page.locator("[data-stat='cycle']")).toContainText("median");
  await page.goto("/#register");
  await expect(page.locator(".rg-e").first()).toBeVisible();
  await page.goto("/#roadmap?tab=pipeline");
  await expect(page.locator(".pl-pr").first()).toBeVisible();
  expect(errors).toEqual([]);
});

// ---------- 400px and dark mode ----------

for (const [label, opts] of [["400px", { width: 400, height: 800 }], ["400px dark", { width: 400, height: 800, dark: true }], ["desktop dark", { width: 1280, height: 900, dark: true }]]) {
  test(`register, pipeline and analytics fit and render at ${label}`, async ({ page }) => {
    const errors = await open(page, flowBoard(), "/#register", opts);
    await expect(page.locator(".rg-e").first()).toBeVisible();
    await noSideways(page);
    await page.goto("/#roadmap?tab=pipeline");
    await expect(page.locator(".pl-pr").first()).toBeVisible();
    await expect(page.locator(".stg").first()).toBeVisible();
    await noSideways(page);
    if (opts.dark) {
      const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const [r, g, b] = bg.match(/\d+/g).map(Number);
      expect((r + g + b) / 3).toBeLessThan(90);
      const chip = await page.locator(".stg").first().evaluate((el) => getComputedStyle(el).color);
      expect(chip).not.toBe("rgb(0, 0, 0)");
    }
    await page.goto("/#analytics");
    await expect(page.locator("[data-flow='burnup'] svg.fl-burn")).toBeVisible();
    await expect(page.locator("[data-flow='merged'] .fl-col").first()).toBeVisible();
    await noSideways(page);
    expect(errors).toEqual([]);
  });
}

// ---------- review findings on #28 ----------

test("lane-owned pull requests stay visible when grouping by agent or none", async ({ page }) => {
  const board = bareBoard();
  board.lanes[0].links = [{ type: "pr", number: 50, title: "Lane-wide cleanup", state: "review", url: "https://git.example.org/o/r/pull/50" }];
  const errors = await open(page, board, "/#roadmap?tab=pipeline");
  await expect(page.locator(".pl-pr")).toHaveCount(1);
  for (const mode of ["agent", "none"]) {
    await page.locator(`[data-fk='pl-group-${mode}']`).click();
    await expect(page.locator(".crumb").first()).toContainText("1 pull request");
    await expect(page.locator(".pl-pr")).toHaveCount(1);
    await expect(page.locator(".pl-pr .pl-n")).toHaveText("#50");
  }
  await page.locator("[data-fk='pl-group-lane']").click();
  expect(errors).toEqual([]);
});

test("a PR link without a url renders its number as text, not a link to the board", async ({ page }) => {
  const board = bareBoard();
  board.items[0].links = [{ type: "pr", number: 7, title: "No url", state: "open" }];
  await open(page, board, "/#roadmap?tab=pipeline");
  const n = page.locator(".pl-pr .pl-n");
  await expect(n).toHaveText("#7");
  expect(await n.evaluate((el) => el.tagName)).toBe("SPAN");
});

test("a stage selected on one project does not hide the PRs of another", async ({ page }) => {
  const a = bareBoard();
  a.project.stages = [{ id: "qa", label: "QA", color: "amber" }, { id: "review", label: "Review", color: "violet" }];
  a.items[0].links = [{ type: "pr", number: 1, title: "A", state: "open", stage: "qa", url: "https://git.example.org/o/r/pull/1" }];
  const b = bareBoard();
  b.project.id = "other";
  b.project.name = "Other";
  b.items[0].links = [{ type: "pr", number: 2, title: "B", state: "open", url: "https://git.example.org/o/r/pull/2" }];
  await page.route("**/boards.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "flow", name: "Flow", src: "data/flow.json" }, { id: "other", name: "Other", src: "data/other.json" }] }) }));
  await page.route("**/data/flow.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(a) }));
  await page.route("**/data/other.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(b) }));
  await page.goto("/#/p/flow/roadmap?tab=pipeline");
  await page.waitForSelector(".pl-chips");
  await page.locator(".pl-chips .rm-chip[data-stage='qa']").click();
  await expect(page.locator(".pl-pr")).toHaveCount(1);
  await page.goto("/#/p/other/roadmap?tab=pipeline");
  await expect(page.locator(".pl-pr")).toHaveCount(1);
  await expect(page.locator(".pl-pr .pl-n")).toHaveText("#2");
  await expect(page.locator(".pl-chips .rm-chip[aria-pressed='true']")).toHaveText(/^All/);
});

test("Today in the register follows the board timezone", async ({ page }) => {
  const board = flowBoard();
  board.project.timezone = "Asia/Tokyo";
  board.project.asOf = "2026-12-09T23:30:00Z"; // Dec 10, 08:30 in Tokyo
  board.register = [{ id: "T1", at: "2026-12-09T22:00:00Z", actor: "bot", kind: "policy", text: "Made this morning in Tokyo." }];
  await open(page, board, "/#register");
  await page.locator(".rg-more summary").click();
  await page.getByRole("button", { name: "Today" }).click();
  await expect(page.locator(".rg-e[data-id='T1']")).toHaveCount(1);
});

test("the burn-up spaces snapshots by date", async ({ page }) => {
  const board = flowBoard();
  board.snapshots = [
    { date: "2026-12-01", counts: { todo: 6, done: 1 } },
    { date: "2026-12-02", counts: { todo: 5, done: 2 } },
    { date: "2026-12-09", counts: { todo: 2, done: 5 } },
  ];
  await open(page, board, "/#analytics");
  const xs = await page.locator("circle.done-dot").evaluateAll((els) => els.map((el) => Number(el.getAttribute("cx"))));
  expect(xs.length).toBe(3);
  // Dec 2 is 1/8 of the way from Dec 1 to Dec 9, not 1/2.
  expect((xs[1] - xs[0]) / (xs[2] - xs[0])).toBeCloseTo(0.125, 2);
});

test("a PR on a lane and an item counts at the item's stage when grouping by agent", async ({ page }) => {
  const board = bareBoard();
  board.lanes[0].links = [{ type: "pr", number: 8, title: "Same PR", state: "review", url: "https://git.example.org/o/r/pull/8" }];
  board.items[0].links = [{ type: "pr", number: 8, title: "Same PR", state: "queued", url: "https://git.example.org/o/r/pull/8" }];
  await open(page, board, "/#roadmap?tab=pipeline");
  await page.locator("[data-fk='pl-group-agent']").click();
  await expect(page.locator(".pl-chips .rm-chip[data-stage='queue'] .pl-c")).toHaveText("1");
  await expect(page.locator(".pl-chips .rm-chip[data-stage='review'] .pl-c")).toHaveText("0");
  await page.locator(".pl-chips .rm-chip[data-stage='queue']").click();
  await expect(page.locator(".pl-pr")).toHaveCount(1);
  await page.locator("[data-fk='pl-group-lane']").click();
});

test("a PR on a lane and an item shows once in lane grouping, at the item's stage", async ({ page }) => {
  const board = bareBoard();
  board.lanes[0].links = [{ type: "pr", number: 8, title: "Same PR", state: "review", url: "https://git.example.org/o/r/pull/8" }];
  board.items[0].links = [{ type: "pr", number: 8, title: "Same PR", state: "queued", url: "https://git.example.org/o/r/pull/8" }];
  await open(page, board, "/#roadmap?tab=pipeline");
  await expect(page.locator(".pl-pr")).toHaveCount(1);
  await page.locator(".pl-chips .rm-chip[data-stage='review']").click();
  await expect(page.locator(".pl-pr")).toHaveCount(0);
  await page.locator(".pl-chips .rm-chip[data-stage='queue']").click();
  await page.locator(".pl-chips .rm-chip[data-stage='review']").click();
  await expect(page.locator(".pl-pr")).toHaveCount(1);
});

test("analytics shows item progress per group and the sprint line without PR or commit activity", async ({ page }) => {
  const board = flowBoard();
  delete board.repoActivity;
  for (const it of board.items) delete it.links;
  delete board.lanes[0].links;
  const errors = await open(page, board, "/#analytics");
  await expect(page.locator("[data-sprint-progress]")).toContainText("0% done, 0 of 3 items");
  await expect(page.locator("[data-group-progress] .an-row")).toHaveCount(2);
  await expect(page.locator("[data-group-progress] .an-row").first()).toContainText("0 of 2 done");
  await expect(page.locator("[data-group-progress] .an-row").first()).toContainText("0 open issues");
  await page.goto("/#analytics?lane=b");
  await expect(page.locator("[data-group-progress] .an-row")).toHaveCount(1);
  await expect(page.locator("[data-sprint-progress]")).toContainText("Beta progress: 0% done, 0 of 1 items");
  expect(errors).toEqual([]);
});

test("a single open issue reads singular, the burn-up caption names the live point, and the progress line is translated", async ({ page }) => {
  const board = flowBoard();
  board.project.locale = "es";
  board.items[1].links = [{ type: "issue", id: "i1", title: "One issue", state: "open", url: "https://example.org/i/1" }];
  board.snapshots = board.snapshots.filter((s) => s.date !== "2026-12-09");
  const errors = await open(page, board, "/#analytics");
  await expect(page.locator("[data-sprint-progress]")).toContainText("Avance del sprint");
  await expect(page.locator("[data-group-progress] .an-row").first()).toContainText("1 issue abierto");
  await expect(page.locator("[data-group-progress] .an-row").first()).not.toContainText("1 issues abiertos");
  await expect(page.locator("[data-flow='burnup'] .an-cap")).toContainText("conteo en vivo");
  await expect(page.locator("[data-flow='burnup'] .an-cap")).not.toContainText("snapshot");
  expect(errors).toEqual([]);
});

test("merged per day has dated x labels, marks today, dims future days and thins on a phone", async ({ page }) => {
  const errors = await open(page, flowBoard(), "/#analytics");
  const merged = page.locator("[data-flow='merged']");
  const labels = merged.locator(".fl-x span");
  await expect(labels).toHaveCount(31);
  await expect(labels.first()).toHaveText("Dec 1");
  await expect(labels.last()).toHaveText("Dec 31");
  await expect(labels.first()).toBeVisible();
  await expect(labels.last()).toBeVisible();
  await expect(merged.locator(".fl-x span.today")).toHaveText("Dec 9");
  await expect(merged.locator(".fl-col.today")).toHaveCount(1);
  await expect(merged.locator(".fl-col.future")).toHaveCount(22);
  await expect(merged.locator(".fl-col").nth(4)).toHaveAttribute("aria-label", /Sat Dec 5 · 1 merged pull request · 7-day average 0.43/);
  // hover shows date, count and average.
  await merged.locator(".fl-col").nth(4).hover();
  await expect(merged.locator(".fl-tip")).toContainText("Dec 5");
  await expect(merged.locator(".fl-tip")).toContainText("0.43");

  // phone: thinned, first/last/today stay, none overlap.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(merged.locator(".fl-x span.today")).toBeVisible();
  const boxes = await labels.evaluateAll((els) => els.filter((el) => getComputedStyle(el).visibility !== "hidden").map((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { l: b.left, r: b.right, day: el.dataset.day };
  }));
  expect(boxes.length).toBeLessThan(31);
  expect(boxes.length).toBeGreaterThanOrEqual(4);
  expect(boxes[0].day).toBe("2026-12-01");
  expect(boxes.at(-1).day).toBe("2026-12-31");
  boxes.sort((a, b) => a.l - b.l);
  for (let i = 1; i < boxes.length; i += 1) expect(boxes[i].l).toBeGreaterThanOrEqual(boxes[i - 1].r - 0.5);
  await noSideways(page);
  expect(errors).toEqual([]);
});
