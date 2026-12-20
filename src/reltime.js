// Relative times: "5 min ago", "hace 3 h", "in 1 day". Pure functions, no DOM.
// `relTime(iso, now, locale)` is the one helper every view uses; `absTime` is the
// tooltip text. A bare day (YYYY-MM-DD) is compared by calendar day, so a due date
// reads "today", "in 1 day" or "2 days ago" and never "in 7 h".

const MIN = 60;
const HOUR = 3600;
const DAY = 86400;
const STAMP = { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" };
const ART_ZONE = "America/Argentina/Buenos_Aires";
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const EN = {
  now: "just now",
  today: "today",
  past: (n) => `${n} ago`,
  future: (n) => `in ${n}`,
  min: (n) => `${n} min`,
  hour: (n) => `${n} ${n === 1 ? "hour" : "hours"}`,
  day: (n) => `${n} ${n === 1 ? "day" : "days"}`,
  week: (n) => `${n} ${n === 1 ? "week" : "weeks"}`,
  month: (n) => `${n} ${n === 1 ? "month" : "months"}`,
  year: (n) => `${n} ${n === 1 ? "year" : "years"}`,
};

const ES = {
  now: "ahora",
  today: "hoy",
  past: (n) => `hace ${n}`,
  future: (n) => `en ${n}`,
  min: (n) => `${n} min`,
  hour: (n) => `${n} h`,
  day: (n) => `${n} ${n === 1 ? "día" : "días"}`,
  week: (n) => `${n} ${n === 1 ? "semana" : "semanas"}`,
  month: (n) => `${n} ${n === 1 ? "mes" : "meses"}`,
  year: (n) => `${n} ${n === 1 ? "año" : "años"}`,
};

const isEs = (locale) => typeof locale === "string" && locale.trim().toLowerCase().split(/[-_]/)[0] === "es";

function toMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  if (typeof value !== "string" || value.trim() === "") return NaN;
  return new Date(value).getTime();
}

/** Seconds -> the unit phrase for a magnitude (always >= 1 minute). */
function phrase(L, seconds) {
  if (seconds < HOUR) return L.min(Math.floor(seconds / MIN));
  if (seconds < DAY) return L.hour(Math.floor(seconds / HOUR));
  const days = Math.floor(seconds / DAY);
  if (days < 7) return L.day(days);
  if (days < 30) return L.week(Math.floor(days / 7));
  if (days < 365) return L.month(Math.floor(days / 30));
  return L.year(Math.floor(days / 365));
}

/**
 * Relative phrase for `iso` seen from `now`. Returns "" for a value that is not a
 * date. Under a minute either way is "just now" / "ahora". With `past: true` the
 * value is something that already happened (an action, an ack, a log line): when the
 * board clock (`project.asOf`) is earlier than it, it reads "just now" / "today"
 * instead of "in 2 days".
 */
export function relTime(iso, now = new Date(), locale = "en", { past = false } = {}) {
  const L = isEs(locale) ? ES : EN;
  const nowMs = toMs(now);
  if (typeof iso === "string" && DAY_ONLY.test(iso)) {
    const [y, m, d] = iso.split("-").map(Number);
    const at = Date.UTC(y, m - 1, d);
    if (Number.isNaN(nowMs) || Number.isNaN(at)) return "";
    const n = new Date(nowMs);
    const today = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
    const days = Math.round((at - today) / (DAY * 1000));
    if (days === 0 || (past && days > 0)) return L.today;
    const p = phrase(L, Math.abs(days) * DAY);
    return days > 0 ? L.future(p) : L.past(p);
  }
  const at = toMs(iso);
  if (Number.isNaN(at) || Number.isNaN(nowMs)) return "";
  const diff = (nowMs - at) / 1000;
  if (past && diff < 0) return L.now;
  if (Math.abs(diff) < MIN) return L.now;
  const p = phrase(L, Math.abs(diff));
  return diff > 0 ? L.past(p) : L.future(p);
}

/** Absolute date and time for the title tooltip, in the board's zone (UTC default). */
export function absTime(iso, tz, locale = "en") {
  if (typeof iso === "string" && DAY_ONLY.test(iso)) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Intl.DateTimeFormat(isEs(locale) ? "es" : "en-US", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(Date.UTC(y, m - 1, d)));
  }
  const at = toMs(iso);
  if (Number.isNaN(at)) return "";
  const lang = isEs(locale) ? "es" : "en-US";
  try {
    // Buenos Aires reads "ART" everywhere (Intl would say GMT-3).
    if (tz === ART_ZONE) return `${new Intl.DateTimeFormat(lang, { ...STAMP, timeZoneName: undefined, timeZone: tz }).format(new Date(at))} ART`;
    return new Intl.DateTimeFormat(lang, { ...STAMP, timeZone: tz || "UTC" }).format(new Date(at));
  } catch {
    return new Intl.DateTimeFormat(lang, { ...STAMP, timeZone: "UTC" }).format(new Date(at));
  }
}

/**
 * Re-render every `[data-rel]` element under `root` against a new clock. Used by
 * the 60-second tick so "5 min ago" moves on without a republish or a redraw.
 * Returns how many elements changed text.
 */
export function refreshRelTimes(root, now, locale = "en") {
  let changed = 0;
  for (const el of root.querySelectorAll("[data-rel]")) {
    const text = relTime(el.dataset.rel, now, locale, { past: el.dataset.relFuture !== "1" });
    if (text && el.textContent !== text) {
      el.textContent = text;
      changed++;
    }
  }
  return changed;
}
