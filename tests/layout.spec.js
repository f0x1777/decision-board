import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// Layout essentials of the Overview as an executive summary.
const DEMO = JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));

async function open(page, { hash = "#overview", mutate = null, width = 1400, height = 900 } = {}) {
  const board = JSON.parse(JSON.stringify(DEMO));
  if (mutate) mutate(board);
  await page.route("**/data/layout.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height });
  await page.goto("about:blank");
  await page.goto(`/?data=data/layout.json${hash}`);
  await page.waitForSelector("[data-home]");
}

test("the summary leads with what needs the operator, then risks, then progress and delivery", async ({ page }) => {
  await open(page);
  const order = await page.locator("[data-home] > section").evaluateAll((els) => els.map((el) => el.dataset.homeSection || el.querySelector("h3")?.id || ""));
  const at = (name) => order.indexOf(name);
  expect(order[0]).toBe("h-needs");
  expect(at("attention")).toBe(1);
  expect(at("progress")).toBeGreaterThan(at("attention"));
  expect(at("delivery")).toBeGreaterThan(at("progress"));
  expect(at("trend")).toBeGreaterThan(at("progress"));
  // The agent tree is not repeated on the Overview: the sidebar carries it.
  await expect(page.locator("[data-home] .agents")).toHaveCount(0);
});

test("every KPI tile is a link with a label, and the done tile matches the lane table total", async ({ page }) => {
  await open(page);
  const tiles = page.locator("[data-home-kpis] a.hk");
  await expect(tiles).toHaveCount(await page.locator("[data-home-kpis] [data-kpi]").count());
  // The tiles keep their native link role: assistive technology announces them as links.
  await expect(page.locator("[data-home-kpis]").getByRole("link")).toHaveCount(await tiles.count());
  for (const href of await tiles.evaluateAll((els) => els.map((el) => el.getAttribute("href")))) expect(href).toMatch(/^#/);
  const done = (await page.locator("[data-kpi='done'] b").textContent()).split("/");
  const total = page.locator("table.lt tfoot tr");
  await expect(total.locator("[data-col='done'] .lt-v")).toHaveText(`${done[0]} of ${done[1]}`);
  // Lane rows add up to the total, and numbers are right-aligned.
  const sum = await page.locator("table.lt tbody [data-col='done'] .lt-v").evaluateAll((els) => els.reduce((n, el) => n + (parseInt(el.textContent, 10) || 0), 0));
  expect(String(sum)).toBe(done[0]);
  expect(await total.locator("[data-col='done']").evaluate((el) => getComputedStyle(el).textAlign)).toBe("right");
});

test("an item waiting on the operator is listed once, in the decision queue", async ({ page }) => {
  await open(page);
  const queued = await page.locator("#h-needs").locator("..").locator(".qrow").evaluateAll((els) => els.map((el) => el.dataset.previewId));
  const doing = await page.locator("[data-home-section='doing'] .qrow").evaluateAll((els) => els.map((el) => el.dataset.previewId));
  for (const id of queued) expect(doing).not.toContain(id);
});

test("with nothing waiting, the decision card is one slim line across the grid", async ({ page }) => {
  await open(page, { mutate: (b) => b.items.forEach((it) => { if (it.kind === "decision" || it.kind === "confirm") it.status = "done"; if (it.owner === b.project.operator) it.status = "done"; }) });
  const hero = page.locator("#h-needs").locator("..");
  await expect(hero).toHaveClass(/slim/);
  const box = await hero.boundingBox();
  expect(box.height).toBeLessThan(80);
});

test("a long home panel starts clamped and opens with Show all", async ({ page }) => {
  await open(page, { mutate: (b) => { b.panels.push({ id: "long", title: "Long notes", kind: "list", placement: "home", items: Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`) }); } });
  const panel = page.locator("[data-home] [data-panel='long']");
  await expect(panel).toHaveClass(/clamp/);
  const btn = panel.getByRole("button", { name: "Show all" });
  await expect(btn).toHaveAttribute("aria-expanded", "false");
  await btn.click();
  await expect(panel).toHaveClass(/open/);
  await expect(panel.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  await expect(panel.locator("li").last()).toBeVisible();
});

test("a Spanish board reads in Spanish on the Overview", async ({ page }) => {
  await open(page, { mutate: (b) => { b.project.locale = "es"; } });
  await expect(page.locator("#h-prog")).toContainText("Avance del sprint");
  await expect(page.locator("#h-risk")).toContainText("Bloqueadas");
  await expect(page.locator("[data-kpi='done'] span")).toContainText("hechas");
  await expect(page.getByRole("link", { name: "Abrir bandeja" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Primeros pasos" })).toContainText("Abrir la bandeja");
  await expect(page.locator("[data-home]")).not.toContainText("Show more");
});

for (const scheme of ["light", "dark"]) {
  test(`at 400px in ${scheme} the content starts under the header and nothing scrolls sideways`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, { width: 400, height: 900 });
    for (const view of ["overview", "inbox", "roadmap", "analytics", "goals"]) {
      await page.goto(`/?data=data/layout.json#${view}`);
      await page.waitForSelector(".view");
      const gap = await page.evaluate(() => document.querySelector(".main").getBoundingClientRect().top - document.querySelector(".mbar").getBoundingClientRect().bottom);
      expect(gap, view).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), view).toBe(true);
    }
  });
}

test("a blocked, overdue operator task is in the risk card, and the card does not list agent-owned blocked items", async ({ page }) => {
  // H-1 is the operator's task, due Dec 10; the board's clock is Dec 9 10:20, so move the due date back.
  await open(page, { mutate: (b) => { const t = b.items.find((i) => i.id === "H-1"); t.status = "blocked"; t.due = "2026-12-05"; } });
  const risk = page.locator("[data-home-section='attention']");
  await expect(risk).not.toContainText("Nothing is blocked");
  await expect(risk.locator(".qrow[data-preview-id='H-1']")).toHaveCount(1);
  // The card lists the operator's blocked items; the tile counts every blocked item, agents' too.
  const tile = Number(await page.locator("[data-kpi='blocked'] b").textContent());
  const listed = Number(await risk.locator("[data-risk-count='blocked']").textContent());
  expect(listed).toBe(await risk.locator("[data-risk='blocked'] .qrow.rk").count());
  expect(tile).toBeGreaterThanOrEqual(listed);
  const late = await risk.locator("[data-risk='blocked'] .due.late").count();
  expect(late).toBeGreaterThan(0);
});

test("the home attention card lists only the operator's items and links the rest as waiting on others", async ({ page }) => {
  await open(page, { mutate: (b) => { b.items.find((i) => i.id === "H-1").status = "blocked"; b.items.find((i) => i.needs === "agent" && i.kind === "task").status = "blocked"; } });
  const risk = page.locator("[data-home-section='attention']");
  await expect(risk.locator(".qrow[data-preview-id='H-1']")).toHaveCount(1);
  await expect(risk.locator(".qrow.rk")).toHaveCount(1);
  await expect(risk.locator("[data-risk-count='blocked']")).toHaveText("1");
  await expect(risk.locator(".card-foot")).toContainText("waiting on something other than you");
  expect(Number(await page.locator("[data-kpi='blocked'] b").textContent())).toBeGreaterThan(1);
});

test("the Delivery headline counts the same dated merges as its bars", async ({ page }) => {
  // One merged PR link with no `updated` time: it counts in the state line, not in the per-day bars or the headline.
  await open(page, { mutate: (b) => { b.items[1].links = [{ type: "pr", number: 7, state: "merged", url: "https://example.org/pr/7" }]; } });
  const card = page.locator("[data-home-section='delivery']");
  const headline = Number(await card.locator(".big").textContent());
  const bars = await card.locator(".minibars span").evaluateAll((els) => els.reduce((n, el) => n + Number(el.dataset.n || 0), 0));
  expect(headline).toBe(bars);
});

test("Done vs scope draws the stored snapshots like Analytics; today is the live count", async ({ page }) => {
  await open(page, { mutate: (b) => { b.snapshots = [{ date: "2026-12-08", counts: { done: 0 }, total: 2 }, { date: "2026-12-09", counts: { done: 0 }, total: 2 }]; } });
  await expect(page.locator("[data-home-section='trend'] .trend-cap b")).toHaveText("1 of 5 done on Dec 9");
});

test("a sprint with only unassigned items still gets the progress table with its total", async ({ page }) => {
  await open(page, { mutate: (b) => { b.items.forEach((i) => { delete i.lane; }); } });
  await expect(page.locator("table.lt tfoot [data-col='done'] .lt-v")).toHaveText(/^1 of /);
});

test("at 400px each lane keeps its name, what is left and the bar", async ({ page }) => {
  await open(page, { width: 400, height: 900 });
  const row = page.locator("table.lt tbody .lt-row").first();
  for (const part of [".lt-name", ".lt-left", ".lt-bar"]) await expect(row.locator(part)).toBeVisible();
});

test("when every blocked item is the operator's, the blocked tile opens the operator's tab and says so", async ({ page }) => {
  await open(page, { mutate: (b) => { b.items.find((i) => i.id === "H-5").status = "todo"; b.items.find((i) => i.id === "H-1").status = "blocked"; } });
  const tile = page.locator("[data-kpi='blocked']");
  await expect(tile).toHaveText(/1/);
  expect(await tile.getAttribute("href")).not.toMatch(/tab=waiting/);
  await expect(tile.locator("[data-dest]")).toHaveText("→ Open");
  // With an agent-side blocker the tile opens Waiting, named in text too.
  await open(page);
  await expect(page.locator("[data-kpi='blocked']")).toHaveAttribute("href", /tab=waiting/);
  await expect(page.locator("[data-kpi='blocked'] [data-dest]")).toHaveText("→ Waiting");
});

test("Delivery dates a merge by mergedAt, like Analytics, for both the headline and the bars", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      // A merged link with only mergedAt, and an event whose mergedAt and at fall on different days.
      b.items[1].links = [{ type: "pr", number: 7, state: "merged", mergedAt: "2026-12-05T10:00:00Z" }];
      b.repoActivity = [{ type: "pr_merged", number: 8, title: "Late write", at: "2026-12-08T09:00:00Z", mergedAt: "2026-12-04T09:00:00Z" }];
    },
  });
  const card = page.locator("[data-home-section='delivery']");
  await expect(card.locator(".big")).toHaveText("2");
  await expect(card.locator(".minibars span[data-day='2026-12-05']")).toHaveAttribute("data-n", "1");
  await expect(card.locator(".minibars span[data-day='2026-12-04']")).toHaveAttribute("data-n", "1");
  await expect(card.locator(".minibars span[data-day='2026-12-08']")).toHaveAttribute("data-n", "0");
});

