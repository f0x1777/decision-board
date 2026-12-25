// What the operator is asked to do, and when they were asked.
// Pure helpers shared by the views, the lite validator and scripts/check-refs.mjs.

import { t, getLocale } from "./i18n.js";
import { questionFor, safeUrl, turn } from "./model.js";

export const ACTION_HOW = ["reply", "run", "open", "do"];
export const ACTION_TEXT_MAX = 200;

/** The item's `action`, cleaned for rendering. Null when it has no usable text or `how`. */
export function actionOf(item) {
  const raw = item?.action;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const text = typeof raw.text === "string" ? raw.text.trim().slice(0, ACTION_TEXT_MAX) : "";
  if (!text || !ACTION_HOW.includes(raw.how)) return null;
  const str = (v) => (typeof v === "string" && v.trim() ? v : null);
  return {
    text,
    how: raw.how,
    where: str(raw.where)?.trim() || null,
    copy: str(raw.copy),
    url: raw.url ? safeUrl(raw.url) : null,
    minutes: Number.isInteger(raw.minutes) && raw.minutes > 0 ? raw.minutes : null,
  };
}

/** A reply that has to happen somewhere else: the board cannot take it, so Mark done is not the main action. */
export const replyOnly = (action) => Boolean(action && action.how === "reply" && action.where);

function dayKey(d, tz) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  }
}

/** { stamp: "today 16:32", rel: "2 h ago" } in the board's time zone, or null when `iso` is missing or invalid. */
export function askedInfo(iso, now, tz = "UTC") {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const zone = tz || "UTC";
  const opts = (o) => {
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone: zone, ...o });
    } catch {
      return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o });
    }
  };
  const time = opts({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  const today = dayKey(now, zone);
  const day = dayKey(d, zone);
  const yesterday = dayKey(new Date(now.getTime() - 86400000), zone);
  const word = day === today ? t("time.today") : day === yesterday ? t("time.yesterday") : new Intl.DateTimeFormat(getLocale() === "es" ? "es" : "en-US", { timeZone: opts({}).resolvedOptions().timeZone, month: "short", day: "numeric" }).format(d);
  const s = Math.max(0, (now.getTime() - d.getTime()) / 1000);
  const rel = s < 60 ? t("time.justNow") : s < 3600 ? t("time.minAgo", { n: Math.floor(s / 60) }) : s < 86400 ? t("time.hAgo", { n: Math.floor(s / 3600) }) : t("time.dAgo", { n: Math.floor(s / 86400) });
  return { stamp: `${word} ${time}`, rel };
}

/** When the operator was asked: the item's `askedAt`, else its question's `askedAt`. Null when neither is a time. */
export function askedAtOf(item, state) {
  for (const v of [item?.askedAt, item?.kind === "decision" ? questionFor(item, state || {})?.askedAt : null]) {
    if (typeof v === "string" && !Number.isNaN(Date.parse(v))) return v;
  }
  return null;
}

/** "Asked today 16:32, 2 h ago", or null. */
export function askedText(iso, now, tz) {
  const info = askedInfo(iso, now, tz);
  return info ? t("s.action.asked", { 0: info.stamp, 1: info.rel }) : null;
}

/** Name for the note box: the item's agent, never the operator. */
export function noteAddressee(item, state) {
  const people = new Map((state?.people || []).map((p) => [p.id, p.name || p.id]));
  const operator = state?.project?.operator;
  const pick = (id) => (id && id !== operator ? people.get(id) || id : null);
  return pick(item?.agent) || pick(item?.owner) || t("note.theAgent");
}

/** An item that is open and waiting on the operator, by the model's own turn function (decisions and confirmations stay open until resolved). */
export function needsOperator(item, state) {
  if (!item || item.status === "done" || item.status === "cancelled") return false;
  const t = turn(item, state);
  if (t === "you") return true;
  return t !== "resolved" && (item.kind === "decision" || item.kind === "confirm");
}
