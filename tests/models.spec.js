import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const DEMO = JSON.parse(readFileSync(new URL("../data/models-demo.json", import.meta.url), "utf8"));

// Serve the demo board at data/variant.json so a test can change its locale or usage.
async function open(page, { hash = "", mutate = null, width = 1400, height = 900, dark = false } = {}) {
  const board = JSON.parse(JSON.stringify(DEMO));
  if (mutate) mutate(board);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height });
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

const english = (b) => {
  b.project.locale = "en";
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("models view groups members by provider with status, note and usage", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Models", exact: true })).toBeVisible();

  const anthropic = page.locator("[data-provider='anthropic']");
  await expect(anthropic.locator(".prov-head .pill")).toHaveText("Connected");
  await expect(anthropic.locator("[data-usage='provider']")).toContainText("23 runs in 7 days");
  // "Anthropic" (a name) and "anthropic" (an id) both land in this group.
  await expect(anthropic.getByRole("heading", { name: "Opus" })).toBeVisible();
  await expect(anthropic.getByRole("heading", { name: "Sonnet" })).toBeVisible();
  await expect(anthropic.getByRole("link", { name: "Docs" })).toHaveAttribute("href", /^https:\/\//);

  const openai = page.locator("[data-provider='openai']");
  await expect(openai.locator(".prov-head .pill")).toHaveText("Limited");
  await expect(openai).toContainText("quota exhausted until Dec 12");
  await expect(openai).toContainText("until Dec 12");

  const xai = page.locator("[data-provider='xai']");
  await expect(xai.locator(".prov-head .pill")).toHaveText("Disabled");
  await expect(xai).toContainText("account suspended — appeal pending");
  // A disabled provider is not "idle": it cannot run.
  await expect(xai.locator("[data-idle='true']")).toHaveCount(0);

  // The provider summary has the aggregate series and last use too.
  const total = anthropic.locator("[data-usage='provider']");
  await expect(total.locator(".usage-bars .usage-bar")).toHaveCount(7);
  await expect(total).toContainText("Last used Dec 9");
  // Per member: 7-day runs, sprint runs, share, per-day bars, last used.
  const sonnet = page.locator("article[data-agent='sonnet']");
  await expect(sonnet).toContainText("20 runs in 7 days");
  await expect(sonnet).toContainText("20 in the sprint");
  await expect(sonnet).toContainText("63% of sprint runs");
  await expect(sonnet).toContainText("Last used Dec 9");
  await expect(sonnet.locator(".usage-bars .usage-bar")).toHaveCount(7);
  await expect(sonnet.getByRole("img", { name: /Runs per day, last 7 days: 4, 6, 3, 0, 0, 5, 2/ })).toBeVisible();
  await expect(page.locator("article[data-agent='grok']")).toContainText("0 runs in 7 days");

  // A member with no provider and no runs is flagged idle.
  const group = page.locator("[data-provider='none']");
  await expect(group.getByRole("heading", { name: "No provider named" })).toBeVisible();
  await expect(group.locator("[data-idle='true']")).toHaveText("Idle");
  await expect(group.locator("article[data-agent='scribe']")).toContainText("Never used");
});

test("a provider that never ran still shows its series and Never used", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); b.usage = b.usage.filter((r) => r.member !== "grok"); } });
  const xai = page.locator("[data-provider='xai'] [data-usage='provider']");
  await expect(xai.locator(".usage-bars .usage-bar")).toHaveCount(7);
  await expect(xai).toContainText("0 runs in 7 days");
  await expect(xai).toContainText("Never used");
});

test("when each model is used reads as a table", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  const table = page.locator("table.when");
  await expect(page.getByRole("heading", { name: "When each model is used" })).toBeVisible();
  await expect(table.getByRole("columnheader")).toHaveText(["Task", "Primary", "Fallback", "Reviewer", "Model and effort", "Rigor"]);
  const code = table.locator("tr[data-task='code']");
  await expect(code.getByRole("rowheader")).toHaveText("Code");
  await expect(code.getByRole("cell").nth(0)).toHaveText("Sonnet");
  await expect(code.getByRole("cell").nth(1)).toHaveText("Opus");
  await expect(code.getByRole("cell").nth(2)).toHaveText("GPT");
  await expect(code.getByRole("cell").nth(3)).toHaveText("Sonnet · Medium");
  await expect(code.getByRole("cell").nth(4)).toContainText("standard · second model · tests");
  // An auto choice shows what the coordinator resolved it to.
  await expect(table.locator("tr[data-task='research'] td").nth(3)).toHaveText("Auto · Auto (using Grok, low effort)");
  await expect(table.locator("tr[data-task='audit']")).toContainText("Secrets and money get a human");
});

