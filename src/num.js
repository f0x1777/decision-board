// Numbers as the board's language writes them: thousands separator, decimal mark.
import { getLocale } from "./i18n.js";

const TAGS = { es: "es-AR" };

/** 40000 -> "40,000" or "40.000". Non-numbers come back unchanged. */
export function formatNumber(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return value;
  const locale = getLocale();
  return new Intl.NumberFormat(TAGS[locale] || locale, { maximumFractionDigits: 3 }).format(value);
}
