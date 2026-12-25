// Transport seam: how the viewer's entries reach the agent without a paste.
//
// Every adapter carries the same entry (dbsync.js entryDocument: the export
// entry plus kind, projectId, by, writtenAt) and the same ack shape
// ({ackAt, ackBy}). The export button works in every host; an adapter only
// adds a second channel.
//
// Order (first adapter whose detect() is true and whose connect() succeeds):
//   same-origin-api  board project.api {base}: the serving backend takes the entries (sameorigin.js)
//   artifact-db  window.claude.use present (Claude Artifact with `db`)
//   chatgpt      window.openai present (ChatGPT app component)
//   github       board project.github {owner, repo} and a token in this browser (power users)
//   github-link  board project.github {owner, repo}: a prefilled "new issue" link, no token
//   export-only  nothing else: the export button is the only channel
//
// The local inbox (localinbox.js, scripts/inbox-server.mjs) is not in this
// list: it is a fallback that app.js chains after whichever adapter connected,
// so an entry the host channel fails to write still reaches the agent.

import { t } from "./i18n.js";
import { connectArtifactDb, createDbSync } from "./dbsync.js";
import { chatgptAdapter } from "./chatgpt.js";
import { githubAdapter } from "./github.js";
import { githubLinkAdapter } from "./ghlink.js";
import { sameOriginAdapter } from "./sameorigin.js";

export const TRANSPORT_ORDER = ["same-origin-api", "artifact-db", "chatgpt", "github", "github-link", "export-only"];

/**
 * Adapter contract:
 *   name: one of TRANSPORT_ORDER
 *   detect(env) -> boolean, synchronous and side-effect free
 *   connect(env) -> Promise<null | { note, forProject(project) -> sync | null }>
 * A sync is { write(kind, entry), markRemoved(kind, entryId), onAcks(fn), status() },
 * the same surface as dbsync.js createDbSync. write() never throws.
 */
export const artifactDbAdapter = {
  name: "artifact-db",
  detect(env) {
    return Boolean(env?.win?.claude && typeof env.win.claude.use === "function");
  },
  async connect(env) {
    const conn = await connectArtifactDb(env.win.claude, env.options || {});
    if (!conn || conn.canWrite === false) return null;
    return {
      note: t("s.transport.thisArtifactSDatabase"),
      forProject: (project) => createDbSync({ db: conn.db, uid: conn.uid, projectId: project?.id }),
    };
  },
};

export const ADAPTERS = [sameOriginAdapter, artifactDbAdapter, chatgptAdapter, githubAdapter, githubLinkAdapter];

/** The name of the first adapter that applies to this environment, or "export-only". */
export function detectTransport(env = {}, adapters = ADAPTERS) {
  for (const name of TRANSPORT_ORDER) {
    const adapter = adapters.find((a) => a.name === name);
    if (adapter && safeDetect(adapter, env)) return name;
  }
  return "export-only";
}

function safeDetect(adapter, env) {
  try {
    return Boolean(adapter.detect(env));
  } catch {
    return false;
  }
}

/**
 * Connect the first adapter that detects and connects, in TRANSPORT_ORDER.
 * Resolves { name, note, forProject } or null (export-only). Never throws.
 */
export async function connectTransport(env = {}, adapters = ADAPTERS) {
  for (const name of TRANSPORT_ORDER) {
    const adapter = adapters.find((a) => a.name === name);
    if (!adapter || !safeDetect(adapter, env)) continue;
    try {
      const conn = await adapter.connect(env);
      if (conn && typeof conn.forProject === "function") return { name, note: conn.note || name, forProject: conn.forProject };
    } catch {
      /* try the next host channel; the export still works */
    }
  }
  return null;
}
