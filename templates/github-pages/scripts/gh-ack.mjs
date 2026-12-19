#!/usr/bin/env node
// Ack entries you handled: record them in the board data (project.github.acks),
// comment `decision-board-ack <id>` on the issue and close it once all its entries are acked.
//
//   node scripts/gh-ack.mjs <entryId>... [--by <run id>] [--issue <n>] [--dry-run]
//
// Publish the changed board file afterwards (commit + push), the page shows
// "Received by agent" from the next load.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ID_RE, ackComment, ackedIds, issueDone, parseEntryIssue, withAcks } from "./gh-lib.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args.splice(i, 2)[1] ?? null;
};
const dry = args.includes("--dry-run");
if (dry) args.splice(args.indexOf("--dry-run"), 1);
const by = flag("--by") || process.env.AGENT_RUN || "agent";
const issueArg = flag("--issue");
const ids = args.filter((a) => !a.startsWith("--"));
if (!ids.length || ids.some((id) => !ID_RE.test(id))) {
  console.error("usage: gh-ack.mjs <entryId>... [--by <run id>] [--issue <n>] [--dry-run]");
  process.exit(2);
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cfg = JSON.parse(readFileSync(join(root, "decision-board.config.json"), "utf8"));
const file = join(root, cfg.boardFile);
const board = withAcks(JSON.parse(readFileSync(file, "utf8")), ids, { by, at: new Date().toISOString() });
if (!dry) writeFileSync(file, `${JSON.stringify(board, null, 2)}\n`);

const gh = (...a) => execFileSync("gh", a, { encoding: "utf8" });
const repo = `${cfg.owner}/${cfg.repo}`;
const issues = JSON.parse(gh("api", "--paginate", "--slurp", `repos/${repo}/issues?labels=decision-board-entry&state=open&per_page=100`)).flat();
const acked = ackedIds(board);
for (const issue of issues) {
  if (issue.pull_request || String(issue.user?.login).toLowerCase() !== String(cfg.operator).toLowerCase()) continue;
  if (issueArg && String(issue.number) !== String(issueArg)) continue;
  const here = new Set(parseEntryIssue(issue.body).map((d) => d.id));
  const mine = ids.filter((id) => here.has(id));
  if (!mine.length) continue;
  console.log(`#${issue.number}: ack ${mine.join(", ")}`);
  if (dry) continue;
  gh("issue", "comment", String(issue.number), "--repo", repo, "--body", ackComment(mine, by));
  if (issueDone(issue, acked)) gh("issue", "close", String(issue.number), "--repo", repo);
}
console.log(dry ? "dry run: nothing written" : `board file updated: ${cfg.boardFile} (commit and push it to publish the acks)`);
