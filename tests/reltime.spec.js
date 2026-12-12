import { expect, test } from "@playwright/test";

const T0 = new Date("2030-06-01T12:00:00Z");

async function ready(page) {
  await page.waitForSelector(".side");
}

for (const [locale, first, later, label] of [
  ["en", "5 min ago", "15 min ago", "Updated"],
  ["es", "hace 5 min", "hace 15 min", "Actualizado"],
]) {
  test(`the header shows the publish time relative (${locale}), with a tooltip, and ticks on`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.clock.install({ time: T0 });
    await page.route("**/data/rel.json", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          project: { id: "notes", name: "Notes", locale, updatedAt: new Date(T0.getTime() - 5 * 60000).toISOString() },
          items: [{ id: "N-1", title: "Still here" }],
        }),
      }),
    );
    await page.goto("/?data=data/rel.json#inbox");
    await ready(page);
    const line = page.locator(".side small.updated");
    await expect(line).toContainText(label);
    const time = line.locator("time[data-rel]");
    await expect(time).toHaveText(first);
    await expect(time).toHaveAttribute("title", /2030/);
    await page.clock.fastForward(10 * 60000);
    await expect(time).toHaveText(later);
  });
}

test("with a frozen board clock an action after it reads just now, and the log keeps the exact time visible", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.route("**/data/rel.json", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        project: { id: "notes", name: "Notes", asOf: "2030-06-01T12:00:00Z", timezone: "UTC" },
        people: [{ id: "bot", name: "Bot", kind: "agent" }],
        items: [{ id: "N-1", title: "Still here" }],
        activity: [{ at: "2030-06-03T12:00:00Z", actor: "bot", item: "N-1", text: "did a thing" }],
      }),
    }),
  );
  await page.goto("/?data=data/rel.json#log");
  await page.waitForSelector(".app");
  const row = page.locator("li.au").first();
  await expect(row.locator("time[data-rel]")).toHaveText("just now");
  await expect(row).not.toContainText("in 2 days");
  // The exact time stays visible on a phone: the clock on the row and the date with its year on the day heading.
  await expect(row.locator(".au-time")).toHaveText("12:00");
  await expect(page.locator(".au-day h3").first()).toContainText("2030");
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide).toBeLessThanOrEqual(1);
});
