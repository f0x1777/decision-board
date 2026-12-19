// Pure helpers for the GitHub Pages agent scripts. No dependencies, no I/O:
// the scripts (gh-inbox.mjs, gh-ack.mjs) call `gh` and hand the results here.

export const ENTRY_MARKER = "<!-- decision-board-entry v1 -->";
export const LINK_LABEL = "decision-board-entry";

/** Every entry document in an issue body (same rules as parseEntryIssue in src/ghlink.js). */
export function parseEntryIssue(body) {
  const docs = [];
  for (const part of String(body || "").split(ENTRY_MARKER).slice(1)) {
    const match = part.match(/\n(`{3,})json\n([\s\S]*?)\n\1/);
    if (!match) continue;
    try {
      const doc = JSON.parse(match[2]);
      if (doc && typeof doc === "object" && !Array.isArray(doc)) docs.push(doc);
    } catch {
      /* not JSON: skip */
    }
  }
  return docs;
}

/** Ids already acked in the board data (project.github.acks). */
export function ackedIds(board) {
  const rows = board?.project?.github?.acks;
  return new Set(Array.isArray(rows) ? rows.filter((r) => r && typeof r.entry === "string").map((r) => r.entry) : []);
}

/**
 * New entries from the issues `gh api` returned. Only issues opened by `operator`
 * count (anyone can open an issue on a public repository); pull requests are
 * skipped; acked ids are skipped; oldest `at` first.
 */
export function pendingEntries(issues, { operator, acked = new Set() }) {
  const out = [];
  const seen = new Set();
  for (const issue of Array.isArray(issues) ? issues : []) {
    if (!issue || issue.pull_request) continue;
    const login = String(issue.user?.login || "").toLowerCase();
    if (!operator || login !== String(operator).toLowerCase()) continue;
    for (const doc of parseEntryIssue(issue.body)) {
      if (typeof doc.id !== "string" || acked.has(doc.id) || seen.has(doc.id)) continue;
      seen.add(doc.id);
      out.push({ issue: issue.number, author: issue.user.login, entry: doc });
    }
  }
  return out.sort((a, b) => String(a.entry.at || "").localeCompare(String(b.entry.at || "")));
}

/** Adds ack rows to a board object (a copy). An id already acked keeps its first row. */
export function withAcks(board, ids, { by, at }) {
  const next = JSON.parse(JSON.stringify(board));
  next.project = next.project || {};
  next.project.github = next.project.github || {};
  const rows = Array.isArray(next.project.github.acks) ? next.project.github.acks : [];
  const have = new Set(rows.map((r) => r.entry));
  for (const id of ids) {
    if (have.has(id)) continue;
    rows.push({ entry: id, at, ...(by ? { by: String(by).slice(0, 120) } : {}) });
  }
  next.project.github.acks = rows;
  next.project.updatedAt = at;
  return next;
}

/** The comment that tells GitHub readers an entry was handled. One line per id. */
export function ackComment(ids, by) {
  return ids.map((id) => `decision-board-ack ${id}${by ? ` by ${by}` : ""}`).join("\n");
}

/** True when every entry of the issue is acked (then the issue can be closed). */
export function issueDone(issue, acked) {
  const docs = parseEntryIssue(issue?.body);
  return docs.length > 0 && docs.every((d) => typeof d.id === "string" && acked.has(d.id));
}

export const ID_RE = /^[A-Za-z0-9_.~:@+-]{1,120}$/;
