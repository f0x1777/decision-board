#!/usr/bin/env node
// Ack entries you handled: posts `ack <entryId>` in the entry's thread. The board page
// shows "Received by agent" (with your note) on its next poll.
//
//   node scripts/vboard-ack.mjs <entryId>... [--by <run id>] [--note "text"]
//
// Writes as the profile in BOARD_PROFILE (default "agent").

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ID_RE } from "../lib/entries.mjs";
import { ackText, rootForEntry } from "./vboard-lib.mjs";

const args = process.argv.slice(2);
const take = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : (args.splice(i, 2)[1] ?? null);
};
const by = take("--by") || process.env.AGENT_RUN || null;
const note = take("--note");
const ids = args.filter((a) => !a.startsWith("--"));
if (!ids.length || ids.some((id) => !ID_RE.test(id))) {
  console.error('usage: vboard-ack.mjs <entryId>... [--by <run id>] [--note "text"]');
  process.exit(2);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "board.config.json"), "utf8"));
const name = config.boardName ? ["--name", config.boardName] : [];
const profile = ["--as", process.env.BOARD_PROFILE || "agent"];
let failed = 0;
for (const id of ids) {
  const listing = JSON.parse(execFileSync("vercel", ["board", "read", config.channel, "--text", id, "--json", ...name], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
  const thread = rootForEntry(listing);
  if (!thread) {
    console.error(`no thread holds entry ${id}`);
    failed += 1;
    continue;
  }
  execFileSync("vercel", ["board", "reply", thread, "--file", "-", ...profile, ...name], { input: ackText(id, { by, note }), stdio: ["pipe", "inherit", "inherit"] });
  console.log(`acked ${id}`);
}
process.exit(failed ? 1 : 0);
