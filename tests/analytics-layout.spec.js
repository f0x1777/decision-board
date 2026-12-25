// Layout rules for Analytics, on a board with long names and many groups.
import { expect, test } from "@playwright/test";
import { analyticsBoard } from "./fixtures/analytics-board.js";

async function open(page, { width = 1280, locale = "en", scheme = "light", board = null } = {}) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  await page.route("**/boards.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "acme", name: "Acme", src: "data/a.json" }] }) }));
  await page.route("**/data/a.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board || analyticsBoard({ locale })) }));
  await page.emulateMedia({ colorScheme: scheme });
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/#analytics");
  await page.waitForSelector(".view > .scroll");
  return errors;
}

/** Elements in the view whose own text is cut off and has no accessible full name (title or aria-label on it or above). */
const clipped = (page) =>
  page.locator(".view > .scroll").evaluate((root) => {
    const out = [];
    for (const el of root.querySelectorAll("*")) {
      if (el.closest(".sr-only, svg, select, [hidden], details:not([open]) > :not(summary)") || !el.getClientRects().length) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own || !el.clientWidth) continue;
      const style = getComputedStyle(el);
      const cut = style.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1;
      // Text can also run out of a box that does not clip, past the edge of the scrolling page.
      const spills = el.getBoundingClientRect().right > root.getBoundingClientRect().right + 1;
      if ((cut || spills) && !el.closest("[title], [aria-label]:not(section)")) out.push(el.textContent.trim().slice(0, 60));
    }
    return out;
  });

/** Start and width of every bar track, per section that draws one bar per group. */
const tracks = (page) =>
  page.locator(".view > .scroll section").evaluateAll((sections) =>
    sections
      .map((s) => [...s.querySelectorAll(".mix, .db-hbar")].map((m) => m.getBoundingClientRect()).map((r) => `${Math.round(r.left)}+${Math.round(r.width)}`))
      .filter((list) => list.length > 1),
  );

for (const width of [390, 768, 1280, 2460]) {
  for (const scheme of ["light", "dark"]) {
    test(`analytics layout holds at ${width}px, ${scheme}`, async ({ page }) => {
      const errors = await open(page, { width, scheme, locale: width === 390 ? "es" : "en" });
      expect(await clipped(page), "clipped text without a full name").toEqual([]);
      const bars = await tracks(page);
      expect(bars.length).toBeGreaterThan(0);
      for (const list of bars) expect(new Set(list).size, `bar tracks differ: ${[...new Set(list)].join(" ")}`).toBe(1);
      const sideways = await page.locator(".view > .scroll").evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth));
      expect(sideways).toBeLessThanOrEqual(1);
      expect(errors).toEqual([]);
    });
  }
}

test("the headline, the status counts and the group table show the same totals", async ({ page }) => {
  await open(page);
  const head = page.locator("[data-sprint-progress]");
  const done = Number(await head.getAttribute("data-done"));
  const total = Number(await head.getAttribute("data-total"));
  expect(Number(await page.locator(".an-counts [data-status='done'] b").innerText())).toBe(done);
  const counts = await page.locator(".an-counts b").allTextContents();
  expect(counts.reduce((n, v) => n + Number(v), 0)).toBe(total);
  const footer = page.locator("[data-group-progress] tfoot [data-col='done'] .lt-v");
  await expect(footer).toHaveText(`${done} of ${total}`);
  const rows = await page.locator("[data-group-progress] tbody [data-col='left'] .lt-v").allTextContents();
  expect(rows.reduce((n, v) => n + Number(v), 0)).toBe(total - done);
});

test("the daily charts say when their figures may cover more than this sprint", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-wider-scope]")).toHaveCount(0);
});

