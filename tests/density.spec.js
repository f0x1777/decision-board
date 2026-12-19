import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const MODELS = JSON.parse(readFileSync(new URL("../data/models-demo.json", import.meta.url), "utf8"));
const DEMO = JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));

// The config opts every other spec into density=full; these tests choose their own.
async function open(page, { density = null, project = null, hash = "#overview", width = 1400, demo = DEMO } = {}) {
  const board = JSON.parse(JSON.stringify(demo));
  if (project) Object.assign(board.project, project);
  await page.addInitScript((value) => {
    if (value) localStorage.setItem("decision-board:density", value);
    else localStorage.removeItem("decision-board:density");
  }, density);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("compact is the default: decisions, blockers and per-lane progress, the rest behind Show more", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-home]")).toHaveAttribute("data-density", "compact");
  await expect(page.locator("#h-needs")).toBeVisible();
  await expect(page.locator("#h-prog")).toBeVisible();
  // Only done and blocked stay as KPIs; the progress table drops review, in progress and to do.
  await expect(page.locator("[data-home-kpis] [data-kpi]")).toHaveCount(2);
  await expect(page.locator("table.prog th[data-col='in_progress']")).toHaveCount(0);
  await expect(page.locator("table.prog th[data-col='blocked']")).toHaveCount(1);
  // The secondary cards exist but stay closed.
  const more = page.locator("details.ov-more");
  await expect(more).not.toHaveAttribute("open", "");
  await expect(page.locator("#h-doing")).toBeHidden();
  await more.locator("summary").click();
  await expect(page.locator("#h-doing")).toBeVisible();
});

test("density=full on the project restores the whole Overview", async ({ page }) => {
  await open(page, { project: { density: "full" } });
  await expect(page.locator("[data-home]")).toHaveAttribute("data-density", "full");
  await expect(page.locator("[data-home-kpis] [data-kpi]")).toHaveCount(5);
  await expect(page.locator("details.ov-more")).toHaveCount(0);
  await expect(page.locator("#h-doing")).toBeVisible();
  await expect(page.locator("table.prog th[data-col='in_progress']")).toHaveCount(1);
});

test("the viewer's own choice beats the project and can be switched back", async ({ page }) => {
  await open(page, { project: { density: "full" }, density: "compact" });
  await expect(page.locator("[data-home]")).toHaveAttribute("data-density", "compact");
  await page.locator("details.ov-more summary").click();
  await page.locator("button[data-density='full']").click();
  await expect(page.locator("[data-home]")).toHaveAttribute("data-density", "full");
  await expect(page.locator("#h-doing")).toBeVisible();
  await page.locator("button[data-density='compact']").click();
  await expect(page.locator("[data-home]")).toHaveAttribute("data-density", "compact");
});

test("compact inbox: no properties column, one age per row, Details opens the properties", async ({ page }) => {
  await open(page, { hash: "#inbox" });
  await expect(page.locator(".inbox")).toHaveClass(/compact/);
  await expect(page.locator("aside.props")).toHaveCount(0);
  await expect(page.locator(".list .item .lc .mdl")).toHaveCount(0);
  const fold = page.locator("details[data-props-fold]");
  await expect(fold).toHaveCount(1);
  await expect(fold).not.toHaveAttribute("open", "");
  await fold.locator("summary").click();
  await expect(fold.getByText("Status", { exact: true })).toBeVisible();
});

test("density=full keeps the properties column and the model chips in the inbox", async ({ page }) => {
  await open(page, { project: { density: "full" }, hash: "#inbox" });
  await expect(page.locator(".inbox")).not.toHaveClass(/compact/);
  await expect(page.locator("aside.props")).toBeVisible();
  await expect(page.locator("details[data-props-fold]")).toHaveCount(0);
});

test("compact Models: the tier guard and the extra guidance fold; full prints them", async ({ page }) => {
  await open(page, { demo: MODELS, hash: "#models", project: { locale: "en" } });
  const folds = page.locator("details.mg-more");
  expect(await folds.count()).toBeGreaterThan(0);
  await expect(folds.first()).not.toHaveAttribute("open", "");
  await open(page, { demo: MODELS, hash: "#models", project: { locale: "en", density: "full" } });
  await expect(page.locator("details.mg-more")).toHaveCount(0);
  await expect(page.locator(".mg-facts").first()).toBeVisible();
});

test("compact Roadmap leaves out the issues bar; full keeps it", async ({ page }) => {
  // The quarry board links issues to PRs, so the overall issues bar exists.
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("decision-board:density", "compact"));
  await page.goto("/#/p/quarry/roadmap");
  await page.reload();
  await page.waitForSelector(".rm-grid");
  await expect(page.locator(".rm-iss")).toHaveCount(0);
  await page.evaluate(() => localStorage.setItem("decision-board:density", "full"));
  await page.reload();
  await page.waitForSelector(".rm-grid");
  await expect(page.locator(".rm-iss .iss-prog")).toBeVisible();
});

test("on a phone the compact views do not scroll sideways", async ({ page }) => {
  for (const hash of ["#overview", "#inbox", "#roadmap", "#models"]) {
    await open(page, { hash, width: 390 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), hash).toBe(true);
  }
  await open(page, { hash: "#inbox", width: 390 });
  await expect(page.locator(".top [data-focus-open='header']")).toBeHidden();
});
