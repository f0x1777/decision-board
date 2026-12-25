import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { comparisons, item, questions } from "./fixtures/compare-board.js";

const file = (name) => new URL(`./fixtures/compare/${name}`, import.meta.url);

async function open(page, width, extra = [], patch = () => {}) {
  const errors = [];
  page.on("console", (msg) => msg.type() === "error" && errors.push(msg.text()));
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/data/sample.json", async (route) => {
    const board = await (await route.fetch()).json();
    board.items.unshift({ ...item, comparisons: [...comparisons, ...extra] });
    board.questions.push(...structuredClone(questions));
    patch(board.items[0], board.questions);
    await route.fulfill({ json: board });
  });
  await page.context().route("**/compare/*.{html,png}", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    route.fulfill({ body: readFileSync(file(name)), contentType: name.endsWith(".png") ? "image/png" : "text/html" });
  });
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/#inbox/WEB-90");
  await expect(page.locator(".read .cmp")).toBeVisible();
  return errors;
}

const pair = (page, id) => page.locator(`.read [data-cmp-pair="${id}"]`);

for (const width of [375, 1280]) {
  test(`the three kinds render at ${width}px`, async ({ page }) => {
    const errors = await open(page, width);
    await expect(pair(page, "hero-copy").locator("del").first()).toContainText("Loose leaf");
    await expect(pair(page, "hero-copy").locator("ins").first()).toContainText("Fresh");

    const sides = pair(page, "hero-copy").locator("[data-cmp-side]");
    const [a, b] = [await sides.nth(0).boundingBox(), await sides.nth(1).boundingBox()];
    if (width === 375) expect(b.y).toBeGreaterThan(a.y + a.height - 1);
    else expect(b.x).toBeGreaterThan(a.x);

    for (const img of await pair(page, "home-shot").locator("img").all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
      const ratio = await img.evaluate((el) => el.clientWidth / el.clientHeight / (el.naturalWidth / el.naturalHeight));
      expect(ratio).toBeCloseTo(1, 1);
    }

    // The sandboxed frames really load: the board's CSP does not block them.
    const frames = pair(page, "home-live").locator("iframe");
    await expect(frames).toHaveCount(2);
    for (const frame of await frames.all()) {
      await expect(frame).toHaveAttribute("sandbox", "");
      await frame.scrollIntoViewIfNeeded();
    }
    await expect(pair(page, "home-live").frameLocator("iframe").nth(1).locator("h1")).toHaveText("Fresh tea, picked this season");

    await expect(pair(page, "gift-note").locator("[data-cmp-badge]")).toHaveText("New");
    const overflow = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(overflow[0]).toBeLessThanOrEqual(overflow[1] + 1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test(`text, image and preview controls work at ${width}px`, async ({ page }) => {
    await open(page, width);
    const text = pair(page, "hero-copy");
    await text.getByRole("button", { name: "Clean text" }).click();
    await expect(text.locator("del, ins")).toHaveCount(0);

    const shot = pair(page, "home-shot");
    await shot.getByRole("button", { name: "Desktop", exact: true }).click();
    await shot.getByRole("button", { name: "Overlay", exact: true }).click();
    const range = shot.getByRole("slider");
    await range.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(range).toHaveValue("52");
    await expect(shot.locator(".cmp-stage")).toHaveAttribute("style", /--split: ?52%/);
    const box = await range.boundingBox();
    await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2);
    expect(Number(await range.inputValue())).toBeGreaterThan(80);
    await shot.getByRole("button", { name: "Mobile", exact: true }).click();
    await expect(shot.locator("img").first()).toHaveAttribute("src", /mobile/);

    await shot.getByRole("button", { name: "Side by side" }).click();
    await shot.locator(".cmp-shot").first().click();
    await expect(page.locator("dialog.cmp-full img")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog.cmp-full")).toHaveCount(0);
    await expect(shot).toBeVisible();

    const live = pair(page, "home-live");
    await live.getByRole("button", { name: "Mobile", exact: true }).click();
    await expect(live.locator("iframe").first()).toHaveAttribute("width", "390");
    const [tab] = await Promise.all([page.waitForEvent("popup"), live.getByRole("button", { name: "Open in a new tab" }).nth(1).click()]);
    await expect(tab.locator("iframe")).toHaveAttribute("sandbox", "");
    await expect(tab.frameLocator("iframe").locator("h1")).toHaveText("Fresh tea, picked this season");
  });
}

test("answering next to the pairs counts them and keeps the item open until all are decided", async ({ page }) => {
  await open(page, 1280);
  const count = page.locator(".read [data-cmp-count]");
  await expect(count).toHaveText("0 of 3 decided");
  // One card per question, each next to the first pair that asks it, and none repeated below.
  await expect(page.locator('.read [data-question="q-web-90"]')).toHaveCount(1);
  await expect(pair(page, "home-shot")).toContainText("Decided together with “Hero headline and lead”.");

  const first = pair(page, "hero-copy");
  await first.getByRole("radio", { name: /Ship the proposed/ }).check();
  await first.getByRole("button", { name: "Send answer" }).click();
  await expect(count).toHaveText("2 of 3 decided");
  await expect(page.locator("#detail-title")).toHaveText(item.title);

  await pair(page, "home-live").getByRole("button", { name: "Send answer" }).click();
  await page.goto("/#inbox/WEB-90");
  await expect(count).toHaveText("3 of 3 decided");
});

test("an invalid pair shows its reason and the card survives", async ({ page }) => {
  await open(page, 1280, [{ ...comparisons[2], id: "bad", title: "Checkout", proposed: { src: "../secret.html" } }]);
  await expect(page.locator(".read [data-cmp-invalid]")).toContainText("must be a relative path under compare/");
  await expect(pair(page, "hero-copy")).toBeVisible();
});

test("focus mode cannot accept over an answer already given", async ({ page }) => {
  await open(page, 1280, [], (shown, all) => {
    shown.recommendation = { option: "A" };
    all.find((q) => q.id === "q-web-90").answer = { choice: "B", at: "2026-12-02T10:00:00.000Z" };
  });
  await page.keyboard.press("f");
  const card = page.locator(".focus-card");
  for (let i = 0; i < 30 && !(await card.getByText(item.title).count()); i += 1) await page.keyboard.press("s");
  await expect(card.locator(".prompt")).toHaveText("Is the new page layout approved?");
  await page.keyboard.press("a");
  await page.keyboard.press("Enter");
  const stored = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith("decision-board:overlay")).flatMap(([, v]) => JSON.parse(v).answers || []));
  expect(stored).toEqual([]);
});

test("without item.question the linked questions are answerable and nothing is reported missing", async ({ page }) => {
  await open(page, 1280, [], (shown) => delete shown.question);
  await expect(page.locator(".read [data-question]")).toHaveCount(2);
  await expect(page.locator(".read")).not.toContainText("has to attach");
  await page.keyboard.press("f");
  const card = page.locator(".focus-card");
  for (let i = 0; i < 30 && !(await card.getByText(item.title).count()); i += 1) await page.keyboard.press("s");
  await expect(card.locator(".prompt")).toHaveText("Which hero should ship?");
});
