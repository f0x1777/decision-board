// Pure helpers for the agent scripts. The scripts call `vercel board ... --json`
// and hand the parsed output here.

import { parseAckMessage } from "../lib/acks.mjs";
import { parseEntryMessage } from "../lib/entries.mjs";

const fromDeployment = (message) => String(message?.author?.handle || "").startsWith("vercel:project:");

/**
 * Sort the messages of one thread into new entries and new human replies.
 * `thread` is `vercel board read <id> --json`: { message, replies }.
 * `seen` is a Set of message ids already handed out.
 */
export function classifyThread(thread, seen = new Set()) {
  const entries = [];
  const replies = [];
  const root = thread?.message;
  const item = root?.labels?.["db-item"] ?? null;
  for (const message of Array.isArray(thread?.replies) ? thread.replies : []) {
    if (!message || typeof message.id !== "string" || seen.has(message.id) || message.deleted) continue;
    if (fromDeployment(message)) {
      const doc = parseEntryMessage(message.text);
      if (doc) entries.push({ thread: root?.id ?? null, item, message: message.id, at: message.createdAt, entry: doc });
      continue;
    }
    if (parseAckMessage(message)) continue; // another agent's ack
    replies.push({ thread: root?.id ?? null, item, message: message.id, at: message.createdAt, by: message.author?.handle ?? null, text: String(message.text || "") });
  }
  return { entries, replies };
}

/** Oldest first, by the entry's own `at`, replies by their time. */
export function sortNew({ entries, replies }) {
  const byAt = (a, b) => String(a.entry?.at ?? a.at).localeCompare(String(b.entry?.at ?? b.at));
  return { entries: [...entries].sort(byAt), replies: [...replies].sort(byAt) };
}

/** Cursor file content: a capped set of message ids. */
export function nextCursor(seen, newIds, cap = 5000) {
  return [...new Set([...seen, ...newIds])].slice(-cap);
}

/** The reply text an ack posts. The first line is what the board reads. */
export function ackText(entryId, { by, note } = {}) {
  const first = `ack ${entryId}${by ? ` by ${String(by).replace(/\s+/g, " ").slice(0, 120)}` : ""}`;
  return note ? `${first}\n${String(note).slice(0, 500)}` : first;
}

/**
 * The root thread id for an entry, from `vercel board read <channel> --text <entryId> --json`.
 * The search matches any message of a thread (the entry reply, not only the root), so take the
 * first thread this board created (it carries the db-project label).
 */
export function rootForEntry(listing) {
  for (const thread of Array.isArray(listing?.threads) ? listing.threads : []) {
    if (thread?.message?.id && thread.message.labels && thread.message.labels["db-project"]) return thread.message.id;
  }
  return null;
}
