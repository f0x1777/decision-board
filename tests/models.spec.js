import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const DEMO = JSON.parse(readFileSync(new URL("../data/models-demo.json", import.meta.url), "utf8"));

// Serve the demo board at data/variant.json so a test can change its locale or usage.
async function open(page, { hash = "", mutate = null, width = 1400, height = 900, dark = false, folded = false } = {}) {
  const board = JSON.parse(JSON.stringify(DEMO));
  if (mutate) mutate(board);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height });
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
  if (!folded) await unfold(page);
}

// The model guide, the change panel and each "Ask for a change" start closed.
const unfold = (page) => page.evaluate(() => document.querySelectorAll("details.md-guide, details.mg-adjust, details.hm-ask").forEach((d) => (d.open = true)));

const english = (b) => {
  b.project.locale = "en";
};
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("models are grouped by tier with provider, version, status, cost and guidance", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
  await expect(page.locator(".top .crumb")).toHaveText("What runs, on which provider, and how much each model was used.");
  await expect(page.locator(".mg-lead-text")).toContainText("Write with one family");
  await expect(page.locator("[data-guide='note']")).toContainText("reviews run on GPT");

  const tiers = page.locator(".mg-tier");
  await expect(tiers).toHaveCount(3);
  await expect(tiers.locator(".mg-tier-key")).toHaveText(["Tier A", "Tier B", "Tier C"]);
  const a = page.locator("[data-tier='A']");
  await expect(a).toContainText("Audit and arbitration");
  await expect(a).toContainText("Guard · One verdict per question");
  await a.getByText("Typical uses (2)").click();
  await expect(a.locator(".mg-uses li")).toHaveText(["Audit the release package", "Arbitrate two readings with a material effect"]);

  const opus = a.locator("[data-agent='opus']");
  await expect(opus.locator("h3")).toHaveText("Opus");
  await expect(opus).toContainText("Anthropic · version 4.1");
  await expect(opus.locator("[data-status]")).toHaveText("Available");
  await expect(opus.locator(".chip").first()).toHaveText("High cost");
  await expect(opus.locator("[data-policy='latest']")).toHaveText("Latest");
  await expect(opus.locator("dt")).toHaveText(["Best for", "When to use", "Prefer over others"]);
  await expect(opus.locator("dd").nth(2)).toHaveText("Over Sonnet when the change is risky; never for inventories");

  const b = page.locator("[data-tier='B']");
  await expect(b.locator("[data-agent='sonnet'] [data-policy='pinned']")).toHaveText("Pinned 4.6");
  // A limited provider shows when the limit ends; a disabled one says so.
  await expect(b.locator("[data-agent='gpt'] [data-status]")).toHaveText("Limited until Dec 12");
  await expect(page.locator("[data-agent='grok'] [data-status]")).toHaveText("Disabled");
  // Agents and tools are not models: they get their own short list.
  await expect(page.locator(".mg-others [data-agent='scribe']")).toContainText("Docs and changelog");
});

test("a model without a guide falls back to role, used-for and fallback", async ({ page }) => {
  await open(page, {
    hash: "#models",
    mutate: (b) => {
      english(b);
      delete b.modelGuide;
      for (const m of b.roster) for (const k of ["tier", "bestFor", "whenToUse", "preferOver"]) delete m[k];
      b.roster[1].fallback = "opus";
    },
  });
  // No tiers anywhere: one "No tier" column.
  await expect(page.locator(".mg-tier")).toHaveCount(1);
  await expect(page.locator("[data-tier='none'] .mg-tier-key")).toHaveText("No tier");
  const sonnet = page.locator(".mg-tier [data-agent='sonnet']");
  await expect(sonnet.locator("dd")).toHaveText(["Everyday code", "Code tasks", "Falls back to Opus when it cannot run"]);
  await expect(page.locator("[data-rules]")).toHaveCount(0);
});

