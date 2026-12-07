import { test, expect } from "@playwright/test";

// A fake Claude Artifact host whose database lives in the test process, so it
// survives a reload (like a real artifact db) while browser storage does not.
async function installDb(context) {
  const docs = new Map();
  await context.exposeFunction("__dbSet", (path, body) => { docs.set(path, { ...(docs.get(path) || {}), ...body }); });
  await context.exposeFunction("__dbList", (coll) =>
    [...docs.entries()].filter(([p]) => p.split("/").slice(0, -1).join("/") === coll).map(([p, b]) => ({ id: p.split("/").at(-1), data: b })),
  );
  await context.addInitScript(() => {
    localStorage.setItem("decision-board:onboarded", "1");
    const db = Object.freeze({
      doc: (p) => ({
        set: async (b) => window.__dbSet(p, b),
        update: async (b) => window.__dbSet(p, b),
      }),
      collection: (p) => ({
        onSnapshot: (next) => {
          window.__dbList(p).then((rows) => next({ docs: rows.map((r) => ({ id: r.id, exists: true, data: () => r.data })) }));
          return () => {};
        },
      }),
    });
    const user = Object.freeze({ id: async () => "viewer-1", can: async () => true });
    window.claude = Object.freeze({ use: async (name) => (name === "db" ? db : name === "user" ? user : null) });
  });
  return docs;
}

test("with db: a mark-done survives a reload with browser storage wiped, and is exported", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const docs = await installDb(context);
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));

  await page.goto("/#/p/quarry/inbox/PLT-18");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toBeVisible();
  await page.locator(".slab-f").getByRole("button", { name: "Mark done" }).click();
  await expect.poll(() => [...docs.keys()].filter((p) => p.startsWith("inbox/quarry/statuses/")).length).toBe(1);
  const doc = [...docs.entries()].find(([p]) => p.startsWith("inbox/quarry/statuses/"))[1];
  expect(doc).toMatchObject({ kind: "statuses", item: "PLT-18", status: "done", projectId: "quarry" });

  // Browser storage gone, as in a Claude Artifact that reloads with nothing saved.
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".app");
  await page.evaluate(() => { location.hash = "#/p/quarry/inbox/PLT-18"; });
  await expect(page.locator(".slab-f").getByRole("button", { name: "Reopen" })).toBeVisible();
  await expect(page.locator(".slab-h .pill.grn")).toHaveText("Done");

  await page.getByRole("button", { name: "Send answers to agent" }).first().click();
  const payload = JSON.parse(await page.evaluate(() => navigator.clipboard.readText()));
  expect(payload.statuses.map((s) => [s.item, s.status])).toEqual([["PLT-18", "done"]]);
  expect(errors).toEqual([]);
});

test("with db: mark done then Undo stays undone after a reload with browser storage wiped", async ({ page, context }) => {
  const docs = await installDb(context);
  await page.goto("/#/p/quarry/inbox/PLT-18");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toBeVisible();
  await page.locator(".slab-f").getByRole("button", { name: "Mark done" }).click();
  await page.locator(".toast-undo").click();
  await expect.poll(() => [...docs.keys()].filter((p) => p.startsWith("inbox/quarry/revocations/")).length).toBe(1);
  await expect(page.locator(".slab-f").getByRole("button", { name: "Mark done" })).toBeVisible();

  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.reload();
  await page.waitForSelector(".app");
  await page.evaluate(() => { location.hash = "#/p/quarry/inbox/PLT-18"; });
  await expect(page.locator("#db-sync-note")).toBeVisible();
  await expect(page.locator(".slab-f").getByRole("button", { name: "Mark done" })).toBeVisible();
  await expect(page.locator(".slab-h .pill.grn")).toHaveCount(0);
});
