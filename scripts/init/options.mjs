// Options of `decision-board init`: names, defaults and validation. Pure.

export const HOSTS = {
  vercel: { label: "Vercel + Vercel Board backend", note: "recommended: answers stored automatically, one Vercel login per device, any agent reads them with `vercel board`" },
  github: { label: "GitHub Pages (static)", note: "tokenless: the operator taps Submit on a prefilled GitHub issue; agents read the issues with `gh`" },
  artifact: { label: "Claude artifact (artifact database)", note: "one HTML file, no network; answers in the artifact database for Claude sessions" },
  local: { label: "Local only (localhost inbox server)", note: "board and agent on one machine; answers land as files" },
};
export const HOST_ORDER = ["vercel", "github", "artifact", "local"];

export const AGENTS = {
  claude: "Claude Code",
  codex: "Codex",
  cursor: "Cursor",
  other: "Another agent",
};

export const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const SCOPE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const CHANNEL_RE = /^[a-z0-9][a-z0-9._-]{0,39}(\/[a-z0-9][a-z0-9._-]{0,39}){0,3}$/;
const OUT_RE = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._\/-]{1,100}$/;

export const slugify = (text) =>
  String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

/** Flags: --host vercel --agents claude,codex --id x --name "X" ... --yes --deploy --force */
export function parseArgs(argv) {
  const out = { _: [], flags: {} };
  const valueFlags = new Set(["host", "agents", "id", "name", "locale", "out", "owner", "repo", "operator", "branch", "scope", "project", "channel", "port", "root"]);
  const boolFlags = new Set(["yes", "deploy", "force", "help", "dry-run", "json"]);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      out._.push(arg);
      continue;
    }
    const [rawKey, inline] = arg.slice(2).split(/=(.*)/s, 2);
    if (valueFlags.has(rawKey)) {
      const value = inline !== undefined ? inline : argv[i + 1];
      if (value === undefined || (inline === undefined && String(value).startsWith("--"))) throw new Error(`--${rawKey} needs a value`);
      if (inline === undefined) i += 1;
      out.flags[rawKey] = value;
    } else if (boolFlags.has(rawKey)) {
      out.flags[rawKey] = true;
    } else {
      throw new Error(`Unknown option --${rawKey}`);
    }
  }
  return out;
}

/**
 * Raw answers (from flags or prompts) -> { ok: true, options } | { ok: false, errors }.
 * Never throws; every problem is listed.
 */
export function normalizeOptions(raw) {
  const errors = [];
  const o = {};
  const host = String(raw.host || "").toLowerCase();
  if (!HOST_ORDER.includes(host)) errors.push(`host must be one of ${HOST_ORDER.join(", ")}`);
  o.host = host;

  const agentList = (Array.isArray(raw.agents) ? raw.agents : String(raw.agents || "claude").split(",")).map((a) => String(a).trim().toLowerCase()).filter(Boolean);
  for (const a of agentList) if (!AGENTS[a]) errors.push(`agent "${a}" is not one of ${Object.keys(AGENTS).join(", ")}`);
  o.agents = [...new Set(agentList.length ? agentList : ["claude"])];

  o.name = String(raw.name || "").trim().slice(0, 60);
  o.id = String(raw.id || slugify(o.name) || "").trim();
  if (!o.name) o.name = o.id;
  if (!ID_RE.test(o.id)) errors.push("project id must be 1-64 characters: letters, digits, dot, dash, underscore");
  if (!o.name) errors.push("project name is required");

  o.locale = String(raw.locale || "en").toLowerCase().slice(0, 2);
  if (!["en", "es"].includes(o.locale)) errors.push('language must be "en" or "es"');

  o.out = String(raw.out || "decision-board").replace(/\/+$/, "") || "decision-board";
  if (!OUT_RE.test(o.out)) errors.push("output folder must be a relative path without ..");

  if (host === "github") {
    o.owner = String(raw.owner || "").trim();
    o.repo = String(raw.repo || "").trim();
    o.operator = String(raw.operator || o.owner).trim();
    o.branch = String(raw.branch || "main").trim();
    if (!OWNER_RE.test(o.owner)) errors.push("GitHub owner is required (a user or organization name)");
    if (!REPO_RE.test(o.repo)) errors.push("GitHub repo is required");
    if (!OWNER_RE.test(o.operator)) errors.push("operator must be a GitHub login");
    if (!/^[A-Za-z0-9._\/-]{1,100}$/.test(o.branch) || o.branch.includes("..")) errors.push("branch is not valid");
  }
  if (host === "vercel") {
    o.scope = String(raw.scope || "").trim();
    o.project = String(raw.project || o.id).trim();
    o.channel = String(raw.channel || "decision-board").trim();
    if (o.scope && !SCOPE_RE.test(o.scope)) errors.push("Vercel team scope is not valid");
    if (!/^[a-z0-9][a-z0-9._-]{0,99}$/.test(o.project)) errors.push("Vercel project name must be lowercase letters, digits, dot, dash, underscore");
    if (!CHANNEL_RE.test(o.channel)) errors.push("channel must be lowercase letters, digits, dot, dash, underscore (a/b paths allowed)");
  }
  if (host === "local") {
    o.port = Number(raw.port || 4777);
    if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) errors.push("port must be 1-65535");
  }
  o.deploy = Boolean(raw.deploy);
  o.force = Boolean(raw.force);
  return errors.length ? { ok: false, errors } : { ok: true, options: o };
}
