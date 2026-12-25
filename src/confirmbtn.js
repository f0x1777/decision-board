import { getLocale, t } from "./i18n.js";
// One-action exact confirmation. A card that carries `confirm: { pkg, object }` gets a "Confirmar" button:
// the first press arms it ("Reconfirmar"), the second press sends. The entry is a `confirmations` document
// posted to the same-origin API; the agent that reads the channel checks `confirmedPkg` and the hash of
// `confirmedObject` against the package before it acts. No token, no copy and paste.

export const CONFIRM_PKG = /^[A-Za-z0-9._-]{1,120}$/;
export const CONFIRM_OBJECT_MAX = 6000;
export const ARM_MS = 4000;
export const ART = "America/Argentina/Buenos_Aires";

/** item.confirm -> { pkg, object } or null. Anything malformed is ignored: no button, no half confirmation. */
export function confirmOf(item) {
  const c = item?.confirm;
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  if (typeof c.pkg !== "string" || !CONFIRM_PKG.test(c.pkg)) return null;
  if (typeof c.object !== "string" || !c.object.trim() || c.object.length > CONFIRM_OBJECT_MAX) return null;
  return { pkg: c.pkg, object: c.object };
}

/** The exact phrase the agent side matches. */
export const confirmText = (pkg) => `Confirmo tal cual ${pkg}`;

/** sha256 hex of the UTF-8 object text. */
export async function sha256Hex(text, subtle = globalThis.crypto?.subtle) {
  if (!subtle) throw new Error(t("s.confirmbtn.thisBrowserCannotHashThe"));
  const buf = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The `confirmations` document. `item` routes it to the card's thread; extra fields travel inside the entry JSON. */
export async function confirmDocument(item, { id, at, projectId, writtenAt = at, subtle } = {}) {
  const c = confirmOf(item);
  if (!c) throw new Error(`${item?.id} has no confirmation to send`);
  return {
    id,
    item: item.id,
    at,
    text: confirmText(c.pkg),
    confirmedPkg: c.pkg,
    confirmedObject: c.object,
    confirmedObjectSha256: await sha256Hex(c.object, subtle),
    kind: "confirmations",
    projectId: String(projectId || "default"),
    by: null,
    writtenAt,
  };
}

/** POST the document to <base>/entries. Resolves { ok: true } or { ok: false, error } and never throws. */
export async function sendConfirmation(base, doc, fetchImpl = (...a) => globalThis.fetch(...a)) {
  try {
    const res = await fetchImpl(`${base}/entries`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(doc),
    });
    if (res && res.ok) return { ok: true };
    if (res?.status === 405) return { ok: false, wrongHost: true, error: "HTTP 405" };
    let detail = "";
    try {
      detail = (await res.json())?.error || "";
    } catch {
      /* no body */
    }
    return { ok: false, error: `HTTP ${res?.status ?? "?"}${detail ? `: ${String(detail).slice(0, 120)}` : ""}` };
  } catch (e) {
    return { ok: false, error: e && e.message ? String(e.message).slice(0, 120) : "network error" };
  }
}

/** "15:42" in Buenos Aires. */
export function artClock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", { timeZone: ART, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}

/** Deadline text -> epoch ms for sorting. Understands `due` (YYYY-MM-DD) and "dd/mm HH:MMZ"; null otherwise. */
export function deadlineMs(item, now = new Date()) {
  const raw = typeof item?.deadline === "string" ? item.deadline : "";
  const m = /(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2})Z?)?/.exec(raw);
  if (m) {
    const t = Date.UTC(now.getUTCFullYear(), Number(m[2]) - 1, Number(m[1]), Number(m[3] || 23), Number(m[4] || 59));
    if (!Number.isNaN(t)) return t;
  }
  if (typeof item?.due === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.due)) return Date.parse(`${item.due}T23:59:00Z`);
  return null;
}

/**
 * The deadline as the operator reads it: a day as "10 dic", a timed one in the board's time zone (Buenos Aires
 * when the board declares none), free text as written.
 */
export function deadlineText(item, now = new Date(), tz = ART) {
  const ms = deadlineMs(item, now);
  const raw = typeof item?.deadline === "string" ? item.deadline : "";
  const day = (at, zone) => new Intl.DateTimeFormat(getLocale() === "es" ? "es" : "en-US", { timeZone: zone, day: "numeric", month: "short" }).format(new Date(at)).replace(/\.$/, "");
  if (ms != null && /\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}Z?/.test(raw)) {
    const opts = { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
    const clock = new Intl.DateTimeFormat("es-AR", opts).format(new Date(ms));
    // Intl would say GMT-3 for Buenos Aires.
    const zone = tz === ART ? "ART" : new Intl.DateTimeFormat("en-US", { ...opts, timeZoneName: "short" }).formatToParts(new Date(ms)).find((p) => p.type === "timeZoneName").value;
    return `${day(ms, tz)} ${clock} ${zone}`;
  }
  return raw || (item?.due ? day(`${item.due}T12:00:00Z`, "UTC") : "");
}

/** Open operator cards (needs=you), soonest deadline first; no deadline last. */
export function paraVos(items, now = new Date()) {
  return (items || [])
    .filter((it) => it && it.needs === "you" && it.status !== "done" && it.status !== "cancelled")
    .sort((a, b) => (deadlineMs(a, now) ?? Infinity) - (deadlineMs(b, now) ?? Infinity) || String(a.askedAt || "").localeCompare(String(b.askedAt || "")) || a.id.localeCompare(b.id));
}

/** Answered cards: the answer is newer than the ask and the operator no longer owes anything. Newest answer first. */
export function respondidos(items) {
  return (items || [])
    .filter((it) => it && it.needs !== "you" && it.lastAnswer?.at && (!it.askedAt || it.lastAnswer.at > it.askedAt))
    .sort((a, b) => b.lastAnswer.at.localeCompare(a.lastAnswer.at));
}