test("one row per task: what it is for, default and backup, and what really ran", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  const code = page.locator("article[data-task='code']");
  await expect(code.getByRole("heading")).toHaveText("Code");
  await expect(code.locator(".hm-use")).toHaveText("Write the code and tests for one task.");
  await expect(code.locator("[data-pick='primary']")).toContainText("Sonnet");
  await expect(code.locator("[data-pick='fallback']")).toContainText("Opus");
  await expect(code).toContainText("Reviewer: GPT");
  await expect(code.locator(".mg-rigor")).toContainText("standard · second model · tests");
  await expect(code.locator(".hm-rate")).toHaveText("72% match: 65 of 90 runs on Sonnet");
  await expect(code.locator("[data-ran]")).toContainText("Dec 2 to Dec 9 · source: run records · 4 runs with no model recorded");
  const audit = page.locator("article[data-task='audit']");
  await expect(audit.locator("[data-ran='none']")).toContainText("Not measured");
  await expect(audit).toContainText("Audit sessions are not labelled yet.");
  await expect(audit.locator("[data-ran]")).not.toContainText("%");
  await expect(audit).toContainText("Secrets and money get a human");
  await expect(page.locator("article[data-task='research']")).toContainText("using Grok, low effort");
  await expect(page.locator("[data-rules='escalation'] li")).toHaveCount(3);
  await expect(page.locator("[data-rules='anti'] li").first()).toHaveText("Two tier A models on the same question.");
});

test("usage shows tokens and runs per model, the feed's freshness, and unknown tokens as unknown", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  const usage = page.locator(".mg-usage");
  await expect(usage.locator(".mg-fresh")).toContainText("Usage feed generated");
  await expect(usage.locator(".mg-fresh time")).toHaveAttribute("datetime", "2026-12-09T08:00:00Z");
  await expect(usage.locator(".mg-fresh")).toContainText("tokens = input + output");
  // Bars: largest first; a model with runs and no token count says so.
  await expect(usage.locator(".mg-bar .mg-bar-n")).toHaveText(["Opus", "Sonnet", "GPT", "Grok"]);
  await expect(usage.locator(".mg-bar[data-member='grok'] .mg-bar-v")).toHaveText("not reported");
  const rows = usage.locator("[data-table='usage'] tbody tr");
  const row = (id) => usage.locator(`[data-table='usage'] tbody tr:has([data-member='${id}'])`);
  const cell = (id, label) => row(id).locator(`td[data-label='${label}']`);
  await expect(rows).toHaveCount(4);
  await expect(cell("sonnet", "Runs · 7 days")).toHaveText("20");
  await expect(cell("sonnet", "Tokens · 7 days")).toHaveText("2M");
  await expect(cell("sonnet", "Share of runs")).toHaveText("63%");
  await expect(cell("sonnet", "Last used")).toHaveText("Dec 9");
  await expect(cell("sonnet", "Used for")).toContainText("Default for Code");
  // GPT has a day without a token count: the figure is a lower bound.
  await expect(cell("gpt", "Tokens · 7 days")).toHaveText("≥ 520,000");
  await expect(cell("grok", "Tokens · 7 days")).toHaveText("not reported");
  await expect(cell("grok", "Last used")).toHaveText("Dec 2");
  // Sorting by a column reorders the rows.
  await usage.getByRole("button", { name: "Model", exact: true }).click();
  await expect(rows.first()).toContainText("GPT");
});

test("a feed without a timestamp says its freshness is unknown; no usage says so", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); delete b.usageMeta; } });
  await expect(page.locator(".mg-fresh")).toHaveAttribute("data-fresh", "unknown");
  await open(page, { hash: "#models", mutate: (b) => { english(b); delete b.usage; } });
  await expect(page.locator(".mg-usage")).toHaveCount(0);
  await expect(page.getByText("No usage published")).toBeVisible();
  await expect(page.locator("[data-idle]")).toHaveCount(0);
});