test("the home attention card does not say nothing is blocked while items wait on agents", async ({ page }) => {
  await open(page, { mutate: (b) => { b.items.forEach((i) => { if (i.id === "H-1") i.status = "done"; }); } });
  const risk = page.locator("[data-home-section='attention']");
  await expect(risk.locator(".qrow.rk")).toHaveCount(0);
  await expect(risk.locator(".card-foot")).toContainText("waiting on something other than you");
  await expect(risk).not.toContainText("Nothing is blocked");
});

test("Delivery shows a merge dated in the sprint by mergedAt even when its updated time is later", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      b.items.forEach((i) => { i.links = (i.links || []).filter((l) => l.type !== "pr"); });
      b.repoActivity = [];
      b.items[1].links = [{ type: "pr", number: 9, state: "merged", mergedAt: "2026-12-05T10:00:00Z", updated: "2027-01-20T10:00:00Z" }];
    },
  });
  const card = page.locator("[data-home-section='delivery']");
  await expect(card.locator(".big")).toHaveText("1");
  await expect(card.locator(".minibars span[data-day='2026-12-05']")).toHaveAttribute("data-n", "1");
});

test("the blocked tile opens Resolved, not Waiting, for an answered decision that is still blocked", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      b.items.forEach((i) => { if (i.status === "blocked") i.status = "todo"; });
      b.items.push({ id: "H-9", kind: "decision", title: "Answered but still blocked", status: "blocked", sprint: b.items[0].sprint, needs: "you", question: "q-h9" });
      b.questions = [{ id: "q-h9", item: "H-9", prompt: "Which?", options: [{ id: "A", label: "A" }, { id: "B", label: "B" }], answer: "A" }];
    },
  });
  await expect(page.locator("[data-kpi='blocked'] b")).toHaveText("1");
  await expect(page.locator("[data-kpi='blocked']")).toHaveAttribute("href", /tab=resolved/);
});

