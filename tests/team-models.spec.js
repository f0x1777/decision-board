import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const DEMO = JSON.parse(readFileSync(new URL("../data/models-demo.json", import.meta.url), "utf8"));

async function open(page, { mutate = null, width = 1400, dark = false } = {}) {
  const board = JSON.parse(JSON.stringify(DEMO));
  board.project.locale = "en";
  if (mutate) mutate(board);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("about:blank");
  await page.goto("/?data=data/variant.json#team");
  await page.waitForSelector(".team");
}

test("Who's doing what lists each coordinator with its model", async ({ page }) => {
  await open(page);
  const card = page.locator(".tm-coord");
  await expect(card.getByRole("heading", { name: "Coordinators and their models" })).toBeVisible();
  const build = card.locator("[data-person='build-agent']");
  await expect(build).toContainText("Sonnet");
  await expect(build).toContainText("Anthropic · Tier B");
  await expect(build.locator("[data-status]")).toHaveText("Available");
  await expect(card.locator("[data-person='data-agent'] [data-status]")).toHaveText("Limited until Dec 12");
  // The column header names the model by its roster name, not its id.
  await expect(page.locator("section.col[aria-label='build-agent'] .who span")).toHaveText("Core · Sonnet");
  // The columns themselves are unchanged.
  await expect(page.locator("section.col")).toHaveCount(3);
});

test("an agent without a model says so; free text is shown as written", async ({ page }) => {
  await open(page, { mutate: (b) => { delete b.people[1].model; b.people[2].model = "<b>Local llama</b>"; } });
  await expect(page.locator("[data-person='build-agent']")).toContainText("Model not published");
  await expect(page.locator("[data-person='data-agent'] .tm-model")).toContainText("<b>Local llama</b>");
  await expect(page.locator(".tm-coord b", { hasText: "Local llama" })).toHaveCount(0);
});

test("the donut shows tokens by model with counts and shares, and names models without tokens", async ({ page }) => {
  await open(page);
  const card = page.locator(".tm-tokens");
  await expect(card.getByRole("heading", { name: "Reported tokens by model · sprint" })).toBeVisible();
  await expect(card.locator(".tm-legend li .tm-ln")).toHaveText(["Opus", "Sonnet", "GPTpartial"]);
  await expect(card.locator(".tm-legend li[data-slice='opus'] .tm-lv")).toHaveText("3.7M");
  await expect(card.locator(".tm-legend li[data-slice='opus'] .tm-lp")).toHaveText("59%");
  await expect(card.locator(".tm-total")).toHaveText("6.3M");
  await expect(card.locator("circle.tm-arc")).toHaveCount(3);
  await expect(card.getByRole("img")).toHaveAttribute("aria-label", /Opus 3\.7M \(59%\)/);
  await expect(card.locator(".tm-unknown")).toContainText("Grok (none)");
  // Hover a legend row: its arc stays lit and the others dim; the arc's own hover does the same.
  await card.locator(".tm-legend li[data-slice='sonnet']").hover();
  await expect(card.locator("circle.tm-arc[data-slice='sonnet']")).toHaveClass(/on/);
  await expect(card).toHaveClass(/hovering/);
  await card.locator("circle.tm-arc[data-slice='opus']").dispatchEvent("mouseover");
  await expect(card.locator(".tm-legend li[data-slice='opus']")).toHaveClass(/on/);
});

test("more than six models fold into Other", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      for (let i = 1; i <= 5; i += 1) {
        b.roster.push({ id: `m${i}`, name: `Model ${i}`, kind: "model" });
        b.usage.push({ date: "2026-12-08", member: `m${i}`, runs: 1, tokens: 1000 * i });
      }
    },
  });
  const legend = page.locator(".tm-legend li");
  await expect(legend).toHaveCount(6);
  await expect(legend.last().locator(".tm-ln")).toContainText("Other (3)");
  await expect(page.locator("circle.tm-arc")).toHaveCount(6);
});

for (const dark of [false, true]) {
  test(`team band fits 400px in ${dark ? "dark" : "light"}`, async ({ page }) => {
    await open(page, { width: 400, dark });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await expect(page.locator(".tm-donut svg")).toBeVisible();
  });
}

test("Team labels reported tokens and marks partial and missing counts", async ({ page }) => {
  await open(page);
  const card = page.locator(".tm-tokens");
  await expect(card.getByRole("heading", { name: "Reported tokens by model · sprint" })).toBeVisible();
  await expect(card.locator(".tm-total-l")).toHaveText("reported");
  await expect(card.locator(".tm-legend li[data-slice='gpt']")).toContainText("partial");
  await expect(card.locator(".tm-unknown")).toHaveText("Not every run has a token count: GPT (some days), Grok (none). Shares cover reported tokens only.");
});

test("explicit zero counts and missing counts read differently", async ({ page }) => {
  await open(page, { mutate: (b) => { b.usage = [{ date: "2026-12-08", member: "opus", runs: 2, tokens: 0 }]; } });
  await expect(page.locator(".tm-tokens .none")).toHaveText("Zero tokens reported this sprint.");
  await open(page, { mutate: (b) => { b.usage = [{ date: "2026-12-08", member: "opus", runs: 2 }]; } });
  await expect(page.locator(".tm-tokens .none")).toHaveText("No token counts reported this sprint.");
});

test("a zero reported total still warns about members with no token count", async ({ page }) => {
  await open(page, { mutate: (b) => { b.usage = [{ date: "2026-12-08", member: "opus", runs: 2, tokens: 0 }, { date: "2026-12-08", member: "grok", runs: 1 }]; } });
  await expect(page.locator(".tm-tokens .none")).toHaveText("Zero tokens reported this sprint.");
  await expect(page.locator(".tm-tokens .tm-unknown")).toContainText("Grok (none)");
});

test("each count on a column shows exactly that list, and the done counts add up to the total", async ({ page }) => {
  await open(page);
  const col = page.locator("section.col[aria-label='build-agent']");
  const done = col.locator(".col-s button[data-set='done']");
  await expect(done.locator("b")).toHaveText("1");
  await done.click();
  await expect(done).toHaveAttribute("aria-pressed", "true");
  await expect(col.locator(".tk p")).toHaveText(["Write the migration plan"]);
  const sum = await page.locator(".col-s button[data-set='done'] b").evaluateAll((els) => els.reduce((n, el) => n + Number(el.textContent), 0));
  await expect(page.locator(".tm-totals [data-total='done']")).toContainText(`${sum} `);
  await page.locator(".tm-totals [data-total='done']").click();
  await expect(page).toHaveURL(/tab=done/);
});

test("a pull request link without a number is named by its label", async ({ page }) => {
  await open(page, { mutate: (b) => { b.items.find((i) => i.id === "H-2").links = [{ type: "pr", label: "draft branch", url: "https://example.com/x" }]; } });
  await expect(page.locator("section.col[aria-label='data-agent'] .tk")).toContainText(["draft branch"]);
  await expect(page.locator(".team")).not.toContainText("undefined");
});