test("version policy is read-only unless routing is editable, then writes an override into the answers", async ({ page, context }) => {
  await open(page, { hash: "#models", mutate: english });
  const sonnet = page.locator(".mg-vrow[data-agent='sonnet']");
  await expect(sonnet).toContainText("On the board · Pinned 4.6");
  await expect(sonnet.getByRole("button")).toHaveCount(0);
  await expect(page.locator(".mg-vrow[data-agent='grok']")).toContainText("not set");

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, { hash: "#models", mutate: (b) => { english(b); b.project.routingEditable = true; } });
  const row = page.locator(".mg-vrow[data-agent='sonnet']");
  await row.getByRole("button", { name: "Latest" }).click();
  await expect(row.locator("[data-state='pending']")).toHaveText("Requested · pending coordinator");
  await expect(row.getByRole("button", { name: "Latest" })).toHaveAttribute("aria-pressed", "true");
  // The tier card keeps the published policy and marks the request.
  await expect(page.locator(".mg-tier [data-agent='sonnet'] [data-policy]")).toHaveText("Pinned 4.6");
  await expect(page.locator(".mg-tier [data-agent='sonnet'] [data-requested]")).toHaveText("Requested: Latest");
  const opus = page.locator(".mg-vrow[data-agent='opus']");
  await opus.getByRole("button", { name: "Pinned" }).click();
  await expect(opus.getByRole("textbox")).toHaveValue("4.1");
  await opus.getByRole("textbox").fill("4.0");
  await opus.getByRole("textbox").press("Enter");
  await expect(opus.locator("[data-state='pending']")).toBeVisible();

  await page.getByRole("button", { name: "Send answers to agent" }).first().click();
  const copied = page.getByText("Answers copied").first();
  const dialog = page.getByRole("dialog", { name: "Send answers to agent" });
  await expect(copied.or(dialog)).toBeVisible();
  const text = (await copied.isVisible()) ? await page.evaluate(() => navigator.clipboard.readText()) : await page.getByRole("textbox", { name: "Answers for the agent" }).inputValue();
  const exp = JSON.parse(text);
  const v = exp.routingOverrides.map(({ agentId, versionPolicy, version }) => ({ agentId, versionPolicy, version }));
  expect(v).toEqual([
    { agentId: "sonnet", versionPolicy: "latest", version: undefined },
    { agentId: "opus", versionPolicy: "pinned", version: "4.1" },
    { agentId: "opus", versionPolicy: "pinned", version: "4.0" },
  ]);
});

test("reference notes fold into Models: one nav entry and #reference lands on #models", async ({ page }) => {
  await open(page, { hash: "#reference", mutate: english });
  await expect(page).toHaveURL(/#(?:\/p\/[^/?#]+\/)?models$/);
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
  await expect(page.locator("nav[aria-label='Views'] a", { hasText: "Reference" })).toHaveCount(0);
  const notes = page.locator("[data-reference]");
  await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
  // Only the reference panels: the home ones stay on the Overview.
  await expect(notes.locator("[data-panel]")).toHaveCount(2);
  await expect(notes.locator("[data-panel='glossary'] b")).toHaveCount(0);
  await expect(notes.locator("[data-panel='glossary'] tbody th").nth(1)).toHaveText("<b>Tier</b>");
});

test("board text stays text on the Models screen", async ({ page }) => {
  await open(page, {
    hash: "#models",
    mutate: (b) => {
      english(b);
      b.roster[0].bestFor = "<img src=x onerror=window.__pwned=1>";
      b.modelGuide.tiers[0].label = "<script>window.__pwned=2</script>";
      b.usageMeta.note = "<b>bold</b>";
    },
  });
  await expect(page.locator("[data-tier='A']")).toContainText("<script>window.__pwned=2</script>");
  await expect(page.locator("[data-agent='opus'] dd").first()).toHaveText("<img src=x onerror=window.__pwned=1>");
  await expect(page.locator(".models-view img, .models-view script, .mg-fresh b")).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
});

test("items show their model, reviewer and why", async ({ page }) => {
  await open(page, { hash: "#inbox", mutate: english });
  const row = page.locator("a.item[data-id='H-1']");
  await expect(row.locator(".chip.mdl")).toHaveText("Opus");
  await page.goto("/?data=data/variant.json#inbox/H-1");
  const model = page.locator("aside.props [data-prop='model']");
  await expect(model).toContainText("Opus");
  await expect(model).toContainText("Reviewer · GPT");
  await expect(page.locator("aside.props [data-prop='model-why']")).toContainText("Toca secretos");
});

test("project.locale es translates the models screen", async ({ page }) => {
  await open(page, { hash: "#models" });
  await expect(page.getByRole("link", { name: "Modelos", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Modelos" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Modelos por tier" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tareas", exact: true })).toBeVisible();
  await expect(page.locator("article[data-task='audit'] [data-ran]")).toContainText("Sin medir");
  await expect(page.locator("[data-agent='gpt'] [data-status]").first()).toHaveText("Limitado hasta 12 dic");
  await expect(page.locator("[data-table='usage'] tr:has([data-member='grok']) td[data-label^='Tokens']").first()).toHaveText("sin datos");
  await expect(page.getByRole("heading", { name: "Política de versión" })).toBeVisible();
  await expect(page.locator("[data-provider='openai'] .pill")).toHaveText("Limitado hasta 12 dic");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});

test("#stack still works and lands on #models", async ({ page }) => {
  await open(page, { hash: "#stack", mutate: english });
  await expect(page).toHaveURL(/#(?:\/p\/[^/?#]+\/)?models$/);
  await expect(page.getByRole("heading", { level: 1, name: "Models" })).toBeVisible();
});

test("a board with only providers still has a Models view", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); delete b.usage; delete b.routing; } });
  await expect(page.locator("[data-provider='openai']")).toBeVisible();
  await expect(page.locator(".hm-task")).toHaveCount(0);
});

