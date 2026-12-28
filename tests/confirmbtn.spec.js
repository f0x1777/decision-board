import { test, expect } from "@playwright/test";

// One-action confirmation on a card with `confirm`. /api is a fake behind page.route; nothing leaves the test.
const OBJECT = "npm -w apps/worker run ai:release-parks -- --apply";
async function board(page, { postStatus = 200, canonical = null } = {}) {
  const posts = [];
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const b = await res.json();
    b.project.api = canonical ? { base: "/api", canonical } : { base: "/api" };
    b.project.timezone = "America/Argentina/Buenos_Aires";
    const it = b.items.find((i) => i.id === "PLT-18");
    it.needs = "you";
    it.deadline = "20/12 18:00Z";
    it.action = { text: "Respondé «Confirmo tal cual pkg-demo-1»", how: "reply", copy: "Confirmo tal cual pkg-demo-1" };
    it.confirm = { pkg: "pkg-demo-1", object: OBJECT };
    it.lede = "Una explicación larga. ".repeat(20);
    b.queueStats = { size: 12, perHour: { "1h": 3, "6h": 4.5, "24h": 5, "7d": 6.1 }, lastBlock: { text: "E2E rojo en #1", at: "2026-12-20T14:00:00Z" }, computedAt: "2026-12-20T15:00:00Z" };
    await route.fulfill({ response: res, json: b });
  });
  await page.route("**/api/entries", async (route) => {
    posts.push(route.request().postDataJSON());
    await route.fulfill({ status: postStatus, json: postStatus < 300 ? { ok: true } : { error: "board unavailable" } });
  });
  await page.route("**/api/acks", (route) => route.fulfill({ status: 200, json: {} }));
  return posts;
}

test("Confirmar arms, Reconfirmar sends once with the exact phrase and object; then it is disabled", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const posts = await board(page);
  await page.goto("/#/p/quarry/inbox/PLT-18");
  const btn = page.locator('[data-confirm-btn="PLT-18"]').first();
  await expect(btn).toHaveText("Confirm");
  await expect(page.locator("[data-copy-text]")).toHaveCount(0);
  await btn.focus();
  await page.keyboard.press("Enter");
  await expect(btn).toHaveText("Confirm again · pkg-demo-1");
  expect(posts).toHaveLength(0);
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-confirm-status]").first()).toContainText("Confirmation sent");
  await expect(btn).toBeDisabled();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ kind: "confirmations", item: "PLT-18", text: "Confirmo tal cual pkg-demo-1", confirmedPkg: "pkg-demo-1", confirmedObject: OBJECT });
  expect(posts[0].confirmedObjectSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(errors).toEqual([]);
});

test("the armed state expires after four seconds without sending", async ({ page }) => {
  const posts = await board(page);
  await page.goto("/#/p/quarry/inbox/PLT-18");
  const btn = page.locator('[data-confirm-btn="PLT-18"]').first();
  await btn.click();
  await expect(btn).toHaveText("Confirm again · pkg-demo-1");
  await expect(btn).toHaveText("Confirm", { timeout: 6000 });
  expect(posts).toHaveLength(0);
});

test("an API error is shown and never reads as success", async ({ page }) => {
  await board(page, { postStatus: 502 });
  await page.goto("/#/p/quarry/inbox/PLT-18");
  const btn = page.locator('[data-confirm-btn="PLT-18"]').first();
  await btn.click();
  await btn.click();
  await expect(page.locator("[data-confirm-status]").first()).toContainText("Not sent: HTTP 502: board unavailable");
  await expect(page.locator("[data-confirm-status]").first()).not.toContainText("Confirmation sent");
  await expect(btn).toBeEnabled();
});

test("overview: For you strip, deadline in ART, expandable detail, queue panel", async ({ page }) => {
  await board(page);
  await page.goto("/#/p/quarry/overview");
  const row = page.locator('[data-pv-row="PLT-18"]');
  // Five rows by default, soonest deadline first; this one is further down.
  await page.locator("[data-pv-all]").click();
  await expect(row).toBeVisible();
  await expect(row.locator("[data-pv-deadline]")).toContainText("15:00 ART");
  await expect(row.locator('[data-confirm-btn="PLT-18"]')).toBeVisible();
  await row.locator("[data-pv-toggle]").click();
  await expect(row.locator(".pv-detail")).toBeVisible();
  await row.locator("[data-more]").click();
  await expect(row.locator("[data-clamp]")).not.toHaveClass(/clamp2/);
  await expect(page.locator("[data-queue-size]")).toContainText("12");
  await expect(page.locator('[data-window="24h"]')).toContainText("5");
  await page.screenshot({ path: "test-results/overview-para-vos.png", fullPage: true });
});

