// The file plan for `decision-board init`. planFiles() reads only the package's own
// files (to list what to copy); writePlan() is the only function that writes.

import { chmod, copyFile, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { boardJson, boardsIndex } from "./board.mjs";
import { CURSOR_RULE, agentInstructions } from "./instructions.mjs";

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function walk(dir, base = "") {
  const out = [];
  for (const name of (await readdir(dir)).sort()) {
    if (name === "node_modules" || name === ".next" || name === ".DS_Store") continue;
    const rel = base ? posix.join(base, name) : name;
    if ((await stat(join(dir, name))).isDirectory()) out.push(...(await walk(join(dir, name), rel)));
    else out.push(rel);
  }
  return out;
}

/** index.html and src/** of the page, as { to, from } pairs under `prefix`. */
async function pageRuntime(pkgRoot, prefix) {
  const files = ["index.html", ...(await walk(join(pkgRoot, "src"), "src"))];
  return files.map((f) => ({ path: posix.join(prefix, f), copyFrom: f }));
}

async function templateFiles(pkgRoot, name, prefix, skip = []) {
  const files = await walk(join(pkgRoot, "templates", name));
  return files.filter((f) => !skip.includes(f)).map((f) => ({ path: posix.join(prefix, f), copyFrom: posix.join("templates", name, f) }));
}

/** @returns {Promise<Array<{path: string, content?: string, copyFrom?: string, mode?: number}>>} paths relative to the project root. */
export async function planFiles(o, { pkgRoot, today }) {
  const out = o.out;
  const board = boardJson(o, today);
  const files = [];
  const add = (path, content, mode) => files.push({ path: posix.join(out, path), content, ...(mode ? { mode } : {}) });
  const addCopies = (list) => files.push(...list.map((f) => ({ ...f, path: posix.join(out, f.path) })));

  if (o.host === "vercel") {
    addCopies(await templateFiles(pkgRoot, "vercel-board", "", ["board.config.json"]));
    addCopies(await pageRuntime(pkgRoot, "public"));
    add("public/boards.json", json(boardsIndex(o)));
    add(`public/data/${o.id}.json`, json(board));
    add("board.config.json", json({ projectId: o.id, channel: o.channel, boardName: null }));
    add(".gitignore", "node_modules\n.next\n.vercel\n.vboard-cursor.json\n");
  } else if (o.host === "github") {
    addCopies(await templateFiles(pkgRoot, "github-pages", "", ["README.md", ".github/workflows/decision-board-pages.yml"]));
    addCopies(await pageRuntime(pkgRoot, "site"));
    add("site/boards.json", json(boardsIndex(o)));
    add(`site/data/${o.id}.json`, json(board));
    add("decision-board.config.json", json({ owner: o.owner, repo: o.repo, operator: o.operator, boardFile: `site/data/${o.id}.json` }));
    files.push({
      path: ".github/workflows/decision-board-pages.yml",
      copyFrom: "templates/github-pages/.github/workflows/decision-board-pages.yml",
      replace: { __BRANCH__: o.branch, __SITE_DIR__: posix.join(out, "site") },
    });
  } else if (o.host === "artifact") {
    files.push({ path: posix.join(out, "decision-board.html"), copyFrom: "decision-board.html" });
    add(`data/${o.id}.json`, json(board));
  } else {
    addCopies(await pageRuntime(pkgRoot, "."));
    files.push({ path: posix.join(out, "scripts/inbox-server.mjs"), copyFrom: "scripts/inbox-server.mjs", mode: 0o755 });
    add("boards.json", json(boardsIndex(o)));
    add(`data/${o.id}.json`, json(board));
    add(".gitignore", ".decision-board/\n");
  }
  add("AGENT_INSTRUCTIONS.md", agentInstructions(o));
  if (o.agents.includes("cursor")) files.push({ path: ".cursor/rules/decision-board.mdc", content: CURSOR_RULE(o) });

  return files;
}

/** Write a plan under `root`. Existing files are kept unless `force`. Returns { written, skipped }. */
export async function writePlan(files, { root, pkgRoot, force = false }) {
  const written = [];
  const skipped = [];
  for (const f of files) {
    const target = join(root, f.path);
    if (existsSync(target) && !force) {
      skipped.push(f.path);
      continue;
    }
    await mkdir(dirname(target), { recursive: true });
    if (f.content !== undefined) await writeFile(target, f.content, { mode: f.mode });
    else if (f.replace) {
      let text = await readFile(join(pkgRoot, f.copyFrom), "utf8");
      for (const [k, v] of Object.entries(f.replace)) text = text.split(k).join(v);
      await writeFile(target, text);
    } else {
      await copyFile(join(pkgRoot, f.copyFrom), target);
      if (f.mode) await chmod(target, f.mode);
    }
    written.push(f.path);
  }
  return { written, skipped };
}

/** Exact commands to run next. Never executed unless --deploy. */
export function nextSteps(o) {
  const cd = `cd ${o.out}`;
  const scope = o.scope ? ` --scope ${o.scope}` : "";
  if (o.host === "vercel") {
    return [
      { text: "Install, create the project, a private channel and its grant, then deploy (or rerun with --deploy):", run: [cd, "npm install", `vercel link --yes --project ${o.project}${scope}`, `vercel board channels create ${o.channel} --private${scope}`, `vercel board grants create -p ${o.project} -e production --can '${o.channel}=read,post,react,label'${scope}`, `vercel deploy --prod${scope}`] },
      { text: "Then, in the Vercel dashboard: Project, Settings, Deployment Protection: enable Vercel Authentication for ALL deployments. The default leaves the production .vercel.app domain public, and this app writes to your board for anyone who can reach it." },
    ];
  }
  if (o.host === "github") {
    return [
      { text: "Create the label, enable Pages (Settings, Pages, Source: GitHub Actions), commit and push:", run: [`gh label create decision-board-entry --repo ${o.owner}/${o.repo}`, `git add ${o.out} .github && git commit -m "Add the decision board" && git push`] },
      { text: `The board will be at https://${o.owner}.github.io/${o.repo}/` },
    ];
  }
  if (o.host === "artifact") return [{ text: `Embed ${o.out}/data/${o.id}.json in ${o.out}/decision-board.html as described in ${o.out}/AGENT_INSTRUCTIONS.md and publish the file as a Claude artifact.` }];
  return [{ text: "Start the board and the inbox:", run: [cd, "python3 -m http.server 8000", `node scripts/inbox-server.mjs --port ${o.port} --dir .decision-board/inbox`] }];
}

/** Commands --deploy runs, as argv arrays with the folder they run in. Pure; the CLI executes them. */
export function deployCommands(o) {
  if (o.host === "vercel") {
    const scope = o.scope ? ["--scope", o.scope] : [];
    return [
      { cwd: o.out, argv: ["npm", "install"] },
      { cwd: o.out, argv: ["vercel", "link", "--yes", "--project", o.project, ...scope] },
      { cwd: o.out, argv: ["vercel", "board", "channels", "create", o.channel, "--private", ...scope] },
      { cwd: o.out, argv: ["vercel", "board", "grants", "create", "-p", o.project, "-e", "production", "--can", `${o.channel}=read,post,react,label`, ...scope] },
      { cwd: o.out, argv: ["vercel", "deploy", "--prod", ...scope] },
    ];
  }
  if (o.host === "github") return [{ cwd: ".", argv: ["gh", "label", "create", "decision-board-entry", "--repo", `${o.owner}/${o.repo}`] }];
  return [];
}
