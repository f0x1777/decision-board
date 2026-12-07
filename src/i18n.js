// UI labels. `project.locale` picks a language ("en" default, "es" supported).
// Board content is never translated. A missing key falls back to English, then to the key.

export const LOCALES = ["en", "es"];

const EN = {
  "ui.views": "Views",
  "ui.lanes": "Lanes",
  "ui.sprint": "Sprint",
  "nav.inbox": "Inbox",
  "nav.overview": "Overview",
  "nav.analytics": "Analytics",
  "nav.models": "Models",
  "nav.team": "Who's doing what",
  "nav.roadmap": "Roadmap",
  "nav.register": "Decisions",
  "nav.log": "Log",
  "nav.settings": "Sprint settings",
  "nav.needs": "Needs you",
  "nav.reference": "Reference",
  "nav.goals": "Goals",
  "effort.auto": "Auto",
  "effort.low": "Low",
  "effort.medium": "Medium",
  "effort.high": "High",
  "effort.max": "Max",
  "models.title": "Models",
  "models.lead.editable": "A change waits here until you send answers. The coordinator writes it back. This page does not edit the board file.",
  "models.lead.readonly": "The coordinator publishes this roster. This page cannot change it.",
  "models.providers": "Providers",
  "models.noProvider": "No provider named",
  "models.noMembers": "No models listed for this provider.",
  "models.when": "When each model is used",
  "models.when.class": "Task",
  "models.when.primary": "Primary",
  "models.when.fallback": "Fallback",
  "models.when.reviewer": "Reviewer",
  "models.when.setting": "Model and effort",
  "models.when.rigor": "Rigor",
  "models.adjust": "Adjust routing",
  "models.roster": "Roster",
  "models.primary": "Primary",
  "models.fallback": "Fallback",
  "models.reviewer": "Reviewer",
  "models.cost": "Cost",
  "models.status": "Status",
  "models.model": "Model",
  "models.effort": "Effort",
  "models.auto": "Auto",
  "models.using": "using {what}",
  "models.resolvedEffort": "{effort} effort",
  "models.pending": "Pending · sent to coordinator",
  "models.applied": "Applied",
  "models.kind.model": "Model",
  "models.kind.agent": "Agent",
  "models.kind.tool": "Tool",
  "models.items": "{n} items",
  "models.item": "1 item",
  "models.prs": "{n} PRs",
  "models.pr": "1 PR",
  "models.reset": "Reset to auto",
  "provider.status.connected": "Connected",
  "provider.status.limited": "Limited",
  "provider.status.disabled": "Disabled",
  "provider.status.not_configured": "Not configured",
  "provider.since": "since {date}",
  "provider.until": "until {date}",
  "provider.docs": "Docs",
  "usage.runs7": "{n} runs in 7 days",
  "usage.run7": "1 run in 7 days",
  "usage.runsSprint": "{n} in the sprint",
  "usage.share": "{n}% of sprint runs",
  "usage.last": "Last used {date}",
  "usage.never": "Never used",
  "usage.idle": "Idle",
  "usage.idleWhy": "Connected, but no runs in the last 7 days",
  "usage.none": "No usage published",
  "usage.perDay": "Runs per day, last 7 days",
  "usage.cost": "${n}",
  "usage.tokens": "{n} tokens",
  "models.empty.title": "No roster on this board",
  "models.empty.body": "A coordinator can publish roster (models, agents, and tools), routing (which member handles each task class), providers (connection status) and usage (runs per day). Until those fields are in the board JSON, Models has nothing to show.",
  "overview.models": "Models",
  "overview.models.open": "Open Models",
  "overview.models.providers": "{connected} of {total} providers connected",
  "overview.models.limited": "{n} limited",
  "overview.models.disabled": "{n} disabled",
  "overview.models.notConfigured": "{n} not configured",
  "overview.models.runs": "{n} runs in 7 days",
  "overview.models.idle": "{n} idle",
  "overview.models.noUsage": "No usage published yet",
  "item.model": "Model",
  "item.reviewer": "Reviewer",
  "item.modelWhy": "Why this model",
};