const canonicalBoard = (page, canonical, opts = {}) => board(page, { ...opts, canonical });

test("on another origin than api.canonical the card shows a link to the canonical card, not the button", async ({ page }) => {
  const posts = await canonicalBoard(page, "https://licitar-board.vercel.app");
  await page.goto("/#/p/quarry/inbox/PLT-18");
  const link = page.locator('[data-confirm-canonical="PLT-18"]').first();
  await expect(link).toHaveText("Confirm on licitar-board.vercel.app");
  await expect(link).toHaveAttribute("href", /^https:\/\/licitar-board\.vercel\.app\/#\/p\/quarry\/inbox\/PLT-18/);
  await expect(page.locator('[data-confirm-btn="PLT-18"]')).toHaveCount(0);
  expect(posts).toHaveLength(0);
});

test("on the canonical origin the button renders as usual", async ({ page, baseURL }) => {
  await canonicalBoard(page, new URL(baseURL).origin);
  await page.goto("/#/p/quarry/inbox/PLT-18");
  await expect(page.locator('[data-confirm-btn="PLT-18"]').first()).toHaveText("Confirm");
  await expect(page.locator("[data-confirm-canonical]")).toHaveCount(0);
});

test("a 405 tells the viewer to open the canonical URL instead of retrying", async ({ page, baseURL }) => {
  await canonicalBoard(page, new URL(baseURL).origin, { postStatus: 405 });
  await page.goto("/#/p/quarry/inbox/PLT-18");
  const btn = page.locator('[data-confirm-btn="PLT-18"]').first();
  await btn.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  const status = page.locator("[data-confirm-status]").first();
  await expect(status).toContainText("cannot receive confirmations");
  await expect(status).not.toContainText("try again");
  await expect(status.locator("a")).toHaveAttribute("href", /#\/p\/quarry\/inbox\/PLT-18/);
});

for (const choice of ["not_yet", "request_changes"]) {
  test("protected task can send " + choice + " without approving or completing the task", async ({ page }) => {
    const posts = await board(page);
    await page.goto("/#/p/quarry/inbox/PLT-18");
    const task = page.locator(".slab").filter({ has: page.locator('[data-confirm-btn="PLT-18"]') });
    await expect(task.locator('[data-fk="confirm"]')).toHaveCount(0);
    await task.locator('[data-confirm-btn="PLT-18"]').click();
    await expect(task.locator(".confirm-scope p")).toBeVisible();
    await expect(task.locator(".confirm-scope p")).toHaveText(OBJECT);
    await task.locator('[data-hold-choice="' + choice + '"]').click();
    await expect(task.locator('[data-confirm-btn="PLT-18"]')).toBeDisabled();
    expect(posts).toHaveLength(0);
    const reason = task.locator("textarea");
    if (choice === "request_changes") {
      await task.locator("[data-hold-send]").click();
      expect(posts).toHaveLength(0);
    }
    await reason.fill("Review the list first");
    await task.locator("[data-hold-send]").click();
    await expect.poll(() => posts.length).toBe(1);
    expect(posts[0]).toMatchObject({ kind: "decisions", item: "PLT-18", decision: choice, note: "Review the list first" });
    expect(posts[0]).not.toHaveProperty("confirmedPkg");
  });
}

test("cancelling a hold disarms exact confirmation on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const posts = await board(page);
  await page.goto("/#/p/quarry/inbox/PLT-18");
  const btn = page.locator('[data-confirm-btn="PLT-18"]').first();
  await btn.click();
  await page.locator('[data-hold-choice="not_yet"]').first().click();
  await page.locator("form.confirm-response").getByText("Cancel").click();
  await expect(btn).toHaveText("Confirm");
  await btn.click();
  await expect(btn).toHaveText("Confirm again · pkg-demo-1");
  expect(posts).toHaveLength(0);
});