test("the overview has a Models card with provider status and usage", async ({ page }) => {
  await open(page, { hash: "#overview", mutate: english });
  const card = page.locator("[data-home-section='models']");
  await expect(card).toContainText("1 of 3 providers connected");
  await card.getByRole("link", { name: "Open Models" }).click();
  await expect(page).toHaveURL(/#models$/);
});

for (const dark of [false, true]) {
  test(`models fits 400px wide in ${dark ? "dark" : "light"} and keeps tables readable`, async ({ page }) => {
    await open(page, { hash: "#models", width: 400, height: 900, dark, mutate: english });
    expect(await noSideScroll(page)).toBe(true);
    const usageLabel = await page.locator("[data-table='usage'] tr:has([data-member='opus']) td").nth(2).evaluate((el) => getComputedStyle(el, "::before").content);
    expect(usageLabel).toContain("Runs · 7 days");
    const pill = page.locator("[data-agent='gpt'] [data-status]").first();
    expect(await pill.evaluate((el) => getComputedStyle(el).color)).not.toBe(await pill.evaluate((el) => getComputedStyle(el).backgroundColor));
  });
}

// ---------- review fixes (#53, Codex round 1) ----------

async function exported(page) {
  await page.getByRole("button", { name: "Send answers to agent" }).first().click();
  const copied = page.getByText("Answers copied").first();
  const dialog = page.getByRole("dialog", { name: "Send answers to agent" });
  await expect(copied.or(dialog)).toBeVisible();
  const text = (await copied.isVisible()) ? await page.evaluate(() => navigator.clipboard.readText()) : await page.getByRole("textbox", { name: "Answers for the agent" }).inputValue();
  return JSON.parse(text);
}
const editable = (b) => { english(b); b.project.routingEditable = true; };

test("roster members keep their own model and effort controls", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, { hash: "#models", mutate: editable });
  const member = page.locator(".mg-adjust article[data-agent='sonnet']");
  await member.locator("select").selectOption("opus");
  await expect(member.locator("[data-state='pending']")).toBeVisible();
  await member.getByRole("button", { name: "High" }).click();
  const exp = await exported(page);
  expect(exp.routingOverrides.at(-1)).toMatchObject({ agentId: "sonnet", model: "opus", effort: "high" });
});

test("Pinned works for a model with no published version once the operator names one", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, { hash: "#models", mutate: editable });
  const grok = page.locator(".mg-vrow[data-agent='grok']");
  await grok.getByRole("button", { name: "Pinned" }).click();
  const input = grok.getByRole("textbox");
  await expect(input).toBeEnabled();
  await expect(input).toBeFocused();
  await input.fill("3.1");
  await input.press("Enter");
  await expect(grok.locator("[data-state='pending']")).toBeVisible();
  const exp = await exported(page);
  expect(exp.routingOverrides.at(-1)).toMatchObject({ agentId: "grok", versionPolicy: "pinned", version: "3.1" });
});

test("an invalid pin is refused with a message and nothing is exported", async ({ page }) => {
  await open(page, { hash: "#models", mutate: editable });
  const sonnet = page.locator(".mg-vrow[data-agent='sonnet']");
  await sonnet.getByRole("textbox").fill("4.7?");
  await sonnet.getByRole("textbox").press("Enter");
  await expect(page.getByText(/not a valid version/).first()).toBeVisible();
  await expect(sonnet.locator("[data-state]")).toHaveCount(0);
});

