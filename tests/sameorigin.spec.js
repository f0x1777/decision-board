import { test, expect } from "@playwright/test";

// A board with project.api = {base: "/api"}: the server that serves the board takes the entries.
// /api is a fake behind page.route; nothing leaves the test.
async function board(page, { postStatus = 200, acks = {}, withGithub = true } = {}) {
  const state = { posts: [], gets: 0, status: postStatus, acks };
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const b = await res.json();
    b.project.api = { base: "/api" };
    if (withGithub) b.project.github = { owner: "octo-org", repo: "board", tokenless: true };
    await route.fulfill({ response: res, json: b });
  });
  await page.route("**/api/entries", async (route) => {
    state.posts.push({ credentialsHeaderCookie: route.request().headers()["content-type"], doc: route.request().postDataJSON() });
    await route.fulfill({ status: state.status, json: { ok: state.status < 300 } });
  });
  await page.route("**/api/acks", async (route) => {
    state.gets += 1;
    await route.fulfill({ status: 200, json: state.acks });
  });
  await page.route("https://github.com/**", (route) => route.abort());
  return state;
}

const addNote = async (page, text) => {
  await page.locator("#note-WEB-9").fill(text);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
};

test("a 2xx from the API counts the entry as delivered: no banner, no GitHub UI, one POST", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const api = await board(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toHaveAttribute("data-transport", "same-origin-api");
  await addNote(page, "from the board");
  await expect.poll(() => api.posts.length).toBe(1);
  expect(api.posts[0].doc).toMatchObject({ kind: "notes", item: "WEB-9", projectId: expect.any(String) });
  await expect(page.locator("#delivery-banner")).toHaveCount(0);
  for (const id of ["delivery-link-send", "delivery-token", "github-inbox-connect", "delivery-connect"]) await expect(page.locator(`#${id}`)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /github issue/i })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a failed POST leaves the entry pending with the export fallback, and no GitHub link", async ({ page }) => {
  const api = await board(page, { postStatus: 502 });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "will not arrive");
  await expect.poll(() => api.posts.length).toBe(1);
  const banner = page.locator("#delivery-banner");
  await expect(banner).toBeVisible();
  await expect(banner).toHaveAttribute("data-pending", "1");
  await expect(banner.getByRole("button", { name: "Export answers" })).toBeVisible();
  await expect(page.locator("#delivery-link-send")).toHaveCount(0);
  await expect(page.locator("#delivery-token")).toHaveCount(0);
});

test("an ack returned by GET /api/acks is shown for the entry", async ({ page }) => {
  const api = await board(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "please read");
  await expect.poll(() => api.posts.length).toBe(1);
  const id = api.posts[0].doc.id;
  expect(api.gets).toBeGreaterThan(0);
  // The next poll (here: a reload, which polls at once) returns the agent's ack.
  api.acks = { [id]: { at: "2026-12-19T13:00:00Z", by: "coordinador", text: "read" } };
  await page.reload();
  await page.waitForSelector(".app");
  await expect.poll(() => api.gets).toBeGreaterThan(1);
  await expect(page.locator(".read .delivery-row.is-sent")).toBeVisible();
});
