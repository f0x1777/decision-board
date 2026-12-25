import { expect, test } from "@playwright/test";

// Visually hidden elements (.sr-only is absolute) must stay inside their own
// scroller. When they escape to <body> the page grows past the app, and
// scrolling to the end moves the whole screen out of view.

for (const view of ["overview", "analytics", "inbox"]) {
  test(`${view}: scrolling to the end keeps the app on screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/?data=data/sample.json#${view}`);
    await page.waitForSelector(".view");

    await page.mouse.move(800, 500);
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 2000);
    await page.evaluate(() => {
      for (const el of document.querySelectorAll(".view, .view .scroll, .list, .read, .side")) el.scrollTop = el.scrollHeight;
      window.scrollTo(0, document.documentElement.scrollHeight);
    });

    const size = await page.evaluate(() => ({ doc: document.documentElement.scrollHeight, win: window.innerHeight, y: window.scrollY }));
    expect(size.doc).toBeLessThanOrEqual(size.win);
    expect(size.y).toBe(0);
    await expect(page.locator(".main .top h1")).toBeInViewport();
    await expect(page.locator(".view")).toBeInViewport();
  });
}
