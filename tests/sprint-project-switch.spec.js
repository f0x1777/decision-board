import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

async function ready(page) {
  await page.waitForSelector(".app");
  await page.waitForFunction(() => !document.querySelector(".main")?.textContent?.includes("Loading the board"));
}

/** Quarry with a planned January sprint, as a coordinator would publish it. */
async function withJanuary(page) {
  const sample = JSON.parse(fs.readFileSync(path.resolve("data/sample.json"), "utf8"));
  sample.sprints.push({ id: "s-2027-01", name: "January sprint", start: "2027-01-01", length: "month", offDays: [], weeks: [] });
  await page.route("**/data/sample.json", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(sample) }));
}

async function exportText(page) {
  await page.getByRole("button", { name: "Send answers to agent" }).first().click();
  const copied = page.getByText("Answers copied").first();
  const dialog = page.getByRole("dialog", { name: "Send answers to agent" });
  await expect(copied.or(dialog)).toBeVisible();
  return (await copied.isVisible())
    ? page.evaluate(() => navigator.clipboard.readText())
    : page.getByRole("textbox", { name: "Answers for the agent" }).inputValue();
}

test("the header switcher shows past, current and planned sprints and every view follows the choice", async ({ page }) => {
  await withJanuary(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/overview");
  await ready(page);
  const sw = page.locator(".top [data-sprint-switch]");
  await expect(sw.locator("a")).toHaveText(["November sprint", "December sprint", /^January sprint\s*planned$/, "All (1 more)"]);
  await expect(sw.locator("a[aria-current='true']")).toHaveText("December sprint");
  await expect(page.locator("[data-sprint-banner]")).toHaveCount(0);

  await sw.getByRole("link", { name: "November sprint" }).click();
  await expect(page).toHaveURL(/sprint=s-2026-11/);
  await expect(page.locator("[data-sprint-banner='past']")).toContainText("Viewing a past sprint");
  await expect(page.locator(".sprintcard b")).toHaveText("November sprint");

  // The choice is in the address: other views keep it, and a view without its own banner gets the shell's.
  await page.locator("nav a.nav", { hasText: "Inbox" }).click();
  await expect(page).toHaveURL(/inbox\?sprint=s-2026-11/);
  await expect(page.locator("[data-sprint-banner='past']")).toBeVisible();
  await page.locator("nav a.nav", { hasText: "Log" }).click();
  await expect(page.locator("[data-sprint-banner='past']")).toHaveCount(1);

  // Sidebar steps walk the sprints in date order.
  await page.locator("[data-sprint-step='next']").click();
  await expect(page.locator(".sprintcard b")).toHaveText("December sprint");
  await page.locator("[data-sprint-step='next']").click();
  await expect(page.locator("[data-sprint-banner='planned']")).toContainText("Viewing a planned sprint");
  await expect(page.locator("[data-sprint-banner='planned']")).toContainText("agents still write to December sprint");
  await page.getByRole("link", { name: "Back to December sprint" }).click();
  await expect(page.locator("[data-sprint-banner]")).toHaveCount(0);
});

test("Sprint settings requests next month's sprint through the answers export", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/settings");
  await ready(page);
  const form = page.locator("form[data-next-sprint='request']");
  await expect(form.getByLabel("Name")).toHaveValue("January 2027");
  await expect(form.getByLabel("Id")).toHaveValue("s-2027-01");
  await expect(form.getByLabel("Starts")).toHaveValue("2027-01-01");
  await form.getByLabel("Note for the coordinator").fill("Carry over the release work");
  await form.getByRole("button", { name: "Request this sprint" }).click();
  const row = page.locator("[data-requests] [data-request]");
  await expect(row).toContainText("Sprint January 2027");
  await expect(row).toContainText("Waiting for the coordinator");
  // The board data is untouched: the sprint is not in the switcher until the coordinator adds it.
  await expect(page.locator(".top [data-sprint-switch] a", { hasText: "January" })).toHaveCount(0);
  const text = await exportText(page);
  const payload = JSON.parse(text);
  expect(payload.requests).toHaveLength(1);
  expect(payload.requests[0]).toMatchObject({ type: "sprint", sprint: { id: "s-2027-01", name: "January 2027", start: "2027-01-01", length: "month" }, text: "Carry over the release work" });
});

