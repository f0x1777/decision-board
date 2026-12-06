import { test, expect } from "@playwright/test";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function openItem(page, hash = "/#inbox/DAT-7") {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(hash);
  await page.waitForSelector(".app");
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 },
  );
  return errors;
}

test("agent attachments render as text and safe links", async ({ page }) => {
  const errors = await openItem(page);
  const files = page.locator("section.files");
  await expect(files).toContainText("backfill-plan.pdf");
  await expect(files).toContainText("batch-notes.txt");
  await expect(files.locator("img")).toHaveCount(0);
  const hrefs = await files.locator("a").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  expect(hrefs).toEqual([
    "https://git.example.org/quarry/files/backfill-plan.pdf",
    "https://git.example.org/quarry/files/batch-notes.txt",
  ]);
  await expect(page.locator("a.item[data-id='DAT-7'] .acount")).toContainText("2");
  await expect(page.locator("a[href^='javascript']")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("paste, drop, and the paperclip add files, and the export includes them", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const errors = await openItem(page);
  await page.locator("form.compose input[type=file]").setInputFiles({
    name: "shot.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  const chip = page.locator(".achip", { hasText: "shot.png" });
  await expect(chip).toBeVisible();
  await expect(page.locator("section.files img")).toHaveAttribute("src", /^data:image\/png/);
  await expect(page.locator("section.files a", { hasText: "shot.png" })).toHaveAttribute("href", /^data:image\/png/);

  await page.locator("#note-DAT-7").focus();
  await page.evaluate(() => {
    const bytes = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const file = new File([bytes], "pasted.png", { type: "image/png" });
    const data = new DataTransfer();
    data.items.add(file);
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: data });
    document.querySelector("#note-DAT-7").dispatchEvent(event);
  });
  await expect(page.locator(".achip", { hasText: "pasted.png" })).toBeVisible();

  await page.evaluate(() => {
    const file = new File([new TextEncoder().encode("alpha,beta\n")], "rows.csv", { type: "text/csv" });
    const data = new DataTransfer();
    data.items.add(file);
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: data });
    document.querySelector("form.compose").dispatchEvent(event);
  });
  await expect(page.locator(".achip", { hasText: "rows.csv" })).toBeVisible();

  await page.getByRole("button", { name: "Paste a link" }).click();
  await page.getByLabel("Link to attach").fill("https://git.example.org/quarry/files/note.txt");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.locator(".achip", { hasText: "note.txt" })).toBeVisible();

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("decision-board:overlay:quarry")));
  expect(stored.attachments.map((file) => file.name)).toEqual(["shot.png", "pasted.png", "rows.csv", "note.txt"]);
  expect(stored.attachments[0].url.startsWith("data:image/png")).toBe(true);
  expect(stored.v).toBe(1);

  await page.getByRole("button", { name: "Send answers to agent" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const payload = JSON.parse(copied);
  expect(payload.attachments.map((file) => file.name)).toEqual(["shot.png", "pasted.png", "rows.csv", "note.txt"]);
  expect(payload.attachments[2].url.startsWith("data:text/csv")).toBe(true);
  expect(payload.confirmations).toEqual([]);

  await chip.getByRole("button", { name: "Remove shot.png" }).click();
  await expect(page.locator(".achip", { hasText: "shot.png" })).toHaveCount(0);
  await expect(page.locator("section.files")).toContainText("backfill-plan.pdf");
  expect(errors).toEqual([]);
});

test("caps show an inline message and do not store the file", async ({ page }) => {
  const errors = await openItem(page);
  await page.locator("form.compose input[type=file]").setInputFiles({
    name: "diagram.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
  });
  await expect(page.locator(".attach-msg")).toContainText("SVG");
  await expect(page.locator(".achip")).toHaveCount(0);

  await page.locator("form.compose input[type=file]").setInputFiles({
    name: "big.png",
    mimeType: "image/png",
    buffer: Buffer.alloc(400 * 1024 + 1, 7),
  });
  await expect(page.locator(".attach-msg")).toContainText("400 KB");
  await expect(page.getByLabel("Link to attach")).toBeVisible();
  await page.getByLabel("Link to attach").fill("javascript:alert(1)");
  await page.getByRole("button", { name: "Add link" }).click();
  await expect(page.locator(".attach-msg")).toContainText("http or https");
  await expect(page.locator("a[href^='javascript']")).toHaveCount(0);
  const stored = await page.evaluate(() => localStorage.getItem("decision-board:overlay:quarry"));
  expect(stored == null || !JSON.parse(stored).attachments?.length).toBe(true);
  expect(errors).toEqual([]);
});

test("a closed sprint does not add or remove attachments", async ({ page }) => {
  await openItem(page, "/#inbox/PLT-4?sprint=s-2026-11");
  await expect(page.getByRole("button", { name: "Attach a file" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Paste a link" })).toBeDisabled();
  await page.evaluate(() => {
    const file = new File([new Uint8Array([1, 2, 3])], "late.txt", { type: "text/plain" });
    const data = new DataTransfer();
    data.items.add(file);
    const event = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", { value: data });
    document.querySelector("form.compose").dispatchEvent(event);
  });
  await expect(page.locator(".attach-msg")).toContainText("read-only");
  await expect(page.locator(".achip")).toHaveCount(0);
});

test("attachment controls stay usable in dark mode and with reduced motion", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const errors = await openItem(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const clip = page.getByRole("button", { name: "Attach a file" });
  await expect(clip).toBeVisible();
  const duration = await page.locator("form.compose").evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(duration).toBe("0s");
  await clip.focus();
  await expect(page.locator(".attach-hint")).toBeVisible();
  await expect(page.locator("section.files")).toContainText("backfill-plan.pdf");
  expect(errors).toEqual([]);
});