test("items show their model, reviewer and why", async ({ page }) => {
  await open(page, { hash: "#inbox", mutate: english });
  const row = page.locator("a.item[data-id='H-1']");
  await expect(row.locator(".chip.mdl")).toHaveText("Opus");
  await page.goto("/?data=data/variant.json#inbox/H-1");
  const model = page.locator("aside.props [data-prop='model']");
  await expect(model).toContainText("Opus");
  await expect(model).toContainText("Reviewer · GPT");
  await expect(page.locator("aside.props [data-prop='model-why']")).toContainText("Touches secrets");
});

test("the overview has a Models card with provider status and usage", async ({ page }) => {
  await open(page, { hash: "#overview", mutate: english });
  const card = page.locator("[data-home-section='models']");
  await expect(card).toContainText("1 of 3 providers connected");
  await expect(card).toContainText("1 limited");
  await expect(card).toContainText("1 disabled");
  await expect(card).toContainText("28 runs in 7 days");
  await expect(card).toContainText("1 idle");
  await card.getByRole("link", { name: "Open Models" }).click();
  await expect(page).toHaveURL(/#models$/);
});

test("project.locale es translates navigation, titles and the models view", async ({ page }) => {
  await open(page, { hash: "#models" });
  await expect(page.getByRole("link", { name: "Modelos", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bandeja" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Modelos" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cuándo se usa cada modelo" })).toBeVisible();
  await expect(page.locator("table.when").getByRole("columnheader")).toHaveText(["Tarea", "Principal", "Alternativo", "Revisor", "Modelo y esfuerzo", "Rigor"]);
  await expect(page.locator("[data-provider='openai'] .prov-head .pill")).toHaveText("Limitado");
  await expect(page.locator("[data-provider='anthropic'] [data-usage='provider']")).toContainText("23 ejecuciones en 7 días");
  await expect(page.locator("[data-idle='true']")).toHaveText("Sin uso");
  await expect(page.locator("table.when tr[data-task='research'] td").nth(3)).toHaveText("Auto · Auto (usando Grok, esfuerzo bajo)");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.getByRole("navigation", { name: "Vistas" })).toBeVisible();
  await page.getByRole("link", { name: "Resumen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Resumen" })).toBeVisible();
  await expect(page.locator("[data-home-section='models']")).toContainText("1 de 3 proveedores conectados");
  await page.goto("/?data=data/variant.json#inbox/H-1");
  await expect(page.locator("aside.props [data-prop='model']")).toContainText("Revisor · GPT");
  for (const [view, title] of [["analytics", "Analítica"], ["roadmap", "Hoja de ruta"], ["log", "Registro"], ["inbox", "Bandeja"]]) {
    await page.goto(`/?data=data/variant.json#${view}`);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }
});

test("a provider date written as a timestamp does not break the view", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); b.providers[1].since = "2026-12-07T00:00:00Z"; } });
  await expect(page.locator("[data-provider='openai']")).toBeVisible();
  await expect(page.locator("[data-provider='openai']")).not.toContainText("since");
});

test("#stack still works and lands on #models", async ({ page }) => {
  await open(page, { hash: "#stack", mutate: english });
  await expect(page).toHaveURL(/#(?:\/p\/[^/?#]+\/)?models$/);
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
  await page.goto("about:blank");
  await page.goto("/#stack");
  await page.waitForSelector(".app");
  await expect(page).toHaveURL(/#(?:\/p\/[^/?#]+\/)?models$/);
});

test("a board with only providers still has a Models view; no usage means nothing is idle", async ({ page }) => {
  await open(page, {
    hash: "#models",
    mutate: (b) => {
      english(b);
      delete b.usage;
      delete b.routing;
    },
  });
  await expect(page.locator("[data-provider='openai']")).toBeVisible();
  await expect(page.locator("[data-idle]")).toHaveCount(0);
  await expect(page.locator(".usage-bars")).toHaveCount(0);
  await expect(page.locator("table.when")).toHaveCount(0);
});

for (const dark of [false, true]) {
  test(`models fits 400px wide in ${dark ? "dark" : "light"} and keeps the table readable`, async ({ page }) => {
    await open(page, { hash: "#models", width: 400, height: 900, dark, mutate: english });
    expect(await noSideScroll(page)).toBe(true);
    const table = page.locator("table.when");
    await expect(table.locator("tr[data-task='code'] td").first()).toBeVisible();
    // The stacked layout labels each cell.
    const label = await table.locator("tr[data-task='code'] td").first().evaluate((el) => getComputedStyle(el, "::before").content);
    expect(label).toContain("Primary");
    const pill = page.locator("[data-provider='openai'] .prov-head .pill");
    const color = await pill.evaluate((el) => getComputedStyle(el).color);
    const bg = await pill.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(color).not.toBe(bg);
    await page.goto("/?data=data/variant.json#overview");
    await page.waitForSelector("[data-home-section='models']");
    expect(await noSideScroll(page)).toBe(true);
  });
}
