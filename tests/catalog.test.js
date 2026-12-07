import assert from "node:assert/strict";
import test from "node:test";
import { chooseMain, formatProjectHash, parseLocationHash, parseManifest } from "../src/catalog.js";
import { needsRows } from "../src/views/needs.js";

test("parseManifest keeps well-formed rows and drops the rest", () => {
  const rows = parseManifest({
    boards: [
      { id: "quarry", name: "Quarry", src: "data/sample.json" },
      { id: "bad id", name: "No", src: "x.json" },
      { id: "lumen", src: "data/lumen.json" },
      { id: "quarry", name: "Again", src: "other.json" },
      { name: "missing" },
    ],
  });
  assert.deepEqual(rows, [
    { id: "quarry", name: "Quarry", src: "data/sample.json" },
    { id: "lumen", name: "lumen", src: "data/lumen.json" },
  ]);
  assert.deepEqual(parseManifest(null), []);
  assert.deepEqual(parseManifest({ boards: "nope" }), []);
});

test("parseManifest keeps a safe color and drops a bad one", () => {
  const rows = parseManifest({
    boards: [
      { id: "quarry", name: "Quarry", color: "#2231DD", src: "data/sample.json" },
      { id: "lumen", name: "Lumen", color: "url(https://evil.example)", src: "data/lumen.json" },
      { id: "notes", name: "Notes", color: "amber", src: "data/lite-example.json" },
    ],
  });
  assert.equal(rows[0].color, "#2231dd");
  assert.equal("color" in rows[1], false);
  assert.equal(rows[2].color, "amber");
});

test("chooseMain prefers a known last project", () => {
  assert.equal(chooseMain(["quarry", "lumen"], "lumen"), "lumen");
  assert.equal(chooseMain(["quarry", "lumen"], "missing"), "quarry");
  assert.equal(chooseMain(["quarry", "lumen"], null), "quarry");
  assert.equal(chooseMain([], "lumen"), null);
});

test("one project keeps the old hash", () => {
  const opts = { multi: false, ids: ["quarry"], mainId: "quarry" };
  const inbox = parseLocationHash("#inbox/PLT-12", opts);
  assert.equal(inbox.redirect, null);
  assert.equal(inbox.view, "inbox");
  assert.equal(inbox.itemId, "PLT-12");
  assert.equal(formatProjectHash({ multi: false, projectId: "quarry", view: "analytics" }), "#analytics");

  const legacy = parseLocationHash("#/p/quarry/settings", opts);
  assert.equal(legacy.view, "settings");
  assert.equal(legacy.redirect, "#settings");

  const empty = parseLocationHash("", opts);
  assert.equal(empty.view, "inbox");
  assert.equal(empty.redirect, null);
});

test("several projects redirect old routes to the main project", () => {
  const opts = { multi: true, ids: ["quarry", "lumen"], mainId: "lumen" };
  const old = parseLocationHash("#inbox/PLT-12?sprint=s-2026-11", opts);
  assert.equal(old.projectId, "lumen");
  assert.equal(old.itemId, "PLT-12");
  assert.equal(old.sprint, "s-2026-11");
  assert.equal(old.redirect, "#/p/lumen/inbox/PLT-12?sprint=s-2026-11");

  const first = parseLocationHash("#overview", { ...opts, mainId: null });
  assert.equal(first.projectId, "quarry");
  assert.equal(first.redirect, "#/p/quarry/overview");

  const direct = parseLocationHash("#/p/lumen/inbox/LUM-2", opts);
  assert.equal(direct.redirect, null);
  assert.equal(direct.projectId, "lumen");
  assert.equal(direct.itemId, "LUM-2");

  const unknown = parseLocationHash("#/p/other/log", opts);
  assert.equal(unknown.projectId, "lumen");
  assert.equal(unknown.view, "log");
  assert.equal(unknown.redirect, "#/p/lumen/log");

  const needs = parseLocationHash("#/p/quarry/needs", { ...opts, mainId: "quarry" });
  assert.equal(needs.view, "needs");
  assert.equal(needs.redirect, null);

  const bare = parseLocationHash("", opts);
  assert.equal(bare.redirect, "#/p/lumen/inbox");
});

test("a canonical hash round-trips", () => {
  const opts = { multi: true, ids: ["quarry", "lumen"], mainId: "quarry" };
  const hash = formatProjectHash({
    multi: true,
    projectId: "quarry",
    view: "inbox",
    itemId: "DAT-7",
    sprint: "s-2026-11",
    lane: "data",
  });
  const parsed = parseLocationHash(hash, opts);
  assert.equal(parsed.redirect, null);
  assert.equal(parsed.itemId, "DAT-7");
  assert.equal(parsed.sprint, "s-2026-11");
  assert.equal(parsed.lane, "data");
});

test("needs you merges open items and tags the project", () => {
  const quarry = {
    id: "quarry",
    name: "Quarry",
    state: {
      currentSprint: "s",
      items: [
        { id: "A", kind: "task", title: "Ask", sprint: "s", status: "todo", needs: "you" },
        { id: "B", kind: "task", title: "Waiting", sprint: "s", status: "todo", needs: "agent" },
        { id: "C", kind: "task", title: "Old", sprint: "old", status: "todo", needs: "you" },
      ],
    },
  };
  const lumen = {
    id: "lumen",
    name: "Lumen",
    state: {
      currentSprint: "s",
      items: [{ id: "LUM-2", kind: "confirm", title: "Publish", sprint: "s", status: "in_progress", needs: "you", package: "p" }],
      packages: [{ id: "p", object: { n: 1 } }],
      questions: [],
      confirmations: [],
      decisions: [],
    },
  };
  const rows = needsRows([lumen, quarry]);
  assert.deepEqual(
    rows.map((row) => [row.projectName, row.item.id]),
    [
      ["Lumen", "LUM-2"],
      ["Quarry", "A"],
    ],
  );
});

test("rigor filters keep encoded characters (A+B, A&B) and decode once", () => {
  const opts = { multi: false, ids: [] };
  assert.equal(parseLocationHash("#inbox?rigor=A%2BB", opts).rigor, "A+B");
  assert.equal(parseLocationHash("#inbox?rigor=A%26B", opts).rigor, "A&B");
  assert.equal(parseLocationHash("#inbox?rigor=A%2520B", opts).rigor, "A%20B");
});
