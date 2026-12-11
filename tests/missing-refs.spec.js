import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SAMPLE = JSON.parse(readFileSync(new URL("../data/sample.json", import.meta.url), "utf8"));
const base = { lane: "platform", sprint: "s-2026-12", week: 2, due: "2026-12-12", needs: "you", owner: "coordinator", links: [] };
const question = (id, item) => ({ id, item, prompt: "Which size?", options: [{ id: "s", label: "Small" }, { id: "l", label: "Large" }] });
const extra = [
  { ...base, id: "R-1", kind: "decision", title: "Question linked only by back reference", status: "todo" },
  { ...base, id: "R-2", kind: "decision", title: "Question never attached", status: "todo" },
  { ...base, id: "R-3", kind: "confirm", title: "Question never attached", status: "todo" },
  { ...base, id: "R-4", kind: "decision", title: "Two questions name this item", status: "todo" },
];

async function open(page, hash, width = 1280) {
  const board = JSON.parse(JSON.stringify(SAMPLE));
  board.items.push(...extra);
  board.questions.push(question("q-r1", "R-1"), question("q-r4a", "R-4"), question("q-r4b", "R-4"));
  await page.route("**/data/variant.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto("about:blank");
  await page.goto(`/?data=data/variant.json${hash}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

test("a question linked only by question.item shows its options", async ({ page }) => {
  await open(page, "#inbox/R-1");
  await expect(page.getByRole("group", { name: "Which size?" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send answer", exact: true })).toBeVisible();
  await expect(page.locator("[data-missing-ref]")).toHaveCount(0);
});

for (const [id, kind] of [["R-2", "decision"], ["R-4", "decision"], ["R-3", "confirm"]]) {
  test(`${id} says the agent has to attach it and offers no action`, async ({ page }) => {
    await open(page, `#inbox/${id}`);
    const notice = page.locator(`[data-missing-ref="${kind}"]`);
    await expect(notice).toContainText("Nothing to do yet");
    await expect(page.locator(".read-in").getByRole("button", { name: /^(Send answer|Confirm as is|Confirm)$/ })).toHaveCount(0);
  });
}

test("focus mode shows the notice and no confirm action", async ({ page }) => {
  await open(page, "#inbox/R-2");
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 60 && !(await dialog.locator("#focus-title").innerText()).includes("Question never attached"); i++) await page.keyboard.press("j");
  await expect(dialog.locator("[data-missing-ref]")).toContainText("Nothing to do yet");
  await expect(dialog.locator("[data-accept], .optbtn")).toHaveCount(0);
});
