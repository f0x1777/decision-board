import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const DEMO = JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));

// Serve a variant of the demo board at data/variant.json so a test can set project.home.
async function open(page, { hash = "", mutate = null, width = 1400, height = 900 } = {}) {
  const board = JSON.parse(JSON.stringify(DEMO));
  if (mutate) mutate(board);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("with project.home unset and content, the board opens on the Overview as a home", async ({ page }) => {
  await open(page);
  await expect(page.locator("[data-home]")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /1 thing needs you/ })).toBeVisible();
  await expect(page.locator("[data-home-kpis] [data-kpi]")).toHaveCount(5);
  await expect(page.locator("[data-kpi='needs']")).toContainText("1");
  await expect(page.locator("[data-kpi='goals']")).toContainText("0/3");
  // Needs you comes first, then in progress, recent movement, groups and goals.
  const order = await page.locator("[data-home] > section").evaluateAll((els) => els.map((el) => el.querySelector("h3")?.textContent || ""));
  expect(order[0]).toMatch(/Needs your decision/);
  expect(order.findIndex((t) => /In progress/.test(t))).toBeGreaterThan(0);
  for (const name of [/Latest/, /Progress by group/, /Goals/, /Sprint calendar/]) expect(order.some((t) => name.test(t))).toBe(true);
  await expect(page.locator("[data-home-section='doing'] .qrow")).toContainText(["Build the import pipeline"]);
  await expect(page.locator("[data-home-section='groups'] .lrow")).toHaveCount(2);
  // Panels marked home are on it, the reference-only one is not.
  await expect(page.locator("[data-home] [data-panel='rigor-policy']")).toBeVisible();
  await expect(page.locator("[data-home] [data-panel='risks']")).toBeVisible();
  await expect(page.locator("[data-home] [data-panel='plan-48h']")).toBeVisible();
  await expect(page.locator("[data-home] [data-panel='checks']")).toHaveCount(0);
});

test("an empty board still opens on the Inbox", async ({ page }) => {
  await open(page, { mutate: (b) => { b.items = []; b.panels = []; b.goals = []; b.activity = []; b.milestones = []; } });
  await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
  await expect(page.locator("[data-home]")).toHaveCount(0);
});

test("project.home is respected and a named view in the address wins", async ({ page }) => {
  await open(page, { mutate: (b) => { b.project.home = "goals"; } });
  await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible();
  await page.goto("/?data=data/variant.json#inbox");
  await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
  await page.goto("/?data=data/variant.json#overview");
  await expect(page.locator("[data-home]")).toBeVisible();

  await open(page, { mutate: (b) => { b.project.home = "inbox"; } });
  await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();

  await open(page, { mutate: (b) => { b.project.home = "reference"; } });
  await expect(page.getByRole("heading", { level: 1, name: "Reference" })).toBeVisible();

  // A home that points at something the board does not have falls back.
  await open(page, { mutate: (b) => { b.project.home = "reference"; b.panels = []; } });
  await expect(page.locator("[data-home]")).toBeVisible();
});

test("reference lists every panel kind and renders agent text as text", async ({ page }) => {
  await open(page, { hash: "#reference" });
  await expect(page.getByRole("heading", { level: 1, name: "Reference" })).toBeVisible();
  const ref = page.locator("[data-reference]");
  await expect(ref.locator("[data-panel]")).toHaveCount(5);
  // table
  const table = ref.locator("[data-panel='rigor-policy'] table");
  await expect(table.locator("thead th")).toHaveText(["Label", "Model", "Use", "Review"]);
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table.locator("tbody tr").first()).toContainText("Two independent reviews");
  // list with inline marks
  const risks = ref.locator("[data-panel='risks']");
  await expect(risks.locator("li")).toHaveCount(3);
  await expect(risks.locator("li strong")).toHaveText("Backfill");
  await expect(risks.locator("li code")).toHaveText("rate-limit");
  // text: paragraphs and a bullet list
  const plan = ref.locator("[data-panel='plan-48h']");
  await expect(plan.locator("p")).toHaveCount(2);
  await expect(plan.locator("li")).toHaveText(["Rotate the credentials today", "Run the backfill tomorrow"]);
  // cards
  const checks = ref.locator("[data-panel='checks']");
  await expect(checks.locator(".pcard")).toHaveCount(2);
  await expect(checks.locator(".pcard").first()).toContainText("Smoke");
  await expect(checks.locator(".pcard").first().locator("li")).toHaveText(["Sign in", "Open the board"]);
  // escaping: markup in the data is shown, never run
  await expect(risks).toContainText("<script>window.__pwned = 1</script> stays text");
  await expect(ref.locator("script")).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  await expect(ref.locator("[data-panel='glossary'] tbody th").nth(1)).toHaveText("<b>Tier</b>");
  await expect(ref.locator("[data-panel='glossary'] b")).toHaveCount(0);
  // the nav lists it and it is searchable
  await expect(page.locator("nav[aria-label='Views'] a", { hasText: "Reference" })).toHaveAttribute("aria-current", "page");
});

