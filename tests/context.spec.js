import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const SAMPLE = readFileSync(new URL("../data/sample.json", import.meta.url), "utf8");

const context = (graphic) => ({
  why: "Two teams want the same window. <b>not markup</b>",
  options: { A: "The first team goes now." },
  ifNoAnswer: "Both wait for the next window.",
  graphic,
});
const GRAPHICS = {
  "WEB-9": { kind: "parts", title: "Where the time goes", note: "Example numbers.", rows: [{ label: "Building", value: 12000 }, { label: "Waiting", value: 4000 }] },
  "DAT-11": { kind: "steps", title: "Where it stands", steps: [{ label: "Draft written", state: "done" }, { label: "Choosing", state: "now" }, { label: "Release", state: "todo" }] },
};

async function open(page, { hash, width = 1400, locale } = {}) {
  const board = JSON.parse(SAMPLE);
  if (locale) board.project.locale = locale;
  for (const q of board.questions) if (GRAPHICS[q.item]) q.context = context(GRAPHICS[q.item]);
  await page.route("**/data/context.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/?data=data/context.json${hash}`);
  await page.waitForSelector(".app");
}

test("closed by default, and the choice stays while moving between cards", async ({ page }) => {
  await open(page, { hash: "#inbox/WEB-9" });
  const block = page.locator(".read details.ctx");
  await expect(block).not.toHaveAttribute("open", "");
  await block.getByText("More context").click();
  await expect(block).toContainText("Why you are being asked");
  await expect(block).toContainText("<b>not markup</b>");
  await expect(block).toContainText("Building: 12,000 (75%)");
  await expect(block).toContainText("The first team goes now.");
  await expect(block).toContainText("Both wait for the next window.");
  await page.locator(".list [data-id='DAT-11']").click();
  await expect(page.locator(".read h2")).toBeVisible();
  await expect(block).toHaveAttribute("open", "");
  await expect(block.locator("li.now")).toContainText("Choosing");
  await page.screenshot({ path: test.info().outputPath("steps.png") });
  await page.locator(".list [data-id='WEB-9']").click();
  await page.screenshot({ path: test.info().outputPath("parts.png") });
});

test("without a context only what the card does not show is derived", async ({ page }) => {
  await open(page, { hash: "#inbox/PLT-12" });
  const block = page.locator(".read details.ctx");
  await block.getByText("More context").click();
  await expect(block).toContainText("About this");
  await expect(block).not.toContainText("Why you are being asked");
  // The reading pane already prints the package: it is not repeated here.
  await expect(block).not.toContainText("How to revert");
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog.locator("details.ctx")).toContainText("How to revert");
});

test("focus view shows the block and Enter on it opens instead of answering", async ({ page }) => {
  await open(page, { hash: "#inbox/WEB-9" });
  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  const summary = dialog.locator("details.ctx summary");
  // Skip to the first card that has a written context.
  for (let i = 0; i < 8 && !(await dialog.getByText("Why you are being asked").count()); i++) await page.keyboard.press("j");
  const title = await dialog.locator("#focus-title").innerText();
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(dialog.locator("details.ctx")).toHaveAttribute("open", "");
  await expect(dialog.locator("#focus-title")).toHaveText(title);
});

test("phone width, Spanish: translated, board-locale numbers, no overflow", async ({ page }) => {
  await open(page, { hash: "#inbox/WEB-9", width: 390, locale: "es" });
  const block = page.locator(".read details.ctx");
  await block.getByText("Más contexto").click();
  await expect(block).toContainText("Por qué te lo pregunto");
  await expect(block).toContainText("12.000");
  const over = await page.evaluate(() => [...document.querySelectorAll(".ctx, .ctx *:not(.sr-only)")].filter((e) => e.getBoundingClientRect().right > 390.5).length);
  expect(over).toBe(0);
  await page.screenshot({ path: test.info().outputPath("phone.png"), fullPage: true });
});
