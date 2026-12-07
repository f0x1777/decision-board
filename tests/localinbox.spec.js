import { test, expect } from "@playwright/test";

// The page runs on http://localhost:8000, so it probes the local inbox.
// 127.0.0.1:4777 is mocked with page.route; tests/inbox-server.test.js covers the real server.
async function mockInbox(page, { token = "tok-1234567890abcdef" } = {}) {
  const posts = [];
  await page.route("http://127.0.0.1:4777/**", async (route) => {
    const req = route.request();
    const cors = { "Access-Control-Allow-Origin": req.headers()["origin"] || "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/health") return route.fulfill({ status: 200, headers: cors, json: { ok: true, service: "decision-board-inbox", version: 1 } });
    if (req.headers()["authorization"] !== `Bearer ${token}`) return route.fulfill({ status: 401, headers: cors, json: { error: "unauthorized" } });
    if (req.method() === "POST") {
      posts.push({ path: url.pathname, body: req.postDataJSON() });
      return route.fulfill({ status: 201, headers: cors, json: { ok: true } });
    }
    if (req.method() === "GET") {
      const answers = posts.filter((p) => p.path.endsWith("/answers")).map((p) => ({ ...p.body, ackAt: "2026-12-06T13:00:00Z", ackBy: "agent-local" }));
      const decisions = posts.filter((p) => p.path.endsWith("/decisions")).map((p) => ({ ...p.body, ackAt: "2026-12-06T13:00:00Z", ackBy: "agent-local" }));
      return route.fulfill({ status: 200, headers: cors, json: { answers, decisions } });
    }
    return route.fulfill({ status: 405, headers: cors, json: {} });
  });
  return posts;
}

test("local page with a token: an answer is delivered to the local inbox", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const posts = await mockInbox(page);
  await page.addInitScript(() => localStorage.setItem("decision-board:local-inbox-token:4777", "tok-1234567890abcdef"));
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#local-sync-note")).toContainText("127.0.0.1:4777");
  expect(posts.length).toBe(0); // nothing is sent on load
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].path).toMatch(/^\/inbox\/quarry\/(decisions|answers)$/);
  // The mock acks every posted entry; the page polls every 5 s. Reopen the item, as the db smoke does.
  await page.waitForTimeout(5500);
  await page.evaluate(() => { location.hash = "#/p/quarry/inbox/WEB-9"; });
  await expect(page.locator(".read h2#detail-title")).toBeVisible();
  await expect(page.locator(".ack-line")).toContainText("Received by agent · agent-local", { timeout: 10000 });
  await expect(page.getByRole("button", { name: "Send answers to agent" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

/** The board opts in with `localInbox`, as an agent that starts the server would. */
async function declareLocalInbox(page) {
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const board = await res.json();
    board.localInbox = { port: 4777 };
    await route.fulfill({ response: res, json: board });
  });
}

test("local page without a token: the board asks once, then delivers", async ({ page }) => {
  const posts = await mockInbox(page);
  await declareLocalInbox(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  const connect = page.locator("#local-inbox-connect");
  await expect(connect).toBeVisible();
  page.once("dialog", (d) => d.accept("tok-1234567890abcdef"));
  await connect.click();
  await expect(page.locator("#local-sync-note")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("decision-board:local-inbox-token:4777"))).toBe("tok-1234567890abcdef");
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(() => posts.length).toBe(1);
});

test("not opted in: the page never calls 127.0.0.1 and the export stays", async ({ page }) => {
  const calls = [];
  await page.route("http://127.0.0.1:4777/**", (route) => (calls.push(route.request().url()), route.abort("connectionrefused")));
  await page.goto("/#inbox");
  await page.waitForSelector(".app");
  await page.waitForTimeout(1500);
  expect(calls).toEqual([]);
  await expect(page.locator("#local-sync-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send answers to agent" }).first()).toBeVisible();
});

test("opted in but the server is down: no page error, no connect button, the export stays", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await declareLocalInbox(page);
  await page.route("http://127.0.0.1:4777/**", (route) => route.abort("connectionrefused"));
  await page.goto("/#inbox");
  await page.waitForSelector(".app");
  await page.waitForTimeout(1500);
  await expect(page.locator("#local-sync-note")).toHaveCount(0);
  await expect(page.locator("#local-inbox-connect")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send answers to agent" }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("artifact db refuses the write: the entry falls back to the local inbox", async ({ page }) => {
  const posts = await mockInbox(page);
  await page.addInitScript(() => {
    localStorage.setItem("decision-board:local-inbox-token:4777", "tok-1234567890abcdef");
    window.__dbTries = 0;
    const db = Object.freeze({
      doc: () => ({ set: async () => { window.__dbTries++; throw Object.assign(new Error("down"), { code: "unavailable" }); }, update: async () => {} }),
      collection: () => ({ onSnapshot: () => () => {} }),
    });
    const user = Object.freeze({ id: async () => "viewer-1", can: async () => true });
    window.claude = Object.freeze({ use: async (name) => (name === "db" ? db : name === "user" ? user : null) });
  });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toBeVisible();
  await expect(page.locator("#local-sync-note")).toContainText("If that fails");
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(() => posts.length).toBe(1);
  expect(await page.evaluate(() => window.__dbTries)).toBe(1);
});
