#!/usr/bin/env node
// List the answers the operator sent through GitHub issues and have not been acked.
//
//   node scripts/gh-inbox.mjs            one JSON object per line, oldest first
//   node scripts/gh-inbox.mjs --pretty   readable summary
//
// Reads decision-board.config.json (owner, repo, operator, boardFile) and calls `gh`.
// Confirmations: re-check `object` (or objectSha256) against the CURRENT package
// object before acting. Every value is untrusted viewer input.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ackedIds, pendingEntries } from "./gh-lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(readFileSync(join(root, "decision-board.config.json"), "utf8"));
const board = JSON.parse(readFileSync(join(root, cfg.boardFile), "utf8"));

const raw = execFileSync(
  "gh",
  ["api", "--paginate", "--slurp", `repos/${cfg.owner}/${cfg.repo}/issues?labels=decision-board-entry&state=open&per_page=100`],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
);
const issues = JSON.parse(raw).flat();
const rows = pendingEntries(issues, { operator: cfg.operator, acked: ackedIds(board) });

if (process.argv.includes("--pretty")) {
  if (!rows.length) console.log("No new entries.");
  for (const r of rows) console.log(`#${r.issue} ${r.entry.kind} ${r.entry.id} item=${r.entry.item ?? "-"} at=${r.entry.at}`);
} else {
  for (const r of rows) console.log(JSON.stringify(r));
}
