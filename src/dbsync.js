// Optional sync of the viewer's answers to the artifact database.
//
// When the page is published as a Claude Artifact that declares the `db` and
// `user` capabilities, every entry that also goes into the answers export is
// written as one document, so the agent reads answers itself instead of
// waiting for a pasted export. Anywhere else (`claude.use` missing, or it
// resolves null) nothing here runs and the export stays the only channel.
//
// Paths: inbox/<projectId>/<kind>/<entryId>, where <kind> is an export key.
// `statuses` entries ({id, item, at, status}) are the viewer's status marks; the
// page also reads them back on load (onStatuses) so they survive empty storage.
// The agent marks an entry handled by merging `ackAt` and `ackBy` into it.

export const SYNC_KINDS = ["confirmations", "answers", "decisions", "notes", "attachments", "revocations", "routingOverrides", "statuses", "requests"];

export const CONNECT_TIMEOUT_MS = 10000;

const SEGMENT_CHARS = /[^A-Za-z0-9_\-.~:@+]/g;

/** One path segment in the db grammar: letters, digits and `_ - . ~ : @ +`, never `.` or `..` alone. */
export function pathSegment(value) {
  let seg = String(value ?? "").replace(SEGMENT_CHARS, "_").slice(0, 120);
  if (!seg || seg === "." || seg === "..") seg = `_${seg}`;
  return seg;
}

export function inboxCollection(projectId, kind) {
  if (!SYNC_KINDS.includes(kind)) throw new Error(`Unknown inbox kind ${kind}`);
  return `inbox/${pathSegment(projectId || "default")}/${kind}`;
}

export function inboxDocPath(projectId, kind, entryId) {
  return `${inboxCollection(projectId, kind)}/${pathSegment(entryId)}`;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

/**
 * The document body for one export entry: the same fields as the export
 * entry plus `kind`, `projectId`, `by` and `writtenAt`. An attachment keeps
 * its metadata only; an inline `data:` URL is dropped (the document limit is
 * 256 KiB and the file stays in the viewer's export).
 */
export function entryDocument(kind, entry, { projectId, by, writtenAt }) {
  if (!SYNC_KINDS.includes(kind)) throw new Error(`Unknown inbox kind ${kind}`);
  const body = clone(entry || {});
  if (kind === "attachments" && typeof body.url === "string" && body.url.startsWith("data:")) {
    delete body.url;
    body.inline = true;
  }
  delete body.ackAt;
  delete body.ackBy;
  return { ...body, kind, projectId: String(projectId || "default"), by: by || null, writtenAt };
}

/** True when a document carries a well-formed acknowledgement. */
export function ackOf(data) {
  if (!data || typeof data !== "object") return null;
  if (typeof data.ackAt !== "string" || Number.isNaN(new Date(data.ackAt).getTime())) return null;
  return { ackAt: data.ackAt, ackBy: typeof data.ackBy === "string" ? data.ackBy.slice(0, 120) : "" };
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ms);
    }),
  ]);
}

/**
 * Ask the host for `db` and `user`. Resolves `{ db, user, uid }` or null.
 * Never throws, never blocks first paint: call it after the board renders.
 */
export async function connectArtifactDb(claude = globalThis.window?.claude, { timeoutMs = CONNECT_TIMEOUT_MS } = {}) {
  if (!claude || typeof claude.use !== "function") return null;
  try {
    const [db, user] = await Promise.all([
      withTimeout(claude.use("db"), timeoutMs).catch(() => null),
      withTimeout(claude.use("user"), timeoutMs).catch(() => null),
    ]);
    if (!db || typeof db.doc !== "function" || typeof db.collection !== "function") return null;
    let uid = null;
    try {
      uid = user && typeof user.id === "function" ? await withTimeout(user.id(), timeoutMs) : null;
    } catch {
      uid = null;
    }
    let canWrite = null;
    try {
      canWrite = user && typeof user.can === "function" ? await withTimeout(user.can("data.write"), timeoutMs) : null;
    } catch {
      canWrite = null;
    }
    return { db, user, uid: typeof uid === "string" ? uid : null, canWrite };
  } catch {
    return null;
  }
}

/**
 * Writer and ack listener for one project.
 * `write(kind, entry)` sets the document once; `markRemoved(kind, entryId)`
 * merges `removedAt`. Writes to the same document run one at a time.
 * `onAcks(fn)` calls fn(Map<entryId, {ackAt, ackBy, kind}>) on every change.
 */
export function createDbSync({ db, uid = null, projectId, now = () => new Date().toISOString() }) {
  const chains = new Map();
  const acks = new Map();
  const perKind = new Map(SYNC_KINDS.map((kind) => [kind, new Map()]));
  let readOnly = false;
  let lastError = null;

  function queue(path, task) {
    const prev = chains.get(path) || Promise.resolve();
    const next = prev.then(task, task);
    chains.set(path, next.catch(() => {}));
    return next;
  }

  async function run(path, task) {
    if (readOnly) return false;
    try {
      await queue(path, task);
      lastError = null;
      return true;
    } catch (err) {
      lastError = err?.code || "unavailable";
      // A well-formed write refused for access: stop writing for this visit.
      if (err?.code === "invalid_argument" || err?.code === "not_granted" || err?.code === "revoked") readOnly = true;
      return false;
    }
  }

  function listKind(kind, fn) {
    const stop = db.collection(inboxCollection(projectId, kind)).onSnapshot(
      (snap) => {
        const list = [];
        for (const doc of snap.docs || []) {
          const data = doc.data?.();
          if (data && typeof data === "object") list.push({ ...data, id: typeof data.id === "string" ? data.id : doc.id });
        }
        fn(list);
      },
      () => {
        /* this listener ended; local entries still work */
      },
    );
    return () => typeof stop === "function" && stop();
  }

  return {
    write(kind, entry) {
      if (!entry || typeof entry.id !== "string") return Promise.resolve(false);
      const path = inboxDocPath(projectId, kind, entry.id);
      const body = entryDocument(kind, entry, { projectId, by: uid, writtenAt: now() });
      return run(path, () => db.doc(path).set(body));
    },

    markRemoved(kind, entryId) {
      const path = inboxDocPath(projectId, kind, entryId);
      return run(path, () => db.doc(path).update({ removedAt: now() }));
    },

    onAcks(fn) {
      const emit = () => {
        acks.clear();
        for (const [kind, map] of perKind) for (const [id, ack] of map) acks.set(id, { ...ack, kind });
        fn(new Map(acks));
      };
      const stops = SYNC_KINDS.map((kind) =>
        db.collection(inboxCollection(projectId, kind)).onSnapshot(
          (snap) => {
            const map = perKind.get(kind);
            map.clear();
            for (const doc of snap.docs || []) {
              const ack = ackOf(doc.data?.());
              if (ack) map.set(doc.id, ack);
            }
            emit();
          },
          () => {
            /* this listener ended; the export still works */
          },
        ),
      );
      return () => stops.forEach((stop) => typeof stop === "function" && stop());
    },

    /**
     * Calls fn(list) with every status document under inbox/<projectId>/statuses
     * on each change. The page re-applies them as an overlay on load, so a mark
     * survives an empty browser storage. Each item is the stored document
     * (id, item, status, at, and ackAt/ackBy when the agent acked it).
     */
    onStatuses(fn) {
      return listKind("statuses", fn);
    },

    /**
     * Same for inbox/<projectId>/revocations: an Undo of a mark must come back
     * with the mark, or a reload with empty storage would restore the mark.
     */
    onRevocations(fn) {
      return listKind("revocations", fn);
    },

    status() {
      return { readOnly, lastError };
    },
  };
}