test("goals table with progress bars on the home summary and in its own view", async ({ page }) => {
  await open(page);
  const summary = page.locator("[data-home-section='goals'] table.goals");
  await expect(summary.locator("tbody tr")).toHaveCount(3);
  await page.locator("[data-home-section='goals'] a", { hasText: "All 3" }).click();
  await expect(page).toHaveURL(/#goals$/);
  // One card per goal, riskiest first, each with now, target, the scale and collapsed notes.
  const table = page.locator(".goal-list");
  await expect(table.locator("article.goal")).toHaveCount(3);
  const order = await table.locator("article.goal").evaluateAll((els) => els.map((el) => el.dataset.status));
  expect(order.indexOf("at_risk")).toBeLessThan(order.indexOf("on_track"));
  const cov = table.locator("article[data-goal='g-coverage']");
  await expect(cov).toContainText("Sources covered");
  await expect(cov).toContainText("40%");
  await expect(cov).toContainText("70% → 90%");
  await expect(cov).toContainText("58%");
  await expect(cov).toContainText("On track");
  await expect(cov).toContainText("Measured from the daily run");
  await expect(cov.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "36");
  await expect(cov.locator(".gmark")).toHaveCount(1);
  await expect(cov.locator("details.goal-note")).not.toHaveAttribute("open", "");
  const lat = table.locator("article[data-goal='g-latency']");
  await expect(lat.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "75");
  await expect(lat).toContainText("300 ms");
  await expect(lat).toContainText("At risk");
  // Non-numeric goals have no bar.
  const nps = table.locator("article[data-goal='g-nps']");
  await expect(nps.getByRole("progressbar")).toHaveCount(0);
  await expect(nps).toContainText("medium");
});

test("the rigor filter narrows the inbox and survives the address", async ({ page }) => {
  await open(page, { hash: "#inbox" });
  const bar = page.locator(".rigorbar");
  await expect(bar.locator("a")).toHaveText(["All", "A", "B", "C"]);
  await expect(page.locator("a.item")).toHaveCount(1); // open tab: H-1 only
  await bar.locator("a", { hasText: /^B$/ }).click();
  await expect(page).toHaveURL(/rigor=B/);
  await expect(page.locator("a.item")).toHaveCount(0);
  await page.goto("/?data=data/variant.json#inbox?tab=waiting&rigor=B");
  await expect(page.locator("a.item")).toHaveCount(2);
  await expect(page.locator("a.item", { hasText: "H-2" })).toBeVisible();
  await expect(page.locator("a.item", { hasText: "H-5" })).toBeVisible();
  await expect(page.locator(".rigorbar a[aria-current='true']")).toHaveText("B");
  await page.goto("/?data=data/variant.json#inbox?tab=waiting&rigor=C");
  await expect(page.locator("a.item")).toHaveCount(1);
  await expect(page.locator("a.item", { hasText: "H-4" })).toBeVisible();
  await page.locator(".rigorbar a", { hasText: "All" }).click();
  await expect(page.locator("a.item")).toHaveCount(3);
  // A board with no rigor labels has no filter.
  await open(page, { hash: "#inbox", mutate: (b) => b.items.forEach((i) => { delete i.rigor; }) });
  await expect(page.locator(".rigorbar")).toHaveCount(0);
});

test("item properties show rigor, done when, and dependency links", async ({ page }) => {
  await open(page, { hash: "#inbox/H-1" });
  const props = page.locator("aside.props");
  await expect(props.locator("[data-prop='rigor']")).toContainText("A");
  await expect(props.locator("[data-prop='rigor']")).toContainText("Strict: touches secrets");
  await expect(props.locator("[data-prop='done-when']")).toContainText("The old key is revoked");

  await page.goto("/?data=data/variant.json#inbox/H-2?tab=waiting");
  const deps = page.locator("aside.props [data-prop='deps']");
  await expect(deps.locator("a[data-dep]")).toHaveCount(2);
  await expect(deps.locator("a[data-dep='H-3']")).toContainText("Write the migration plan (done)");
  await expect(deps.getByText("MISSING-9")).toBeVisible();
  await expect(deps.locator("a", { hasText: "MISSING-9" })).toHaveCount(0);
  await deps.locator("a[data-dep='H-1']").click();
  await expect(page).toHaveURL(/#inbox\/H-1/);
  await expect(page.locator("#detail-title")).toContainText("Rotate the staging credentials");
});

for (const scheme of ["light", "dark"]) {
  test(`home, reference and goals fit 400px wide in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, { width: 400, height: 800 });
    await expect(page.locator("[data-home]")).toBeVisible();
    expect(await noSideScroll(page)).toBe(true);
    const tile = await page.locator(".hk").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    const lum = tile.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0) / 3;
    if (scheme === "dark") expect(lum).toBeLessThan(80);
    else expect(lum).toBeGreaterThan(200);
    // The home goals summary is compact: goal, where it stands and the bar fit 400px without a side scroll.
    const goals = page.locator("[data-home-section='goals'] table.goals.compact");
    await expect(goals).toBeVisible();
    expect(await goals.evaluate((el) => el.scrollWidth <= el.parentElement.clientWidth + 1)).toBe(true);
    for (const view of ["reference", "goals", "inbox"]) {
      await page.goto(`/?data=data/variant.json#${view}`);
      await page.waitForSelector(".view");
      expect(await noSideScroll(page)).toBe(true);
    }
  });
}

test("rigor filter links keep the tab, the item and the bar", async ({ page }) => {
  await open(page, { hash: "#inbox/H-2?tab=waiting&rigor=B" });
  await page.waitForSelector(".rigorbar");
  // Opening a row that matches the active filter keeps it.
  await page.locator("a.item", { hasText: "H-5" }).click();
  await expect(page).toHaveURL(/#inbox\/H-5.*rigor=B/);
  // A chip on an agent item keeps the Waiting tab.
  await page.locator(".rigorbar a", { hasText: /^B$/ }).click();
  await expect(page).toHaveURL(/tab=waiting/);
  // A filter whose label no item in the sprint has still shows the bar with a way out.
  await page.goto("/?data=data/variant.json#inbox?tab=waiting&rigor=ZZ");
  await expect(page.locator(".rigorbar a", { hasText: "All" })).toBeVisible();
  await expect(page.locator(".rigorbar a[aria-current='true']")).toHaveText("ZZ");
});
