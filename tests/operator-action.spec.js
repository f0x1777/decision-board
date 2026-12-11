import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SAMPLE = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
const base = { lane: "platform", sprint: "s-2026-12", week: 2, needs: "you", owner: "you", agent: "build-agent", status: "todo", links: [], askedAt: "2026-12-09T08:20:00Z" };
const extra = [
  { ...base, id: "X-1", kind: "task", title: "Approve the rollout", summary: "Waiting on you", action: { text: "Reply approve in the chat session", how: "reply", where: "in the chat session", copy: "approve rollout 7" }, blocks: ["PLT-18"] },
  { ...base, id: "X-2", kind: "task", title: "Open the report", summary: "s", action: { text: "Read the weekly report", how: "open", url: "https://example.org/report" } },
  { ...base, id: "X-3", kind: "task", title: "No action given", summary: "Something" },
  { ...base, id: "X-4", kind: "task", title: "Unsafe link", summary: "s", action: { text: "Do the thing", how: "open", url: "javascript:alert(1)", copy: "<img src=x onerror=alert(1)>" } },
];
const people = [{ id: "build-agent", name: "build-agent", kind: "agent" }];

async function open(page, hash, width = 1280) {
  const board = JSON.parse(JSON.stringify(SAMPLE));
  board.items.push(...extra);
  board.people.push(...people);
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("a reply task leads with the action, the time asked and Copy", async ({ page }) => {
  await open(page, "#inbox/X-1");
  const card = page.getByLabel("Your task");
  await expect(card.locator(".say b")).toHaveText("Reply approve in the chat session");
  await expect(card.locator(".say span")).toContainText("Asked today 08:20, 2 h ago");
  await expect(card.locator(".say span")).toContainText("No deadline");
  await expect(card.locator("[data-copy-text]")).toHaveText("approve rollout 7");
  await expect(card.getByRole("button", { name: "Copy" })).toHaveClass(/sig/);
  await expect(card.getByRole("button", { name: "Mark done" })).not.toHaveClass(/sig/);
  await expect(card).not.toContainText("Mark it done when it is finished");
  await expect(page.locator(".read-in .blockmark")).toContainText("PLT-18");
});

test("an open task gets an Open button and keeps Mark done primary", async ({ page }) => {
  await open(page, "#inbox/X-2");
  const card = page.getByLabel("Your task");
  await expect(card.getByRole("link", { name: "Open" })).toHaveAttribute("href", "https://example.org/report");
  await expect(card.getByRole("button", { name: "Mark done" })).toHaveClass(/sig/);
});

test("a task without action says the agent did not say what to do", async ({ page }) => {
  await open(page, "#inbox/X-3");
  await expect(page.locator("[data-no-action]")).toContainText("The agent did not say what to do");
  await expect(page.getByLabel("Your task")).not.toContainText("Mark it done when it is finished");
});

test("copy text is inert and an unsafe url is not linked", async ({ page }) => {
  await open(page, "#inbox/X-4");
  const card = page.getByLabel("Your task");
  await expect(card.locator("[data-copy-text]")).toHaveText("<img src=x onerror=alert(1)>");
  await expect(card.locator("img")).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Open" })).toHaveCount(0);
});

test("the note box addresses the agent, not the operator", async ({ page }) => {
  await open(page, "#inbox/X-1");
  await expect(page.locator("textarea[aria-label='Note']")).toHaveAttribute("placeholder", "Leave a note for build-agent…");
});

test("the inbox row shows the action and when it was asked", async ({ page }) => {
  await open(page, "#inbox");
  const row = page.locator('a.item[data-id="X-1"]');
  await expect(row).toContainText("Reply approve in the chat session");
  await expect(row).toContainText("Asked 2 h ago");
});

test("focus mode shows the action and the asked time", async ({ page }) => {
  await open(page, "#inbox/X-1");
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  for (let i = 0; i < 60 && !(await dialog.locator("#focus-title").innerText()).includes("Approve the rollout"); i++) await page.keyboard.press("j");
  await expect(dialog.locator("[data-action-text]")).toHaveText("Reply approve in the chat session");
  await expect(dialog).toContainText("Asked today 08:20, 2 h ago");
  await expect(dialog.getByRole("button", { name: "Mark done" })).not.toHaveClass(/sig/);
});