test("a local version click is a pending request: the published tier badge does not change", async ({ page }) => {
  await open(page, { hash: "#models", mutate: editable });
  const row = page.locator(".mg-vrow[data-agent='sonnet']");
  await row.getByRole("button", { name: "Latest" }).click();
  await expect(row.locator("[data-state='pending']")).toHaveText("Requested · pending coordinator");
  const card = page.locator(".mg-tier [data-agent='sonnet']");
  await expect(card.locator("[data-policy]")).toHaveText("Pinned 4.6");
  await expect(card.locator("[data-requested]")).toHaveText("Requested: Latest");
  await expect(page.getByText("Asked the coordinator to change a version policy").first()).toBeVisible();
});

test("keyboard focus stays on the version control after a change", async ({ page }) => {
  await open(page, { hash: "#models", mutate: editable });
  const btn = page.locator(".mg-vrow[data-agent='opus']").getByRole("button", { name: "Pinned" });
  await btn.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".mg-vrow[data-agent='opus'] [data-state='pending']")).toBeVisible();
  await expect(page.locator(".mg-vrow[data-agent='opus']").getByRole("button", { name: "Pinned" })).toBeFocused();
});

test("a partial token count shows the exact reported figure; usage keeps share, last used, cost and the 7-day trend", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); b.usage.find((u) => u.member === "opus" && u.date === "2026-12-07").costUsd = 2.5; } });
  await expect(page.locator("[data-table='usage'] tr:has([data-member='gpt']) td[data-label^='Tokens']").first()).toHaveText("≥ 520,000");
  const sonnet = page.locator("[data-table='usage'] tr:has([data-member='sonnet'])");
  await expect(sonnet.locator("[data-col='share']")).toHaveText("63%");
  await expect(sonnet.locator("[data-col='last']")).toHaveText("Dec 9");
  await expect(sonnet.getByRole("img", { name: /Runs per day, last 7 days: 4, 6, 3, 0, 0, 5, 2/ })).toBeVisible();
  await expect(page.locator("[data-table='usage'] tr:has([data-member='opus']) [data-col='cost']")).toHaveText("$2.50");
  // Per-provider run totals.
  await expect(page.locator("[data-provider='anthropic'] [data-usage='provider']")).toContainText("23 runs in 7 days");
});

test("Spanish dates, numbers and the request message", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { b.project.routingEditable = true; } });
  await expect(page.locator(".mg-tier [data-agent='gpt'] [data-status]")).toHaveText("Limitado hasta 12 dic");
  await expect(page.locator("[data-table='usage'] tr:has([data-member='gpt']) td[data-label^='Tokens']").first()).toHaveText("≥ 520.000");
  await page.locator(".mg-vrow[data-agent='sonnet']").getByRole("button", { name: "Última" }).click();
  await expect(page.getByText("Se pidió al coordinador cambiar la política de versión").first()).toBeVisible();
});

// ---------- honest controls ----------

const APPLIED = { appliedBy: "dispatch script", appliedAt: "2026-12-09T08:00:00Z", appliedValue: true };

test("a pause date in the past reads as expired, a future one as paused, and quota is its own state", async ({ page }) => {
  await open(page, {
    hash: "#models",
    mutate: (b) => {
      english(b);
      b.providers = [
        { id: "anthropic", name: "Anthropic", status: "paused", until: "2026-12-01" },
        { id: "openai", name: "OpenAI", status: "paused", until: "2026-12-20" },
        { id: "xai", name: "xAI", status: "out_of_quota" },
        { id: "other", name: "Other", status: "not_configured", usedFor: "Nothing yet." },
      ];
    },
  });
  await expect(page.locator(".hm-row .pill")).toHaveText(["Pause expired Dec 1", "Paused until Dec 20", "Out of quota", "Not connected"]);
  await expect(page.locator("[data-provider='anthropic'] .hm-use")).toContainText("Default for Code");
});