test("the Delivery headline counts only elapsed days", async ({ page }) => {
  // The board's clock is Dec 9; a merge dated Dec 12 is a future day and stays out of the headline and the peak.
  await open(page, {
    mutate: (b) => {
      b.items.forEach((i) => { i.links = (i.links || []).filter((l) => l.type !== "pr"); });
      b.repoActivity = [];
      b.items[1].links = [
        { type: "pr", number: 20, state: "merged", mergedAt: "2026-12-05T10:00:00Z", updated: "2026-12-05T10:00:00Z" },
        { type: "pr", number: 21, state: "merged", mergedAt: "2026-12-12T10:00:00Z", updated: "2026-12-12T10:00:00Z" },
      ];
    },
  });
  const card = page.locator("[data-home-section='delivery']");
  await expect(card.locator(".big")).toHaveText("1");
  await expect(card.locator(".minibars span[data-day='2026-12-12']")).toHaveAttribute("data-n", "0");
});

test("the Done-vs-scope heading has no live percentage and the Team closed label is translated", async ({ page }) => {
  await open(page, { mutate: (b) => { b.project.locale = "es"; } });
  await expect(page.locator("[data-home-section='trend'] h3")).not.toContainText("%");
  await page.goto("/?data=data/layout.json#team");
  await page.waitForSelector(".team");
  await expect(page.locator(".tk-done summary").first()).toContainText("cerradas");
});
