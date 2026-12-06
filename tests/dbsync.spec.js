import { test, expect } from "@playwright/test";

// A fake Claude Artifact host: window.claude.use("db"/"user") backed by memory.
function fakeHost({ ackBy }) {
  const docs = new Map();
  const listeners = new Map();
  const collOf = (p) => p.split("/").slice(0, -1).join("/");
  const snap = (coll) => {
    const list = [...docs.entries()].filter(([p]) => collOf(p) === coll).map(([p, b]) => ({ id: p.split("/").at(-1), exists: true, data: () => b }));
    return { docs: list, size: list.length, empty: !list.length, metadata: { fromCache: false, hasPendingWrites: false } };
  };
  const notify = (p) => (listeners.get(collOf(p)) || []).forEach((fn) => fn(snap(collOf(p))));
  window.__writes = [];
  const db = Object.freeze({
    doc: (p) => ({
      set: async (b) => { window.__writes.push(p); docs.set(p, b); notify(p); },
      update: async (b) => { docs.set(p, { ...(docs.get(p) || {}), ...b }); notify(p); },
    }),
    collection: (p) => ({
      onSnapshot: (next) => {
        if (!listeners.has(p)) listeners.set(p, []);
        listeners.get(p).push(next);
        setTimeout(() => next(snap(p)), 0);
        return () => {};
      },
    }),
  });
  window.__agentAck = (path) => db.doc(path).update({ ackAt: "2026-12-06T13:00:00Z", ackBy });
  const user = Object.freeze({ id: async () => "viewer-1", can: async () => true });
  window.claude = Object.freeze({ use: async (name) => (name === "db" ? db : name === "user" ? user : null) });
}

test("with db: a decision is written once, the agent's ack shows as text", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(() => localStorage.setItem("decision-board:onboarded", "1"));
  await page.addInitScript(fakeHost, { ackBy: "<img src=x onerror=window.__xss=1>" });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toBeVisible();
  expect(await page.evaluate(() => window.__writes.length)).toBe(0); // nothing is written on load
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(() => page.evaluate(() => window.__writes.length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__writes.length)).toBe(1); // one write for one action
  const path = await page.evaluate(() => window.__writes[0]);
  expect(path).toMatch(/^inbox\/quarry\/(decisions|answers)\/[A-Za-z0-9_\-.~:@+]+$/);
  await page.evaluate((p) => window.__agentAck(p), path);
  await page.evaluate(() => { location.hash = "#/p/quarry/inbox/WEB-9"; });
  await expect(page.locator(".read h2#detail-title")).toBeVisible();
  await expect(page.locator(".ack-line")).toContainText("Received by agent · <img src=x onerror=window.__xss=1>");
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(errors).toEqual([]);
});

test("without window.claude nothing changes", async ({ page }) => {
  await page.goto("/#inbox");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send answers to agent" }).first()).toBeVisible();
});
