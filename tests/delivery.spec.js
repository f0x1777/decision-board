import { test, expect } from "@playwright/test";

// A board with project.github and no token: notes stay in this browser. The page must say so.
// api.github.com is a fake behind page.route; no real request leaves the test.
const TOKEN = `github_pat_${"A".repeat(22)}_${"b".repeat(59)}`;

async function fakeGithub(page, { failWrites = false, locale = null } = {}) {
  const state = { comments: [], requests: [], failWrites };
  await page.route("https://api.github.com/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    state.requests.push({ method: req.method(), path: url.pathname });
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "Authorization, Content-Type, X-GitHub-Api-Version, Accept" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/repos/octo-org/board") return route.fulfill({ status: 200, headers: cors, json: { full_name: "octo-org/board" } });
    if (url.pathname === "/repos/octo-org/board/issues/5/comments" && req.method() === "POST") {
      if (state.failWrites) return route.fulfill({ status: 500, headers: cors, json: { message: "Unavailable" } });
      const c = { id: state.comments.length + 1, body: req.postDataJSON().body, user: { login: "viewer" }, created_at: "2026-12-06T12:00:00Z", updated_at: "2026-12-06T12:00:00Z" };
      state.comments.push(c);
      return route.fulfill({ status: 201, headers: cors, json: c });
    }
    if (url.pathname === "/repos/octo-org/board/issues/5/comments") return route.fulfill({ status: 200, headers: cors, json: state.comments });
    return route.fulfill({ status: 404, headers: cors, json: { message: "Not Found" } });
  });
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const board = await res.json();
    board.project.github = { owner: "octo-org", repo: "board", issue: 5 };
    if (locale) board.project.locale = locale;
    await route.fulfill({ response: res, json: board });
  });
  return state;
}

async function addNote(page, text) {
  await page.locator("#note-WEB-9").fill(text);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
}

const posts = (gh) => gh.requests.filter((r) => r.method === "POST").length;

test("not connected: a saved note is marked not sent, counted in a banner, with connect and export", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const gh = await fakeGithub(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#delivery-banner")).toHaveCount(0);

  await addNote(page, "left from my phone");

  const banner = page.locator("#delivery-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute("data-pending", "1");
  await expect(banner).toContainText("1 · Not sent to the agent");
  await expect(banner.getByRole("button", { name: "Use a token instead" })).toBeVisible();
  await expect(banner.getByRole("button", { name: "Export answers" })).toBeVisible();
  // The card (list row) and the side panel (reading pane) both say it.
  await expect(page.locator('a.item[data-id="WEB-9"] .unsent')).toHaveText("Not sent to the agent");
  const block = page.locator(".read .delivery");
  await expect(block).toHaveAttribute("data-delivery", "pending");
  await expect(block.locator(".delivery-row.is-pending")).toContainText("Note · Opened in GitHub — submit it there");
  await expect(block.locator("#delivery-link-detail")).toBeVisible();
  await expect(page.locator("#side-delivery")).toContainText("Not sent to the agent · 1");
  // The export fallback is still the existing button, and it still works.
  await expect(page.getByRole("button", { name: "Send answers to agent" }).first()).toBeVisible();
  expect(posts(gh)).toBe(0);
  expect(errors).toEqual([]);
});

test("connecting offers the pending entries; one click sends them and they show Sent with the time", async ({ page }) => {
  const gh = await fakeGithub(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "first");
  await addNote(page, "second");
  await expect(page.locator("#delivery-banner")).toHaveAttribute("data-pending", "2");

  page.on("dialog", (d) => (d.type() === "prompt" ? d.accept(TOKEN) : d.accept()));
  await page.locator("#delivery-token").click();
  // Connected, but nothing is sent on its own: the page offers it.
  const send = page.locator("#delivery-send");
  await expect(send).toHaveText("Send 2 now");
  expect(posts(gh)).toBe(0);

  await send.click();
  await expect.poll(() => posts(gh)).toBe(2);
  await expect(page.locator("#delivery-banner")).toHaveCount(0);
  await expect(page.locator('a.item[data-id="WEB-9"] .unsent')).toHaveCount(0);
  const block = page.locator(".read .delivery");
  await expect(block).toHaveAttribute("data-delivery", "sent");
  await expect(block.locator(".delivery-row.is-sent")).toHaveCount(2);
  await expect(block.locator(".delivery-row.is-sent").first()).toContainText(/Sent · .+/);
  await expect(block.locator(".delivery-row.is-sent time").first()).toHaveAttribute("datetime", /\d{4}-\d{2}-\d{2}T/);
  // The comments are the same entries, in the order they were saved.
  const texts = gh.comments.map((c) => JSON.parse(c.body.match(/\n(`{3,})json\n([\s\S]*?)\n\1/)[2]).text);
  expect(texts).toEqual(["first", "second"]);
  // They survive a reload as sent.
  await page.reload();
  await page.waitForSelector(".app");
  await expect(page.locator("#delivery-banner")).toHaveCount(0);
});

test("connected but the post fails: the entry stays not sent and can be retried", async ({ page }) => {
  await page.addInitScript((t) => localStorage.setItem("decision-board:github-token:octo-org/board", t), TOKEN);
  const gh = await fakeGithub(page, { failWrites: true });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "will fail");
  await expect(page.locator("#delivery-banner")).toBeVisible();
  await expect(page.locator('a.item[data-id="WEB-9"] .unsent')).toBeVisible();
  gh.failWrites = false;
  await page.locator("#delivery-send").click();
  await expect(page.locator("#delivery-banner")).toHaveCount(0);
  expect(gh.comments).toHaveLength(1);
});

test("a board in Spanish shows the Spanish wording", async ({ page }) => {
  await fakeGithub(page, { locale: "es" });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await page.locator("#note-WEB-9").fill("desde el celular");
  await page.locator(".compose button[type=submit]").click();
  const banner = page.locator("#delivery-banner");
  await expect(banner).toContainText("No enviado al agente");
  await expect(banner.getByRole("button", { name: "Usar un token" })).toBeVisible();
});

test("no project.github and no channel: nothing about delivery appears", async ({ page }) => {
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await page.locator("#note-WEB-9").fill("local only by design");
  await page.getByRole("button", { name: "Add note", exact: true }).click();
  await expect(page.locator(".thread .ev .note", { hasText: "local only by design" })).toBeVisible();
  await expect(page.locator("#delivery-banner")).toHaveCount(0);
  await expect(page.locator(".delivery")).toHaveCount(0);
});

test("tokenless board: a stored token is ignored and no token entry point renders; the link send stays", async ({ page }) => {
  await fakeGithub(page);
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const board = await res.json();
    board.project.github = { owner: "octo-org", repo: "board", issue: 5, tokenless: true };
    await route.fulfill({ response: res, json: board });
  }, { times: 1 });
  await page.addInitScript((t) => localStorage.setItem("decision-board:github-token:octo-org/board", t), TOKEN);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "left from my phone");
  await expect(page.locator("#delivery-banner")).toHaveAttribute("data-channel", "link");
  await expect(page.locator("#delivery-link-send")).toHaveAttribute("href", /^https:\/\/github\.com\/octo-org\/board\/issues\/new\?/);
  await expect(page.locator("#delivery-export")).toBeVisible();
  for (const id of ["delivery-token", "github-inbox-connect", "delivery-connect", "delivery-connect-detail", "github-inbox-forget"]) {
    await expect(page.locator(`#${id}`)).toHaveCount(0);
  }
});