test("without an enforcer there is no switch: a request button files the change and the value stays", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, { hash: "#models", mutate: editable, folded: true });
  const row = page.locator("[data-provider='openai']");
  await expect(row.getByRole("switch")).toHaveCount(0);
  // Task settings are text until the operator opens "Ask for a change".
  await expect(page.locator("article[data-task='audit'] select:visible")).toHaveCount(0);
  await expect(page.locator("article[data-task='audit'] [data-pick='primary']")).toContainText("Opus");
  await row.getByRole("button", { name: "Ask to turn OpenAI off" }).click();
  await expect(row.locator("[data-state='pending']")).toHaveText("Requested · pending coordinator · Off");
  await expect(row.locator(".hm-value")).toHaveText("On");
  await expect(row.getByRole("button", { name: "Ask to turn OpenAI on" })).toBeVisible();
  const audit = page.locator("article[data-task='audit']");
  await audit.getByText("Ask for a change").click();
  await expect(audit).toContainText("Nothing applies this by itself");
  await audit.getByLabel("Backup · Audit").selectOption("sonnet");
  // The panel stays open after the page redraws.
  await expect(audit.getByLabel("Backup · Audit")).toBeVisible();
  await expect(audit.locator("[data-pick='fallback']")).not.toContainText("Sonnet");
  const exp = await exported(page);
  expect(exp.routingOverrides.map(({ providerId, enabled, taskClass, primary, fallback }) => ({ providerId, enabled, taskClass, primary, fallback }))).toEqual([
    { providerId: "openai", enabled: false },
    { taskClass: "audit", primary: "opus", fallback: "sonnet" },
  ]);
});

test("requested turns into applied only once the data confirms it", async ({ page }) => {
  let confirmed = false;
  const mutate = (b) => {
    editable(b);
    Object.assign(b.providers[1], APPLIED, { enabled: true });
    if (confirmed) Object.assign(b.providers[1], { enabled: false, appliedValue: false, appliedAt: "2099-01-01T00:00:00Z" });
  };
  await open(page, { hash: "#models", mutate });
  const row = page.locator("[data-provider='openai']");
  const toggle = row.getByRole("switch", { name: "Use OpenAI", exact: true });
    await expect(row.locator("[data-how='applied']")).toContainText("Applied by dispatch script");
  await toggle.click();
  await expect(row.locator("[data-state='pending']")).toBeVisible();
  confirmed = true;
  await open(page, { hash: "#models", mutate });
  await expect(row.locator("[data-state='applied']")).toHaveText("Applied");
  await expect(toggle).toHaveAttribute("aria-checked", "false");
});

test("a read-only board shows values and no controls", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.locator(".hm-task select")).toHaveCount(0);
  await expect(page.locator("[data-provider='openai'] .hm-value")).toHaveText("On");
});

for (const width of [390, 1280]) {
  test(`providers and tasks fit at ${width}px`, async ({ page }) => {
    await open(page, { hash: "#models", width, height: 900, mutate: editable });
    expect(await noSideScroll(page)).toBe(true);
    await page.screenshot({ path: `test-results/shots/models-${width}.png` });
    await page.locator(".hm-task").first().scrollIntoViewIfNeeded();
    await page.locator("#hm-tasks").evaluate((el) => el.scrollIntoView());
    await page.screenshot({ path: `test-results/shots/models-tasks-${width}.png` });
    expect(await noSideScroll(page)).toBe(true);
  });
}

test("applied by is shown only for the value that was applied", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { editable(b); Object.assign(b.providers[0], APPLIED, { enabled: false }); } });
  const row = page.locator("[data-provider='anthropic']");
  await expect(row.getByRole("switch")).toHaveCount(0);
  await expect(row.getByRole("button", { name: /Ask to turn/ })).toBeVisible();
  await expect(row).not.toContainText("Applied by");
});

test("a paused or out of quota provider is shown as not usable, apart from the wanted on/off", async ({ page }) => {
  await open(page, {
    hash: "#models",
    mutate: (b) => {
      editable(b);
      Object.assign(b.providers[0], APPLIED, { enabled: true, status: "paused", until: "2026-12-20" });
      Object.assign(b.providers[1], { status: "out_of_quota" });
      delete b.providers[1].until;
    },
  });
  const paused = page.locator("[data-provider='anthropic']");
  await expect(paused.locator(".hm-unusable")).toHaveText("Not usable until Dec 20");
  await expect(paused.getByRole("switch")).toHaveClass(/held/);
  await expect(paused.getByRole("switch")).toContainText("Wanted: On");
  await expect(paused).not.toContainText("Applied by");
  await expect(page.locator("[data-provider='openai'] .hm-unusable")).toHaveText("Not usable");
});

