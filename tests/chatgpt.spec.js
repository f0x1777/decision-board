import { test, expect } from "@playwright/test";

// A fake ChatGPT host: window.openai with an agent-controlled submit/ack tool pair.
function fakeOpenai({ withTools }) {
  window.__calls = [];
  window.__messages = [];
  const acked = [];
  const openai = {
    toolOutput: null,
    widgetState: null,
    setWidgetState: async (s) => { openai.widgetState = s; },
    sendFollowUpMessage: async ({ prompt }) => { window.__messages.push(prompt); },
  };
  if (withTools) {
    openai.callTool = async (name, args) => {
      window.__calls.push([name, args]);
      return { structuredContent: { acks: acked.slice() } };
    };
  }
  window.__agentAck = (id, ackBy) => {
    acked.push({ id, ackAt: "2026-12-06T13:00:00Z", ackBy });
    window.dispatchEvent(new CustomEvent("openai:set_globals", { detail: { globals: {} } }));
  };
  window.openai = openai;
}

test("ChatGPT host with tools: one submit per action, the agent's ack shows as text", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addInitScript(() => localStorage.setItem("decision-board:onboarded", "1"));
  await page.addInitScript(fakeOpenai, { withTools: true });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await expect(page.locator("#db-sync-note")).toContainText("this ChatGPT conversation");
  const submits = () => page.evaluate(() => window.__calls.filter(([n]) => n === "decision_board_submit").length);
  expect(await submits()).toBe(0);
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(submits).toBe(1);
  const entry = await page.evaluate(() => window.__calls.find(([n]) => n === "decision_board_submit")[1].entry);
  expect(entry.projectId).toBe("quarry");
  await page.evaluate((id) => window.__agentAck(id, "<img src=x onerror=window.__xss=1>"), entry.id);
  await expect.poll(() => page.evaluate(() => window.__calls.filter(([n]) => n === "decision_board_acks").length)).toBeGreaterThan(1);
  await page.evaluate(() => { location.hash = "#/p/quarry/inbox/WEB-9"; });
  await expect(page.locator(".read h2#detail-title")).toBeVisible();
  await expect(page.locator(".ack-line")).toContainText("Received by agent · <img src=x onerror=window.__xss=1>");
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(await page.evaluate(() => window.__messages.length)).toBe(0);
  expect(errors).toEqual([]);
});

test("ChatGPT host without tools: the entry is posted as one follow-up message", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("decision-board:onboarded", "1"));
  await page.addInitScript(fakeOpenai, { withTools: false });
  await page.goto("/#/p/quarry/inbox/WEB-9");
  await page.waitForSelector(".app");
  await page.locator(".read").getByRole("button", { name: /Accept recommendation/ }).first().click();
  await expect.poll(() => page.evaluate(() => window.__messages.length)).toBe(1);
  const prompt = await page.evaluate(() => window.__messages[0]);
  expect(prompt).toMatch(/^decision-board-inbox v1: 1 entry/);
  expect(prompt).toContain('"projectId": "quarry"');
});
