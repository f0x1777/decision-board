// Delivery state of what the viewer saved: sent to the agent or only in this browser.
//
// An entry is "sent" when the host channel created it (the store records that in
// `overlay.delivered`) or when the agent already acked it. Everything else is
// "not sent": it exists only in this browser's overlay and in the export.
// Pure functions only; app.js and views/inbox.js draw the result.

/** Entry kinds that carry what the operator tells the agent. */
export const TRACKED_KINDS = ["confirmations", "decisions", "answers", "notes", "attachments"];

/**
 * Every tracked entry in an export with its delivery state.
 * @param exp the store export (exportAnswers)
 * @param delivered overlay.delivered: { entryId: iso }
 * @param acks Map<entryId, {ackAt}> or null
 * @param state resolved board state (questions map an answer to its item)
 * @returns [{ id, kind, itemId, at, deliveredAt, sent }]
 */
export function deliveryEntries(exp, delivered, acks, state) {
  const out = [];
  const marks = delivered && typeof delivered === "object" ? delivered : {};
  const questionItem = new Map();
  for (const q of state?.questions || []) {
    const owner = (state.items || []).find((it) => it.id === q.item || it.question === q.id);
    questionItem.set(q.id, owner?.id || q.item || null);
  }
  for (const kind of TRACKED_KINDS) {
    for (const entry of exp?.[kind] || []) {
      if (!entry || typeof entry.id !== "string") continue;
      const itemId = kind === "answers" ? questionItem.get(entry.question) || null : entry.item || null;
      const ack = acks instanceof Map ? acks.get(entry.id) : null;
      const deliveredAt = (typeof marks[entry.id] === "string" && marks[entry.id]) || (ack && typeof ack.ackAt === "string" ? ack.ackAt : null);
      out.push({ id: entry.id, kind, itemId, at: entry.at || null, deliveredAt, sent: Boolean(deliveredAt) });
    }
  }
  return out;
}

export function pendingEntries(entries) {
  return entries.filter((e) => !e.sent);
}

export function entriesForItem(entries, itemId) {
  return entries.filter((e) => e.itemId === itemId);
}
