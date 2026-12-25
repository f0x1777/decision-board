// The lane table is one component on Overview and Analytics.
import { expect, test } from "@playwright/test";
import { analyticsBoard } from "./fixtures/analytics-board.js";

async function open(page, { hash = "/#analytics", width = 1280, board = analyticsBoard() } = {}) {
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.route("**/boards.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ boards: [{ id: "acme", name: "Acme", src: "data/a.json" }] }) }));
  await page.route("**/data/a.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(board) }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto(hash);
  await page.waitForSelector(".lt");
  return errors;
}

const lanes = (page) => page.locator(".lt tbody .lt-row");
const column = (page, col) => page.locator(`.lt tbody .lt-row [data-col='${col}'] .lt-v`).allTextContents();
const header = (page, col) => page.locator(`.lt thead th[data-col='${col}']`);
const value = (text) => (text === "–" ? 0 : parseInt(text, 10));
const sorted = (list, dir) => list.every((v, i) => !i || (dir === "desc" ? list[i - 1] >= v : list[i - 1] <= v));

for (const hash of ["/#analytics", "/#overview"]) {
  test(`${hash}: every header sorts both ways, with the total last`, async ({ page }) => {
    const errors = await open(page, { hash });
    await expect(header(page, "left")).toHaveAttribute("aria-sort", "descending");
    for (const col of ["done", "left", "blocked", "pct"]) {
      for (const dir of ["desc", "asc"]) {
        await header(page, col).locator("button").click();
        await expect(header(page, col)).toHaveAttribute("aria-sort", dir === "asc" ? "ascending" : "descending");
        const values = (await column(page, col)).slice(0, -1).map(value); // the empty lane is last
        expect(sorted(values, dir), `${col} ${dir}: ${values}`).toBe(true);
        await expect(lanes(page).last()).toContainText("Observability");
        await expect(page.locator(".lt tfoot tr").last()).toContainText("All groups");
      }
    }
    for (const dir of ["asc", "desc"]) {
      await header(page, "name").locator("button").click();
      const names = (await page.locator(".lt tbody .lt-name").allTextContents()).slice(0, -1);
      const want = [...names].sort((a, b) => a.localeCompare(b));
      expect(names).toEqual(dir === "asc" ? want : want.reverse());
    }
    expect(errors).toEqual([]);
  });
}

test("rows with the same value keep the board's order", async ({ page }) => {
  await open(page);
  await header(page, "blocked").locator("button").click();
  const zero = await lanes(page).evaluateAll((els) => els.filter((el) => el.querySelector("[data-col='blocked'] .lt-v").textContent === "–").map((el) => Number(el.dataset.lane.slice(1))));
  expect(zero.slice(0, -1)).toEqual([...zero.slice(0, -1)].sort((a, b) => a - b));
});

test("the choice is kept across a reload and shared with Overview, by keyboard", async ({ page }) => {
  await open(page);
  await header(page, "pct").locator("button").focus();
  await page.keyboard.press("Enter");
  await expect(header(page, "pct").locator("button")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(header(page, "pct")).toHaveAttribute("aria-sort", "ascending");
  await page.reload();
  await expect(header(page, "pct")).toHaveAttribute("aria-sort", "ascending");
  await page.goto("/#overview");
  await expect(header(page, "pct")).toHaveAttribute("aria-sort", "ascending");
});

test("a row opens its tasks and the moved ones from the keyboard, with no plan line under the name", async ({ page }) => {
  await open(page, { hash: "/#overview" });
  const row = page.locator(".lt-row[data-lane='g3']");
  await expect(row).not.toContainText(/Plan \d/);
  const button = row.locator(".lt-name");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(button).toHaveAttribute("aria-expanded", "true");
  const panel = page.locator(`#${await button.getAttribute("aria-controls")}`);
  await expect(panel.locator("[data-plan-lane='g3']")).toBeVisible();
  await expect(panel.locator(".gt-items li", { hasText: "Moved to January" })).toHaveCount(4);
});

test("on a phone there is one Sort by select instead of headers", async ({ page }) => {
  await open(page, { width: 390 });
  await expect(page.locator(".lt thead")).toBeHidden();
  await page.getByLabel("Sort by").selectOption("name:asc");
  await expect(page.locator(".lt tbody .lt-name").first()).toHaveText("Accessibility and localisation");
});

test("the review colour is painted on Overview too", async ({ page }) => {
  for (const hash of ["/#overview", "/#analytics"]) {
    await open(page, { hash });
    const colour = await page.locator(".lt i.st-review").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(colour, hash).not.toBe("rgba(0, 0, 0, 0)");
  }
});

for (const width of [1280, 390]) {
  test(`at ${width}px every status count of a lane is a link to its list`, async ({ page }) => {
    await open(page, { width });
    const links = page.locator(".lt tbody .lt-row a.count");
    const shown = await links.evaluateAll((els) => els.filter((el) => el.offsetParent).map((el) => ({ href: el.getAttribute("href"), n: Number(el.textContent.match(/\d+/)[0]) })));
    const tabs = new Set(shown.map((l) => new URLSearchParams(l.href.split("?")[1]).get("tab")));
    for (const tab of ["done", "work", "blocked", "review", "progress", "todo"]) expect([...tabs], tab).toContain(tab);
    for (const link of shown) {
      await page.evaluate((href) => (location.hash = href), link.href);
      await expect(page.locator(".list a.item"), link.href).toHaveCount(link.n);
    }
  });
}