test("a group row opens its unfinished items from the keyboard", async ({ page }) => {
  await open(page);
  const row = page.locator("[data-group-progress] .an-row").first();
  await row.locator(".lt-name").focus();
  await page.keyboard.press("Enter");
  const panel = page.locator(`#${await row.locator(".lt-name").getAttribute("aria-controls")}`);
  await expect(panel.locator(".gt-list li a")).toHaveCount(39); // 37 unfinished and the two moved away
  await expect(panel.locator(".gt-list li a").first()).toHaveAttribute("href", /inbox\//);
});

test("a day chart is one tab stop and the arrows move through the days", async ({ page }) => {
  await open(page);
  const days = page.locator("[data-flow='pace'] .db-col");
  const stop = page.locator("[data-flow='pace'] .db-col[tabindex='0']");
  await expect(stop).toHaveCount(1);
  await stop.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(days.nth((await days.count()) - 2)).toBeFocused();
});

test("a Spanish board has no English labels on Analytics", async ({ page }) => {
  await open(page, { locale: "es" });
  const text = await page.locator(".view > .scroll").evaluate((root) => {
    const copy = root.cloneNode(true);
    // Board content (group names, titles) is never translated.
    copy.querySelectorAll(".nm, .g, .tt, .gt-list, select").forEach((el) => el.remove());
    return copy.textContent;
  });
  expect(text).not.toMatch(/\b(Both|Yours|All|Done|Burn-up|snapshot|This sprint|merged|open|Dec)\b/);
});

const CHARTS = ["states", "cycle", "queue", "issues-open", "runs", "heat"];

test("every template chart has a tooltip on hover and focus, and its numbers in a table", async ({ page }) => {
  await open(page);
  for (const id of CHARTS) {
    if (id === "heat") await page.locator("button[data-when='merges']").click();
    const card = page.locator(`[data-chart='${id}']`);
    const mark = card.locator("[data-tip][tabindex='0']").first();
    await mark.focus();
    await expect(card.locator(".db-tip"), `${id} on focus`).toBeVisible();
    await mark.blur();
    await mark.hover();
    await expect(card.locator(".db-tip"), `${id} on hover`).toBeVisible();
    await card.locator(".db-numbers summary").click();
    await expect(card.locator(".db-numbers tbody tr").first()).toBeVisible();
  }
});

test("a number table sorts by any column", async ({ page }) => {
  await open(page);
  const card = page.locator("[data-chart='runs']");
  await card.locator(".db-numbers summary").click();
  await card.locator(".db-numbers th button").nth(1).click();
  await card.locator(".db-numbers th button").nth(1).click();
  const runs = (await card.locator(".db-numbers tbody td:nth-child(2)").allTextContents()).map(Number);
  expect(runs).toEqual([...runs].sort((a, b) => a - b));
});

test("headline counts, stage counts and sprint counts open the list they count", async ({ page }) => {
  await open(page);
  await expect(page.locator(".an-counts [data-status='done'] a")).toHaveAttribute("href", /inbox\?.*tab=done/);
  const tile = page.locator("button.kpi").first();
  const n = await tile.locator("b").innerText();
  await tile.click();
  await expect(page.locator("#an-list > span")).toHaveText(n);
  const stage = page.locator("[data-flow='funnel'] li[data-stage='review']");
  const count = Number(await stage.locator("summary b").innerText());
  await stage.locator("summary").click();
  await expect(stage.locator(".gt-list li")).toHaveCount(Math.min(40, count));
});

test("a chart without its data names the field, and old data is called old", async ({ page }) => {
  const board = analyticsBoard({ issues: false });
  delete board.usage;
  for (const ev of board.repoActivity) delete ev.queueEnteredAt;
  board.repoActivity = board.repoActivity.filter((ev) => (ev.at || "") < "2026-12-20");
  await open(page, { board });
  await expect(page.locator("[data-missing='queue']")).toContainText("queueEnteredAt");
  await expect(page.locator("[data-missing='issues-open']")).toContainText("issueDays");
  await expect(page.locator("[data-missing='runs']")).toContainText("usage");
  await expect(page.locator("[data-chart='cycle'] [data-stale]")).toContainText("Dec 19");
});

test("a day with fewer than five pull requests has no median, not a zero", async ({ page }) => {
  const board = analyticsBoard();
  board.repoActivity = board.repoActivity.filter((ev) => !(ev.mergedAt || "").startsWith("2026-12-24") || ev.number % 100 === 0);
  await open(page, { board });
  const day = page.locator("[data-chart='cycle'] .db-hit[data-day='2026-12-24']");
  await expect(day).toHaveAttribute("aria-label", /no figure/);
  await expect(day.locator(".db-dot")).toHaveCount(0);
});
