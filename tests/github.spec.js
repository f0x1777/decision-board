import { test, expect } from "@playwright/test";

// A fake api.github.com behind page.route: no real request ever leaves the test.
const TOKEN = `github_pat_${"A".repeat(22)}_${"b".repeat(59)}`;

async function fakeGithub(page, { acks = [], failWrites = false } = {}) {
  const state = { comments: [], requests: [] };
  await page.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    state.requests.push({ method: req.method(), path: url.pathname, auth: req.headers()["authorization"] });
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "Authorization, Content-Type, X-GitHub-Api-Version, Accept" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/repos/octo-org/board") return route.fulfill({ status: 200, headers: cors, json: { full_name: "octo-org/board" } });
    if (url.pathname === "/repos/octo-org/board/issues/5/comments" && req.method() === "POST") {
      if (failWrites) return route.fulfill({ status: 500, headers: cors, json: { message: "Unavailable" } });
      const c = { id: state.comments.length + 1, body: req.postDataJSON().body, user: { login: "viewer" }, created_at: "2026-12-06T12:00:00Z", updated_at: "2026-12-06T12:00:00Z" };
      state.comments.push(c);
      return route.fulfill({ status: 201, headers: cors, json: c });
    }
    if (url.pathname === "/repos/octo-org/board/issues/5/comments") {
      const extra = acks.map((line, i) => ({ id: 1000 + i, body: line, user: { login: "agent-bot" }, created_at: "2026-12-06T13:00:00Z", updated_at: "2026-12-06T13:00:00Z" }));
      return route.fulfill({ status: 200, headers: cors, json: [...state.comments, ...extra] });
    }
    return route.fulfill({ status: 404, headers: cors, json: { message: "Not Found" } });
  });
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const board = await res.json();
    board.project.github = { owner: "octo-org", repo: "board", issue: 5 };
    await route.fulfill({ response: res, json: board });
  });
  return state;
}

test("GitHub inbox can connect with local fallback active and failed writes go to local", async ({ page }) => {
  const gh = await fakeGithub(page, { failWrites: true });
  const posts = [];
  await page.route("http://127.0.0.1:4777/**", async (route) => {
    const req = route.request();
    const cors = { "Access-Control-Allow-Origin": req.headers().origin || "*", "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (new URL(req.url()).pathname === "/health") return route.fulfill({ status: 200, headers: cors, json: { ok: true, service: "decision-board-inbox", version: 1 } });
    if (req.method() === "POST") {
      posts.push(req.postDataJSON());
      return route.fulfill({ status: 201, headers: cors, json: { ok: true } });
    }
    return route.fulfill({ status: 200, headers: cors, json: {} });
  });
  await page.addInitScript(() => localStorage.setItem("decision-board:local-inbox-token:4777", "tok-1234567890abcdef"));
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await expect(page.locator("#local-sync-note")).toBeVisible();
  const connect = page.locator("#github-inbox-connect");
  await expect(connect).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept(TOKEN));
  await connect.click();
  await expect(page.locator("#github-inbox-forget")).toBeVisible();
  await expect(page.locator("#local-sync-note")).toContainText("If that fails");
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(() => posts.length).toBe(1);
  expect(gh.requests.filter((r) => r.method === "POST")).toHaveLength(1);
  expect(posts[0].projectId).toBe("quarry");
});

test("GitHub inbox: with a stored token, a decision becomes one issue comment; an ack line shows as text", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const acks = [];
  const gh = await fakeGithub(page, { acks });
  await page.addInitScript((t) => localStorage.setItem("decision-board:github-token:octo-org/board", t), TOKEN);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toHaveAttribute("data-transport", "github");
  await expect(page.locator("#db-sync-note")).toContainText("a GitHub issue");
  await expect(page.locator("#github-inbox-forget")).toBeVisible();
  const posts = () => gh.requests.filter((r) => r.method === "POST").length;
  expect(posts()).toBe(0);
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(posts).toBe(1);
  const body = gh.comments[0].body;
  expect(body.startsWith("<!-- decision-board-entry v1 -->")).toBe(true);
  const doc = JSON.parse(body.match(/\n(`{3,})json\n([\s\S]*?)\n\1/)[2]);
  expect(doc.projectId).toBe("quarry");
  for (const r of gh.requests) expect(r.auth).toBe(`Bearer ${TOKEN}`);
  acks.push(`decision-board-ack ${doc.id} by <img src=x onerror=window.__xss=1>`);
  await page.reload();
  await page.waitForSelector(".app");
  await expect.poll(() => gh.requests.filter((r) => r.method === "GET" && r.path.endsWith("/comments")).length).toBeGreaterThan(1);
  await page.evaluate(() => { location.hash = "#/p/quarry/inbox/WEB-9"; });
  await expect(page.locator(".read h2#detail-title")).toBeVisible();
  await expect(page.locator(".ack-line")).toContainText("Received by agent · <img src=x onerror=window.__xss=1>");
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(errors).toEqual([]);
});

test("GitHub inbox: without a token the page offers to connect, and rejects a classic token", async ({ page }) => {
  const gh = await fakeGithub(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toHaveAttribute("data-transport", "github-link");
  const connect = page.locator("#github-inbox-connect");
  await expect(connect).toBeVisible();
  const dialogs = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    d.type() === "prompt" ? d.accept(dialogs.length === 1 ? "ghp_classicclassicclassicclassic" : TOKEN) : d.accept();
  });
  await connect.click();
  await expect.poll(() => dialogs.length).toBe(2);
  expect(dialogs[0]).toContain('"Issues: Read and write"');
  expect(dialogs[0]).toContain("api.github.com");
  expect(await page.evaluate(() => localStorage.getItem("decision-board:github-token:octo-org/board"))).toBeNull();
  await connect.click();
  await expect(page.locator("#db-sync-note")).toContainText("a GitHub issue");
  expect(gh.requests.every((r) => r.auth === `Bearer ${TOKEN}`)).toBe(true);
});

test("no project.github: no GitHub control and no request", async ({ page }) => {
  let hits = 0;
  await page.route("https://api.github.com/**", (route) => { hits += 1; return route.abort(); });
  await page.goto("/#inbox");
  await page.waitForSelector(".app");
  await expect(page.locator("#github-inbox-connect")).toHaveCount(0);
  expect(hits).toBe(0);
});
