import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const DEMO = JSON.parse(readFileSync(new URL("../data/home-demo.json", import.meta.url), "utf8"));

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

// H-2 in progress, H-3 done, H-4 in review, H-5 blocked (all needs: agent in the demo), H-1 is the operator's todo.
const waits = (b) => {
  const by = (id) => b.items.find((i) => i.id === id);
  by("H-5").waitingOn = { kind: "third", note: "the vendor has to open the export API" };
  by("H-2").waitingOn = { kind: "card", ref: "H-5" };
  by("H-4").waitingOn = { kind: "pr", ref: "https://example.com/pull/41", note: "review requested" };
};

test("the Waiting tab is named Waiting and groups items by who they wait on", async ({ page }) => {
  await open(page, { hash: "#inbox?tab=waiting", mutate: waits });
  await expect(page.locator("nav[aria-label='Inbox filter'] a[aria-current='true']")).toHaveText(/^Waiting/);
  await expect(page.getByText("Waiting on agent")).toHaveCount(0);
  for (const [section, id] of [["wait-third", "H-5"], ["wait-card", "H-2"], ["wait-pr", "H-4"]]) {
    await expect(page.locator(`[data-section='${section}'] .item[data-id='${id}']`)).toHaveCount(1);
  }
  await expect(page.getByRole("button", { name: /Waiting on a third party/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Waiting on another card/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Waiting on a pull request/ })).toBeVisible();
});

test("a board without waitingOn groups by status and never says 'waiting on agent'", async ({ page }) => {
  await open(page, { hash: "#inbox?tab=waiting", mutate: (b) => { b.items.find((i) => i.id === "H-4").status = "todo"; } });
  await expect(page.getByText("Waiting on agent")).toHaveCount(0);
  await expect(page.locator("[data-section='wait-unspecified'] .item[data-id='H-5']")).toHaveCount(1);
  await expect(page.locator("[data-section='wait-agent'] .item[data-id='H-2']")).toHaveCount(1);
  await expect(page.locator("[data-section='wait-queued'] .item[data-id='H-4']")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Blocked, no reason given/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Not started/ })).toBeVisible();
});

test("the reading pane says what the item waits on, with a card link and a safe external link", async ({ page }) => {
  await open(page, { hash: "#inbox/H-2?tab=waiting", mutate: waits });
  const line = page.locator("[data-waiting-on]");
  await expect(line).toContainText("Waiting on:");
  await expect(line).toContainText("Waiting on another card");
  await expect(line.locator("a[data-dep='H-5']")).toBeVisible();
  await expect(page.locator("aside.props [data-prop='waiting-on']")).toContainText("Waiting on another card");

  await page.goto("/?data=data/variant.json#inbox/H-4?tab=waiting");
  await page.waitForSelector("[data-waiting-on]");
  const link = page.locator("[data-waiting-on] a");
  await expect(link).toHaveAttribute("href", "https://example.com/pull/41");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(page.locator("[data-waiting-on]")).toContainText("review requested");
});

test("a javascript: ref is shown as text, never as a link", async ({ page }) => {
  await open(page, {
    hash: "#inbox/H-5?tab=waiting",
    mutate: (b) => { b.items.find((i) => i.id === "H-5").waitingOn = { kind: "pr", ref: "javascript:alert(1)" }; },
  });
  await expect(page.locator("[data-waiting-on]")).toContainText("javascript:alert(1)");
  await expect(page.locator("[data-waiting-on] a")).toHaveCount(0);
});

test("with project.locale es the groups read Espera a …", async ({ page }) => {
  await open(page, { hash: "#inbox?tab=waiting", mutate: (b) => { b.project.locale = "es"; waits(b); } });
  await expect(page.getByRole("button", { name: /Espera a un tercero/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Espera a otra tarjeta/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Espera a un PR/ })).toBeVisible();
});

test("the home attention card shows what a blocked item waits on", async ({ page }) => {
  await open(page, {
    mutate: (b) => {
      const it = b.items.find((i) => i.id === "H-1");
      it.status = "blocked";
      it.waitingOn = { kind: "operator" };
    },
  });
  await expect(page.locator("[data-home-section='attention']")).toContainText("Waiting on you");
});
