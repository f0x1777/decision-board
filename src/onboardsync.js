// Remembers a finished or skipped tour per person in the artifact database
// (claude.ai artifacts), where localStorage and cookies do not survive a
// reload. Elsewhere (`claude.use` missing) every call resolves quickly to
// "unknown" and the browser flags in prefs.js decide.

import { connectArtifactDb, pathSegment } from "./dbsync.js";

const CONNECT_TIMEOUT_MS = 1500;
let connection = null;

/** Per-person preference document: data/users/<uid>/decision-board. */
export function onboardDocPath(uid) {
  return `data/users/${pathSegment(uid)}/decision-board`;
}

function connect(claude) {
  if (!connection) {
    const attempt = connectArtifactDb(claude, { timeoutMs: CONNECT_TIMEOUT_MS })
      .catch(() => null)
      .then((conn) => {
        // A failed or identity-less connection is not remembered, so a later
        // Skip/Done can retry once the host recovers.
        if (!conn?.db || !conn.uid) {
          if (connection === attempt) connection = null;
          return null;
        }
        return conn;
      });
    connection = attempt;
  }
  return connection;
}

/** Test hook: forget the memoised connection. */
export function resetOnboardSync() {
  connection = null;
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
}

/** true when this person already finished or skipped the tour on this artifact. Never throws. */
export async function readRemoteOnboarded(claude = globalThis.window?.claude) {
  // One deadline covers connection setup and the document read together.
  const lookup = (async () => {
    const conn = await connect(claude);
    if (!conn?.db || !conn.uid) return false;
    const snap = await conn.db.doc(onboardDocPath(conn.uid)).get();
    const data = typeof snap?.data === "function" ? snap.data() : snap?.data ?? null;
    return data?.onboarded === true;
  })().catch(() => false);
  return (await withTimeout(lookup, CONNECT_TIMEOUT_MS)) === true;
}

/** Records the finished or skipped tour for this person. Never throws. */
export async function writeRemoteOnboarded(claude = globalThis.window?.claude, now = () => new Date().toISOString()) {
  const conn = await connect(claude);
  if (!conn?.db || !conn.uid) return false;
  try {
    await conn.db.doc(onboardDocPath(conn.uid)).set({ onboarded: true, at: now() });
    return true;
  } catch {
    return false;
  }
}
