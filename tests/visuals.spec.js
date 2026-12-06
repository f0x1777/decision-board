import { expect, test } from "@playwright/test";

const CASES = [
  { id: "DAT-9", type: "diagram", mark: "svg.diagram" },
  { id: "WEB-9", type: "bar", mark: "svg.bar-svg" },
  { id: "PLT-10", type: "line", mark: "svg.plot" },
  { id: "DAT-11", type: "compare", mark: "table.visual-table" },
];

async function openItem(page, id, theme, width) {
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));
  await page.addInitScript((next) => {
    try {
      localStorage.setItem("decision-board:theme", next);
    } catch {
      /* private mode */
    }
  }, theme);
  await page.emulateMedia({ colorScheme: theme });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/#inbox/${id}`);
  await page.waitForSelector(".app");
  await page.waitForFunction(
    () => !document.querySelector(".main")?.textContent?.includes("Loading the board"),
    { timeout: 10000 },
  );
  return consoleErrors;
}

for (const theme of ["light", "dark"]) {
  for (const width of [375, 1280]) {
    for (const item of CASES) {
      test(`${item.type} renders at ${width}px in ${theme}`, async ({ page }) => {
        const consoleErrors = await openItem(page, item.id, theme, width);
        const figure = page.locator(`[data-visual="${item.type}"]`).first();
        await expect(figure).toBeVisible();
        await expect(figure.locator(item.mark).first()).toBeVisible();
        await expect(figure.locator("summary")).toHaveText("Show as text");
        const label = await figure.getAttribute("aria-label");
        expect(label && label.length).toBeGreaterThan(8);
        await figure.locator("summary").click();
        const body = await figure.locator(".visual-as-text p").innerText();
        expect(body.length).toBeGreaterThan(8);
        expect(body.startsWith(label.replace(/…$/, "").slice(0, 48))).toBe(true);

        const themeAttr = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
        expect(themeAttr).toBe(theme);

        const overflow = await page.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          view: window.innerWidth,
        }));
        expect(overflow.doc, `page overflow ${overflow.doc} > ${overflow.view}`).toBeLessThanOrEqual(overflow.view + 1);

        if (item.type === "diagram" && width === 375) {
          const scroll = await figure.locator(".visual-scroll").evaluate((el) => ({
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          }));
          expect(scroll.scrollWidth).toBeGreaterThan(scroll.clientWidth);
        }

        expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
      });
    }
  }
}

test("diagram shows the import path and its kinds", async ({ page }) => {
  await openItem(page, "DAT-9", "light", 1280);
  const figure = page.locator('[data-visual="diagram"]');
  for (const id of ["web", "api", "queue", "worker", "db", "lang"]) {
    await expect(figure.locator(`[data-id="${id}"]`)).toHaveCount(1);
  }
  await expect(figure.locator('[data-kind="external"]')).toHaveCount(1);
  await expect(figure.locator('[data-kind="queue"]')).toHaveCount(1);
  await expect(figure.locator('[data-kind="db"]')).toHaveCount(1);
  await expect(figure.locator("path.edge")).toHaveCount(5);
});

test("an option and a recorded decision render their own visuals", async ({ page }) => {
  await openItem(page, "DOC-4", "dark", 375);
  await expect(page.locator('[data-visual-slot="option"] [data-visual="bar"]')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(overflow).toBe(true);

  await page.goto("/#inbox/DAT-5");
  await page.waitForSelector('[data-visual-slot="decision"] [data-visual="bar"]');
  await expect(page.locator(".recorded-visuals")).toContainText("Keep the 0.9 export");
});

test("mermaid is a copyable code block when rendering is off", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => localStorage.setItem("decision-board:mermaid", "off"));
  await openItem(page, "DOC-3", "light", 1280);
  const block = page.locator(".mermaid-fallback");
  await expect(block).toBeVisible();
  await expect(block.locator("svg")).toHaveCount(0);
  await expect(block.locator(".mermaid-src").first()).toContainText("flowchart LR");
  await expect(block).toContainText("shown as text");
  await block.getByRole("button", { name: "Copy diagram source" }).click();
  await expect(block.getByRole("button", { name: "Copy diagram source" })).toHaveText("Copied");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("flowchart LR");
});

test("mermaid stays text when the CDN is blocked", async ({ page }) => {
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  await page.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem("decision-board:onboarded", "1");
    localStorage.setItem("decision-board:mermaid", "on");
    localStorage.setItem("decision-board:theme", "light");
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  const requested = page.waitForRequest((req) => req.url().includes("mermaid@12.4.1"), { timeout: 4000 });
  await page.goto("/#inbox/DOC-3");
  await requested;
  await page.waitForSelector(".mermaid-src");
  await page.waitForTimeout(300);
  const block = page.locator(".mermaid-fallback");
  await expect(block.locator("svg")).toHaveCount(0);
  await expect(block.locator(".mermaid-src").first()).toContainText("flowchart LR");
  await expect(block).toContainText("shown as text");
  await expect(block).not.toContainText("Couldn't");
  await page.setViewportSize({ width: 375, height: 900 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  expect(overflow).toBe(true);
  expect(pageErrors).toEqual([]);
  const own = consoleErrors.filter((line) => !/Failed to load resource|net::ERR|cdn\.jsdelivr|Content Security Policy/i.test(line));
  expect(own, own.join("\n")).toEqual([]);
});

test("a bad spec and hostile text stay text", async ({ page }) => {
  await page.goto("/");
  await page.waitForSelector(".app");
  const result = await page.evaluate(async () => {
    const { renderVisual } = await import("/src/visuals.js");
    const bad = renderVisual({ type: "diagram", title: "Broken", direction: "UP", nodes: [{ id: "a", label: "A" }], edges: [] });
    const hostile = renderVisual({
      type: "bar",
      title: "<img src=x onerror=alert(1)>",
      series: [{ label: "<script>alert(1)</script>", value: 3 }],
    });
    document.body.append(bad, hostile);
    return {
      bad: bad.textContent,
      scripts: hostile.querySelectorAll("script").length,
      images: hostile.querySelectorAll("img").length,
      title: hostile.querySelector(".visual-title")?.textContent || "",
    };
  });
  expect(result.bad).toContain("Couldn't draw this visual");
  expect(result.bad).toContain("LR or TB");
  expect(result.scripts).toBe(0);
  expect(result.images).toBe(0);
  expect(result.title).toContain("<img");
  expect(result.title).toContain("onerror");
});

test("focus mode and the hover card draw the item visual", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("decision-board:mermaid", "off"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#inbox/WEB-9");
  await page.waitForSelector(".read [data-visual='bar']");
  const row = page.locator("a.item[aria-current='true']");
  await row.hover();
  const card = page.locator(".hover-card");
  await expect(card).toBeVisible({ timeout: 1500 });
  await expect(card.locator("[data-visual-slot='hover'] [data-visual='bar']")).toBeVisible();
  await expect(card.locator(".hover-title")).toHaveJSProperty("childElementCount", 0);

  await page.keyboard.press("f");
  const dialog = page.getByRole("dialog", { name: "Focus" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 24; i += 1) {
    const title = await dialog.locator("#focus-title").innerText();
    if (title.includes("CSV importer")) break;
    await page.keyboard.press("j");
  }
  await expect(dialog.locator("#focus-title")).toContainText("CSV importer");
  await expect(dialog.locator("[data-visual-slot='item'] [data-visual='compare']")).toBeVisible();
});
