// Diff new pending or blocking items and post one webhook. No secret, no post.
// Slack, Discord, Telegram, and ntfy.sh are told apart by the URL host.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function blocksOf(item) {
  return Array.isArray(item?.blocks) && item.blocks.some((entry) => String(entry ?? "").trim());
}

export function interestingItems(board) {
  const out = new Map();
  const items = Array.isArray(board?.items) ? board.items : [];
  for (const item of items) {
    if (!item || typeof item.id !== "string" || item.status === "done" || item.status === "cancelled") continue;
    const blocking = blocksOf(item);
    const pending = item.needs === "you" || (item.kind === "confirm" && item.needs !== "agent");
    if (!pending && !blocking) continue;
    out.set(item.id, {
      id: item.id,
      title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : item.id,
      pending,
      blocking,
    });
  }
  return out;
}

/** Items that are pending or blocking now and were not in the previous file. */
export function newInteresting(before, after) {
  const prev = interestingItems(before);
  const next = interestingItems(after);
  const added = [];
  for (const [id, item] of next) {
    if (!prev.has(id)) added.push(item);
  }
  return added;
}

export function formatNotice(items) {
  const lines = (items || []).map((item) => {
    const bits = [item.pending ? "pending" : "", item.blocking ? "blocking" : ""].filter(Boolean).join(" ");
    return `${item.id} ${bits} - ${item.title}`;
  });
  return ["Decision board", ...lines].join("\n");
}

/** A fetch request, or null when there is nothing to post. */
export function webhookRequest(webhook, text, chatId) {
  const raw = typeof webhook === "string" ? webhook.trim() : "";
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "discord.com" || host.endsWith(".discord.com") || host === "discordapp.com" || host.endsWith(".discordapp.com")) {
    return { url: url.href, init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: String(text).slice(0, 1900) }) } };
  }
  if (host === "hooks.slack.com" || host.endsWith(".slack.com")) {
    return { url: url.href, init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: String(text) }) } };
  }
  if (host === "api.telegram.org") {
    if (!chatId) return null;
    return { url: url.href, init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: String(chatId), text: String(text) }) } };
  }
  if (host === "ntfy.sh" || host.endsWith(".ntfy.sh")) {
    return { url: url.href, init: { method: "POST", headers: { Title: "Decision board", "Content-Type": "text/plain" }, body: String(text) } };
  }
  return { url: url.href, init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: String(text) }) } };
}

function parseBoard(text) {
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
}

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" });
}

function changedBoardFiles() {
  let names = "";
  try {
    names = git(["diff", "--name-only", "HEAD~1", "HEAD", "--", "data", "boards.json"]);
  } catch {
    return [];
  }
  return names
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line === "boards.json" || (line.startsWith("data/") && line.endsWith(".json")));
}

async function main() {
  const webhook = process.env.NOTIFY_WEBHOOK || "";
  if (!webhook.trim()) return;
  const found = [];
  for (const file of changedBoardFiles()) {
    let before = "";
    try {
      before = git(["show", `HEAD~1:${file}`]);
    } catch {
      before = "";
    }
    let after = "";
    try {
      after = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    found.push(...newInteresting(parseBoard(before), parseBoard(after)));
  }
  if (!found.length) return;
  const request = webhookRequest(webhook, formatNotice(found), process.env.TELEGRAM_CHAT_ID || "");
  if (!request) return;
  const response = await fetch(request.url, request.init);
  if (!response.ok) {
    console.error(`Notify webhook returned ${response.status}.`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err?.message || "Notify failed.");
    process.exitCode = 1;
  });
}
