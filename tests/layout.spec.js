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
  for (const href of await tiles.evaluateAll((els) => els.map((el) => el.getAttribute("href")))) expect(href).toMatch(/^#/);
  const done = (await page.locator("[data-kpi='done'] b").textContent()).split("/");
  const total = page.locator("table.prog tfoot tr");
  await expect(total.locator("[data-col='done']")).toHaveText(done[0]);
  // Lane rows add up to the total, and numbers are right-aligned.
  const sum = await page.locator("table.prog tbody [data-col='done']").evaluateAll((els) => els.reduce((n, el) => n + Number(el.textContent), 0));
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