test("a planned sprint replaces the request form with a link to it", async ({ page }) => {
  await withJanuary(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/settings");
  await ready(page);
  await expect(page.locator("form[data-next-sprint]")).toHaveCount(0);
  await expect(page.locator("[data-next-sprint='planned']")).toContainText("January sprint is already planned");
});

test("Add project explains what the coordinator provides and sends a request", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await ready(page);
  await page.locator("[data-proj-switch='side']").click();
  await page.locator("#proj-pop [data-proj-add]").click();
  await expect(page).toHaveURL(/#\/p\/quarry\/settings/);
  await expect(page.locator("#np-name")).toBeFocused();
  await expect(page.locator("[data-projects]")).toContainText("Quarry");
  await expect(page.locator("[data-projects]")).toContainText("Lumen");
  await expect(page.locator(".set-lead", { hasText: "boards.json" })).toBeVisible();
  await page.locator("#np-name").fill("Salud Pública");
  await expect(page.locator("#np-id")).toHaveValue("salud-publica");
  await page.getByRole("button", { name: "Request project" }).click();
  await expect(page.locator("[data-requests]")).toContainText("Project Salud Pública");
  const payload = JSON.parse(await exportText(page));
  expect(payload.requests[0]).toMatchObject({ type: "project", project: { id: "salud-publica", name: "Salud Pública" } });
});

test("each project keeps its own sprint in view and filters", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/#/p/quarry/inbox?sprint=s-2026-11&lane=data");
  await ready(page);
  await page.locator("[data-proj-switch='side']").click();
  await page.locator("#proj-pop button.proj-row", { hasText: "Lumen" }).click();
  await expect(page).toHaveURL(/#\/p\/lumen\/overview$/);
  await expect(page.locator("[data-sprint-banner]")).toHaveCount(0);
  await page.locator("[data-proj-switch='side']").click();
  await page.locator("#proj-pop button.proj-row", { hasText: "Quarry" }).click();
  await expect(page).toHaveURL(/#\/p\/quarry\/overview\?sprint=s-2026-11&lane=data/);
  await expect(page.locator("[data-sprint-banner='past']")).toBeVisible();
});

test("the single-file bundle switches sprints and lists its embedded projects without fetching", async ({ page }) => {
  const fileUrl = pathToFileURL(path.resolve("decision-board.html")).href;
  const requests = [];
  page.on("request", (req) => requests.push(req.url()));
  await page.addInitScript(() => localStorage.setItem("decision-board:onboarded", "1"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${fileUrl}#/p/quarry/overview`);
  await ready(page);
  await page.locator(".top [data-sprint-switch]").getByRole("link", { name: "November sprint" }).click();
  await expect(page.locator("[data-sprint-banner='past']")).toBeVisible();
  await page.locator(".sprintcard a.nav", { hasText: "Sprint settings" }).click();
  await expect(page.locator(".set-lead", { hasText: "one file with the boards inside" })).toBeVisible();
  await expect(page.locator("[data-projects] li")).toHaveCount(2);
  expect(requests.filter((url) => !url.startsWith(fileUrl.split("#")[0]) && !url.startsWith("data:"))).toEqual([]);
});

test("request drafts stay with their project", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/settings");
  await ready(page);
  const quarryStart = await page.locator("#ns-start").inputValue();
  await page.locator("#ns-note").fill("only for Quarry");
  await page.locator("#np-name").fill("Quarry child");
  await page.goto("/#/p/lumen/settings");
  await expect(page.locator("#ns-note")).toHaveValue("");
  await expect(page.locator("#np-name")).toHaveValue("");
  expect(await page.locator("#ns-start").inputValue()).not.toBe(quarryStart);
  await page.goto("/#/p/quarry/settings");
  await expect(page.locator("#ns-note")).toHaveValue("only for Quarry");
});

test("opening a project from the Projects list keeps its saved view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/lumen/inbox?lane=app");
  await ready(page);
  await page.goto("/#/p/quarry/settings");
  await page.locator("[data-projects] li", { hasText: "Lumen" }).getByRole("link").click();
  await expect(page).toHaveURL(/#\/p\/lumen\/overview\?lane=app$/);
});

test("an item link from a past sprint opens read-only even when the address names the current sprint", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/inbox/PLT-4?sprint=s-2026-12");
  await ready(page);
  await expect(page.locator("#detail-title")).toBeVisible();
  await expect(page.locator("[data-sprint-banner='past']")).toBeVisible();
  for (const select of await page.locator("[data-fk='status-PLT-4']").all()) await expect(select).toBeDisabled();
  await expect(page.locator("[data-fk='status-PLT-4']").first()).toBeVisible();
});

test("the sidebar says Planned for a planned sprint", async ({ page }) => {
  await withJanuary(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/#/p/quarry/overview?sprint=s-2027-01");
  await ready(page);
  await expect(page.locator(".sprintcard .row.sub")).toContainText("Planned");
  await expect(page.locator(".sprintcard .row.sub")).not.toContainText("Closed");
});
