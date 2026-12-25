import { expect, test } from "@playwright/test";

// The shared components no screen exercises yet: the sortable table and the dialog.

async function mount(page, width = 1280) {
  await page.setViewportSize({ width, height: 800 });
  await page.goto("/?data=data/sample.json#inbox");
  await page.waitForSelector(".view");
  await page.evaluate(async () => {
    const ui = await import("/src/ui.js");
    const columns = [
      { id: "name", label: "Name", value: (r) => r.name },
      { id: "left", label: "Left", num: true, value: (r) => r.left },
    ];
    const rows = [{ name: "Beta", left: 2 }, { name: "Alpha", left: 9 }, { name: "Gamma", left: null }];
    const host = document.createElement("div");
    host.id = "host";
    const open = document.createElement("button");
    open.id = "opener";
    open.textContent = "Open";
    open.onclick = () => ui.openDialog({ title: "Title", closeLabel: "Close", body: "Body" });
    host.append(open, ui.sortableTable({ label: "Demo", sortLabel: "Sort by", columns, rows, sort: { id: "left", dir: "desc" } }));
    document.querySelector(".main").replaceChildren(host);
  });
}

const names = (page) => page.locator("#host tbody tr td:first-child").allTextContents();

test("headers sort both ways, keep focus, and put missing values last", async ({ page }) => {
  await mount(page);
  expect(await names(page)).toEqual(["Alpha", "Beta", "Gamma"]);
  const left = page.locator("#host th").nth(1);
  await left.locator("button").press("Enter");
  await expect(left).toHaveAttribute("aria-sort", "ascending");
  await expect(left.locator("button")).toBeFocused();
  expect(await names(page)).toEqual(["Beta", "Alpha", "Gamma"]);
});

test("on a phone one select sorts", async ({ page }) => {
  await mount(page, 390);
  await expect(page.locator("#host thead")).toBeHidden();
  await page.getByLabel("Sort by").selectOption("name:desc");
  expect(await names(page)).toEqual(["Gamma", "Beta", "Alpha"]);
});

test("the dialog holds focus, closes on Escape and gives focus back", async ({ page }) => {
  await mount(page);
  await page.locator("#opener").click();
  const dialog = page.getByRole("dialog", { name: "Title" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.locator(".keys")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#opener")).toBeFocused();
});
