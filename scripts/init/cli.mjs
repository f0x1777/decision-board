// `decision-board init`: interactive when attached to a terminal, flag-driven with --yes.
// Node >= 20, built-ins only. Creates no cloud resource and runs no deploy unless --deploy.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { AGENTS, HOSTS, HOST_ORDER, normalizeOptions, parseArgs, slugify } from "./options.mjs";
import { deployCommands, nextSteps, planFiles, writePlan } from "./plan.mjs";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const HELP = `decision-board init [options]

Sets up a decision board for your agents and writes the files for the host you choose.
Run without options to be asked; with --yes it uses flags and defaults only.

  --host vercel|github|artifact|local   where the board is hosted
  --agents claude,codex,cursor,other    which agents read the answers (default claude)
  --id <id> --name <name>               project id and name
  --locale en|es                        board language (default en)
  --out <dir>                           output folder (default decision-board)
  --scope <team> --project <name> --channel <name>       Vercel
  --owner <o> --repo <r> --operator <login> --branch <b>  GitHub
  --port <n>                            local inbox port (default 4777)
  --yes          no prompts; fail if a required answer is missing
  --deploy       also run the setup commands (npm install, channel, deploy / label); never implied
  --force        overwrite files that already exist
  --dry-run      print the files, write nothing
  --root <dir>   project root (default: current folder)
`;

async function ask(rl, question, fallback) {
  const answer = (await rl.question(fallback ? `${question} [${fallback}]: ` : `${question}: `)).trim();
  return answer || fallback || "";
}

async function choose(rl, say, question, entries, fallback) {
  say(`\n${question}`);
  entries.forEach(([, label, note], i) => say(`  ${i + 1}) ${label}${note ? `\n     ${note}` : ""}`));
  for (;;) {
    const raw = (await rl.question(`Choose 1-${entries.length} [${fallback + 1}]: `)).trim();
    const index = raw ? Number(raw) - 1 : fallback;
    if (Number.isInteger(index) && entries[index]) return entries[index][0];
    say("Pick a number from the list.");
  }
}

async function chooseMany(rl, say, question, entries) {
  say(`\n${question}`);
  entries.forEach(([, label], i) => say(`  ${i + 1}) ${label}`));
  for (;;) {
    const raw = (await rl.question("Numbers separated by commas [1]: ")).trim() || "1";
    const picks = raw.split(/[ ,]+/).map((n) => entries[Number(n) - 1]?.[0]);
    if (picks.length && picks.every(Boolean)) return [...new Set(picks)];
    say("Pick numbers from the list, for example 1,2.");
  }
}

export async function promptFor(rl, flags, say = (line) => console.log(line)) {
  const raw = { ...flags };
  if (!raw.host) raw.host = await choose(rl, say, "Where will the board be hosted?", HOST_ORDER.map((h) => [h, `${HOSTS[h].label}${h === "vercel" ? " (recommended)" : ""}`, HOSTS[h].note]), 0);
  if (!raw.agents) raw.agents = (await chooseMany(rl, say, "Which agents will read the answers?", Object.entries(AGENTS))).join(",");
  if (!raw.name) raw.name = await ask(rl, "Project name", "My project");
  if (!raw.id) raw.id = await ask(rl, "Project id", slugify(raw.name) || "my-project");
  if (!raw.locale) raw.locale = await ask(rl, "Board language (en/es)", "en");
  if (raw.host === "github") {
    if (!raw.owner) raw.owner = await ask(rl, "GitHub owner (user or organization)");
    if (!raw.repo) raw.repo = await ask(rl, "GitHub repository", raw.id);
    if (!raw.operator) raw.operator = await ask(rl, "GitHub login of the person who decides", raw.owner);
  }
  if (raw.host === "vercel") {
    if (raw.scope === undefined) raw.scope = await ask(rl, "Vercel team scope (slug, empty for your default team)", "");
    if (!raw.project) raw.project = await ask(rl, "Vercel project name", raw.id);
    if (!raw.channel) raw.channel = await ask(rl, "Vercel Board channel", "decision-board");
  }
  return raw;
}

export async function main(argv, { stdin = process.stdin, stdout = process.stdout, cwd = process.cwd(), today = new Date().toISOString().slice(0, 10), run = (cmd, args, opts) => execFileSync(cmd, args, { stdio: "inherit", ...opts }) } = {}) {
  const { _: positional, flags } = parseArgs(argv);
  if (flags.help || positional[0] === "help") {
    console.log(HELP);
    return 0;
  }
  if (positional[0] && positional[0] !== "init") {
    console.error(`Unknown command "${positional[0]}". Try: decision-board init --help`);
    return 2;
  }
  const raw = { ...flags };
  if (!flags.yes) {
    if (!stdin.isTTY) {
      console.error("No terminal to ask questions on. Pass --yes with flags (see --help).");
      return 2;
    }
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      Object.assign(raw, await promptFor(rl, flags, (line) => stdout.write(`${line}\n`)));
    } finally {
      rl.close();
    }
  }
  const checked = normalizeOptions(raw);
  if (!checked.ok) {
    console.error(`Cannot continue:\n${checked.errors.map((e) => `  - ${e}`).join("\n")}`);
    return 2;
  }
  const o = checked.options;
  const root = resolve(flags.root ? resolve(cwd, flags.root) : cwd);
  const files = await planFiles(o, { pkgRoot, today });
  if (flags["dry-run"]) {
    for (const f of files) console.log(f.path);
    return 0;
  }
  const { written, skipped } = await writePlan(files, { root, pkgRoot, force: o.force });
  console.log(`\nWrote ${written.length} files under ${root}`);
  for (const f of written.filter((p) => !/\/(src|public\/src|site\/src)\//.test(p) && !p.endsWith("index.html"))) console.log(`  + ${f}`);
  if (skipped.length) console.log(`Kept ${skipped.length} existing files (use --force to overwrite):\n${skipped.slice(0, 8).map((p) => `  = ${p}`).join("\n")}`);
  console.log(`\nAgent instructions: ${o.out}/AGENT_INSTRUCTIONS.md`);

  if (o.deploy) {
    for (const c of deployCommands(o)) {
      console.log(`\n$ ${c.argv.join(" ")}   (in ${c.cwd})`);
      run(c.argv[0], c.argv.slice(1), { cwd: resolve(root, c.cwd) });
    }
  } else {
    console.log("\nNext steps (nothing was deployed or created):");
    for (const step of nextSteps(o)) {
      console.log(`\n- ${step.text}`);
      for (const line of step.run || []) console.log(`    ${line}`);
    }
    if (deployCommands(o).length) console.log("\nOr rerun with --deploy to run the commands above for you.");
  }
  return 0;
}

export const readVersion = () => JSON.parse(readFileSync(join(pkgRoot, "package.json"), "utf8")).version;
