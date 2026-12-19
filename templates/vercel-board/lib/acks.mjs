// Pure helpers for GET /api/acks and the agent scripts.
//
// An agent acks an entry with a reply whose FIRST line is
//   ack <entryId>[ by <who>]
// Any further lines are shown to the viewer as the agent's note (500 characters).
// A message that starts with the entry header, or that the deployment itself wrote, never counts.

import { ID_RE } from "./entries.mjs";

const ACK_LINE = /^ack ([A-Za-z0-9_.~:@+-]{1,120})(?: by (\S.{0,119}))?[ \t]*$/;

/** One message -> { id, at, by, text } or null. */
export function parseAckMessage(message) {
  if (!message || typeof message.text !== "string" || message.deleted) return null;
  const [first, ...rest] = message.text.split("\n");
  const match = ACK_LINE.exec(first.trim());
  if (!match || !ID_RE.test(match[1])) return null;
  const handle = String(message.author?.handle || "");
  if (handle.startsWith("vercel:project:")) return null; // the deployment writes entries, never acks
  const at = typeof message.createdAt === "string" && !Number.isNaN(Date.parse(message.createdAt)) ? message.createdAt : null;
  if (!at) return null;
  const by = (match[2] || message.author?.name || handle || "agent").slice(0, 120);
  return { id: match[1], at, by, text: rest.join("\n").trim().slice(0, 500) };
}

/** Messages -> the body GET /api/acks returns: { <entryId>: { at, by, text } }. The first ack wins. */
export function collectAcks(messages) {
  const out = {};
  for (const message of Array.isArray(messages) ? messages : []) {
    const ack = parseAckMessage(message);
    if (!ack || Object.hasOwn(out, ack.id)) continue;
    out[ack.id] = { at: ack.at, by: ack.by, text: ack.text };
  }
  return out;
}
