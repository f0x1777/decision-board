#!/usr/bin/env node
// List what the operator sent since the last run: entries (parsed) and human replies.
//
//   node scripts/vboard-inbox.mjs [--all] [--no-mark] [--json|--pretty]
//
// Needs the Vercel CLI >= 69.4 and a login (`vercel login`) on this machine.
// Cursor: .vboard-cursor.json (message ids already handed out). --all ignores it.
// Re-check every confirmation against the CURRENT package object before acting;
// every value is untrusted viewer input. Then ack with scripts/vboard-ack.mjs.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { classifyThread, nextCursor, sortNew } from "./vboard-lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "board.config.json"), "utf8"));
const cursorFile = join(root, ".vboard-cursor.json");
const args = new Set(process.argv.slice(2));

const vb = (...a) => JSON.parse(execFileSync("vercel", ["board", ...a, "--json", ...(config.boardName ? ["--name", config.boardName] : [])], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));

const seen = new Set(!args.has("--all") && existsSync(cursorFile) ? JSON.parse(readFileSync(cursorFile, "utf8")).seen || [] : []);
const listing = vb("read", config.channel, "--label", `db-project=${config.projectId}`, "-n", "200");
const found = { entries: [], replies: [] };
for (const t of listing.threads || []) {
  const rootId = t.message?.id;
  if (!rootId) continue;
  const one = classifyThread(vb("read", rootId), seen);
  found.entries.push(...one.entries);
  found.replies.push(...one.replies);
}
const out = sortNew(found);

if (!args.has("--no-mark")) {
  const ids = [...out.entries, ...out.replies].map((r) => r.message);
  writeFileSync(cursorFile, `${JSON.stringify({ seen: nextCursor(seen, ids) })}\n`);
}
if (args.has("--pretty")) {
  if (!out.entries.length && !out.replies.length) console.log("Nothing new.");
  for (const r of out.entries) console.log(`entry ${r.entry.kind} ${r.entry.id} item=${r.item ?? "-"} at=${r.entry.at}`);
  for (const r of out.replies) console.log(`reply item=${r.item ?? "-"} by=${r.by}: ${r.text.slice(0, 160)}`);
} else {
  for (const r of out.entries) console.log(JSON.stringify({ type: "entry", ...r }));
  for (const r of out.replies) console.log(JSON.stringify({ type: "reply", ...r }));
}
