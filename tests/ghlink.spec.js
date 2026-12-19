import { test, expect } from "@playwright/test";

// A board with project.github and no token: the default channel is a prefilled
// "new issue" link. github.com is a fake behind context.route; nothing leaves the test.
const ENTRY_MARKER = "<!-- decision-board-entry v1 -->";

async function board(page, { mutate = null, noWindowOpen = false } = {}) {
  const opened = [];
  await page.context().route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>new issue</title>" }));
  await page.route("https://api.github.com/**", (route) => {
    opened.push(`API ${route.request().url()}`);
    return route.fulfill({ status: 500, body: "{}" });
  });
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const b = await res.json();
    b.project.github = { owner: "octo-org", repo: "board" };
    if (mutate) mutate(b);
    await route.fulfill({ response: res, json: b });
  });
  if (noWindowOpen) await page.addInitScript(() => (window.open = () => null));
  return opened;
}

const docOf = (url) => {
  const body = new URL(url).searchParams.get("body");
  const m = body.match(/\n(`{3,})json\n([\s\S]*?)\n\1/);
  return JSON.parse(m[2]);
};

async function addNote(page, text) {
  await page.locator("#note-WEB-9").fill(text);
  await page.getByRole("button", { name: "Add note", exact: true }).click();
}

test("saving a note opens a prefilled GitHub issue link in a new tab, with no token and no API call", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const api = await board(page);
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toHaveAttribute("data-transport", "github-link");

  const popup = page.waitForEvent("popup");
  await addNote(page, "left from my phone");
  const tab = await popup;
  const url = tab.url();
  expect(url).toMatch(/^https:\/\/github\.com\/octo-org\/board\/issues\/new\?/);
  const q = new URL(url).searchParams;
  expect(q.get("labels")).toBe("decision-board-entry");
  expect(q.get("body").startsWith(ENTRY_MARKER)).toBe(true);
  const doc = docOf(url);
  expect(doc).toMatchObject({ kind: "notes", item: "WEB-9", text: "left from my phone", projectId: "quarry" });

  // It stays pending until the agent acks it in the board data.
  const banner = page.locator("#delivery-banner");
  await expect(banner).toHaveAttribute("data-channel", "link");
  await expect(page.locator(".read .delivery-row.is-pending")).toContainText("Opened in GitHub — submit it there");
  expect(api).toEqual([]);
  expect(errors).toEqual([]);
});

test("a blocked tab leaves a Send on GitHub link and says Pending: tap Submit on GitHub", async ({ page }) => {
  await board(page, { noWindowOpen: true });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "one");
  const send = page.locator("#delivery-link-send");
  await expect(send).toHaveText("Send all pending (1) on GitHub");
  await expect(send).toHaveAttribute("href", /^https:\/\/github\.com\/octo-org\/board\/issues\/new\?/);
  await expect(page.locator(".read .delivery-row.is-pending")).toContainText("Pending: tap Submit on GitHub");
  await expect(page.getByRole("button", { name: "Use a token instead" }).first()).toBeVisible();
  await expect(page.locator("#delivery-export")).toBeVisible();
});

test("Send all pending opens one issue holding every pending entry", async ({ page }) => {
  await board(page, { noWindowOpen: true });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "first");
  await addNote(page, "second");
  await expect(page.locator("#delivery-banner")).toHaveAttribute("data-pending", "2");
  const send = page.locator("#delivery-link-send");
  await expect(send).toHaveText("Send all pending (2) on GitHub");
  await expect(page.locator("#delivery-banner")).toHaveAttribute("data-links", "1");
  const popup = page.waitForEvent("popup");
  await send.click();
  const url = (await popup).url();
  const body = new URL(url).searchParams.get("body");
  expect(body.split(ENTRY_MARKER).length - 1).toBe(2);
  expect(new URL(url).searchParams.get("title")).toBe("Decision board: 2 entries");
  await expect(page.locator(".read .delivery-row.is-pending").first()).toContainText("Opened in GitHub — submit it there");
});

test("the agent's ack in the board data turns pending into Sent", async ({ page }) => {
  await board(page, { noWindowOpen: true });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await addNote(page, "please read");
  const doc = docOf(await page.locator("#delivery-link-send").getAttribute("href"));

  await page.unroute("**/data/sample.json");
  await page.route("**/data/sample.json", async (route) => {
    const res = await route.fetch();
    const b = await res.json();
    b.project.github = { owner: "octo-org", repo: "board", acks: [{ entry: doc.id, at: "2026-12-19T13:00:00Z", by: "run-1" }] };
    await route.fulfill({ response: res, json: b });
  });
  await page.reload();
  await page.waitForSelector(".app");
  await expect(page.locator("#delivery-banner")).toHaveCount(0);
  await expect(page.locator(".read .delivery-row.is-sent")).toContainText("Sent");
});

test("a big confirmation goes compact: object replaced by its sha256, link under 8 KB", async ({ page }) => {
  await board(page, {
    noWindowOpen: true,
    mutate: (b) => {
      const pkg = b.packages.find((p) => p.id === "pkg-plt-12");
      pkg.object.files = Array.from({ length: 500 }, (_, i) => ({ path: `src/module-${i}.js`, hash: `h${i}`.repeat(8) }));
    },
  });
  await page.goto("/#/p/quarry/inbox/PLT-12");
  await page.waitForSelector(".app");
  await page.getByRole("button", { name: "Confirm as is" }).click();
  const sure = page.getByRole("button", { name: "Confirm — can't be undone?" });
  if (await sure.count()) await sure.click();
  const send = page.locator("#delivery-link-send");
  await expect(send).toBeVisible();
  const href = await send.getAttribute("href");
  expect(href.length).toBeLessThanOrEqual(7000);
  const doc = docOf(href);
  expect(doc).toMatchObject({ kind: "confirmations", item: "PLT-12", compact: true });
  expect(doc.object).toBeUndefined();
  expect(doc.objectSha256).toMatch(/^[0-9a-f]{64}$/);
});