const ES = {
  "ui.views": "Vistas",
  "ui.lanes": "Carriles",
  "ui.sprint": "Sprint",
  "nav.inbox": "Bandeja",
  "nav.overview": "Resumen",
  "nav.analytics": "Analítica",
  "nav.models": "Modelos",
  "nav.team": "Quién hace qué",
  "nav.roadmap": "Hoja de ruta",
  "nav.register": "Decisiones",
  "nav.log": "Registro",
  "nav.settings": "Ajustes del sprint",
  "nav.needs": "Te necesitan",
  "nav.reference": "Referencia",
  "nav.goals": "Metas",
  "effort.auto": "Auto",
  "effort.low": "Bajo",
  "effort.medium": "Medio",
  "effort.high": "Alto",
  "effort.max": "Máximo",
  "models.title": "Modelos",
  "models.lead.editable": "Un cambio queda acá hasta que envíes las respuestas. El coordinador lo escribe en el tablero. Esta página no edita el archivo.",
  "models.lead.readonly": "El coordinador publica esta lista. Esta página no puede cambiarla.",
  "models.providers": "Proveedores",
  "models.noProvider": "Sin proveedor indicado",
  "models.noMembers": "No hay modelos listados para este proveedor.",
  "models.when": "Cuándo se usa cada modelo",
  "models.when.class": "Tarea",
  "models.when.primary": "Principal",
  "models.when.fallback": "Alternativo",
  "models.when.reviewer": "Revisor",
  "models.when.setting": "Modelo y esfuerzo",
  "models.when.rigor": "Rigor",
  "models.adjust": "Ajustar el enrutamiento",
  "models.roster": "Plantel",
  "models.primary": "Principal",
  "models.fallback": "Alternativo",
  "models.reviewer": "Revisor",
  "models.cost": "Costo",
  "models.status": "Estado",
  "models.model": "Modelo",
  "models.effort": "Esfuerzo",
  "models.auto": "Auto",
  "models.using": "usando {what}",
  "models.resolvedEffort": "esfuerzo {effort}",
  "models.pending": "Pendiente · enviado al coordinador",
  "models.applied": "Aplicado",
  "models.kind.model": "Modelo",
  "models.kind.agent": "Agente",
  "models.kind.tool": "Herramienta",
  "models.items": "{n} ítems",
  "models.item": "1 ítem",
  "models.prs": "{n} PRs",
  "models.pr": "1 PR",
  "models.reset": "Volver a auto",
  "provider.status.connected": "Conectado",
  "provider.status.limited": "Limitado",
  "provider.status.disabled": "Deshabilitado",
  "provider.status.not_configured": "Sin configurar",
  "provider.since": "desde {date}",
  "provider.until": "hasta {date}",
  "provider.docs": "Documentación",
  "usage.runs7": "{n} ejecuciones en 7 días",
  "usage.run7": "1 ejecución en 7 días",
  "usage.runsSprint": "{n} en el sprint",
  "usage.share": "{n}% de las ejecuciones del sprint",
  "usage.last": "Último uso {date}",
  "usage.never": "Nunca se usó",
  "usage.idle": "Sin uso",
  "usage.idleWhy": "Conectado, pero sin ejecuciones en los últimos 7 días",
  "usage.none": "Sin uso publicado",
  "usage.perDay": "Ejecuciones por día, últimos 7 días",
  "usage.cost": "US${n}",
  "usage.tokens": "{n} tokens",
  "models.empty.title": "Este tablero no tiene plantel",
  "models.empty.body": "Un coordinador puede publicar roster (modelos, agentes y herramientas), routing (quién atiende cada tipo de tarea), providers (estado de conexión) y usage (ejecuciones por día). Mientras esos campos no estén en el JSON del tablero, Modelos no tiene nada que mostrar.",
  "overview.models": "Modelos",
  "overview.models.open": "Abrir Modelos",
  "overview.models.providers": "{connected} de {total} proveedores conectados",
  "overview.models.limited": "{n} limitados",
  "overview.models.disabled": "{n} deshabilitados",
  "overview.models.notConfigured": "{n} sin configurar",
  "overview.models.runs": "{n} ejecuciones en 7 días",
  "overview.models.idle": "{n} sin uso",
  "overview.models.noUsage": "Todavía no hay uso publicado",
  "item.model": "Modelo",
  "item.reviewer": "Revisor",
  "item.modelWhy": "Por qué este modelo",
};

const DICT = { en: EN, es: ES };

/** "es-AR", "ES" and " es " are Spanish. Anything unknown is English. */
export function normalizeLocale(value) {
  if (typeof value !== "string") return "en";
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  return LOCALES.includes(base) ? base : "en";
}

/** Translate one key. Missing in the locale: English. Missing there too: the key. */
export function translate(locale, key, vars) {
  const table = DICT[normalizeLocale(locale)] || EN;
  const text = table[key] ?? EN[key] ?? key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name) => (vars[name] == null ? whole : String(vars[name])));
}

let current = "en";

/** The board being drawn sets this once per render. */
export function setLocale(value) {
  current = normalizeLocale(value);
  return current;
}

export function getLocale() {
  return current;
}

export function t(key, vars) {
  return translate(current, key, vars);
}