test("a default request on a fixed model says why it waits, and is written back by clearing model", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  let written = {};
  const mutate = (b) => { editable(b); Object.assign(b.routing[0], written); };
  await open(page, { hash: "#models", mutate });
  const code = page.locator("article[data-task='code']");
  await code.getByLabel("Default · Code").selectOption("gpt");
  await code.getByRole("button", { name: "High" }).click();
  expect((await exported(page)).routingOverrides.at(-1)).toMatchObject({ taskClass: "code", model: "auto", effort: "high" });
  written = { primary: "gpt", effort: "high" };
  await open(page, { hash: "#models", mutate });
  await expect(code.locator("[data-state='pending']")).toContainText(["model is still fixed to Sonnet"]);
  written = { primary: "gpt", effort: "high", model: "auto", appliedValue: { primary: "gpt", fallback: "opus", effort: "high" }, appliedAt: "2099-01-01T00:00:00Z" };
  await open(page, { hash: "#models", mutate });
  await expect(code.locator("[data-state='applied']")).toHaveCount(2);
  await expect(code.locator("[data-state='pending']")).toHaveCount(0);
});

test("focus stays on the control after a change", async ({ page }) => {
  await open(page, { hash: "#models", mutate: editable });
  const audit = page.locator("article[data-task='audit']");
  const select = audit.getByLabel("Default · Audit");
  await select.focus();
  await select.selectOption("sonnet");
  await expect(audit.locator("[data-state='pending']")).toBeVisible();
  await expect(select).toBeFocused();
  const high = audit.getByRole("button", { name: "High" });
  await high.click();
  await expect(audit.locator("[data-state='pending']")).toHaveCount(2);
  await expect(high).toBeFocused();
  await audit.getByRole("button", { name: "Reset to auto" }).click();
  await expect(audit.getByRole("button", { name: "Auto", exact: true })).toBeFocused();
});

test("default and backup cannot be the same model, and cards carry less text", async ({ page }) => {
  await open(page, { hash: "#models", width: 1280, mutate: editable, folded: true });
  const code = page.locator("article[data-task='code']");
  const height = (await code.boundingBox()).height;
  await unfold(page);
  await expect(code.getByLabel("Default · Code").locator("option[value='opus']")).toHaveCount(0);
  await expect(code.getByLabel("Backup · Code").locator("option[value='sonnet']")).toHaveCount(0);
  await expect(code).not.toContainText("Model and effort");
  await expect(code).not.toContainText("on the backup");
  await expect(code.locator("details.hm-rigor")).not.toHaveAttribute("open", "");
  await expect(code).not.toContainText("2026, 08:00");
  await expect(code.locator("time").first()).toHaveAttribute("title", /2026/);
  expect(height).toBeLessThan(260);
});

test("in progress work is listed by the model its card declares, and each count opens its list", async ({ page }) => {
  await open(page, { hash: "#models", mutate: english });
  const now = page.locator(".md-now");
  const sonnet = now.locator("details", { hasText: "Sonnet" });
  await expect(sonnet.locator(".md-n")).toHaveText("1 task");
  await sonnet.locator("summary").click();
  await expect(sonnet.locator("li a")).toHaveText(["Build the import pipeline"]);
  await expect(now.locator("details", { hasText: "No model written" }).locator(".md-n")).toHaveText("1 task");
});

test("an old usage feed says so and shows no 7-day zeros", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); b.usageMeta.generatedAt = "2026-11-20T08:00:00Z"; } });
  await expect(page.locator(".mg-fresh [data-old]")).toHaveText("Old figure");
  await expect(page.locator("[data-table='usage'] tr:has([data-member='sonnet']) td[data-label='Runs · 7 days']")).toHaveText("no data");
});

test("a provider named differently in the roster still gets its runs", async ({ page }) => {
  await open(page, { hash: "#models", mutate: (b) => { english(b); b.providers.find((p) => p.id === "openai").name = "OpenAI / Codex"; } });
  await expect(page.locator("[data-provider='openai'] [data-usage='provider']")).toContainText("5 runs in 7 days");
});
