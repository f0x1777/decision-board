import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { main } from "../../scripts/init/cli.mjs";
import { HOST_ORDER, normalizeOptions, parseArgs, slugify } from "../../scripts/init/options.mjs";
import { deployCommands, nextSteps, planFiles, writePlan } from "../../scripts/init/plan.mjs";

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const golden = join(dirname(fileURLToPath(import.meta.url)), "golden");
const TODAY = "2026-12-19";

const RAW = {
  vercel: { host: "vercel", agents: "claude,codex,cursor", name: "Field notes", scope: "acme", channel: "decision-board" },
  github: { host: "github", agents: "codex", name: "Field notes", owner: "acme", repo: "notes", operator: "ada" },
  artifact: { host: "artifact", agents: "claude", name: "Field notes", locale: "es" },
  local: { host: "local", agents: "other", name: "Field notes", port: 4999 },
};
const options = (host, extra = {}) => {
  const r = normalizeOptions({ ...RAW[host], ...extra });
  assert.ok(r.ok, JSON.stringify(r.errors));
  return r.options;
};

test("slugify and parseArgs", () => {
  assert.equal(slugify("  Field Notes!! 2026 "), "field-notes-2026");
  assert.equal(slugify("Ñandú"), "nandu");
  const a = parseArgs(["init", "--host", "vercel", "--yes", "--name=My Board", "--deploy"]);
  assert.deepEqual(a._, ["init"]);
  assert.deepEqual(a.flags, { host: "vercel", yes: true, name: "My Board", deploy: true });
  assert.throws(() => parseArgs(["--nope"]), /Unknown option/);
  assert.throws(() => parseArgs(["--host"]), /needs a value/);
  assert.throws(() => parseArgs(["--host", "--yes"]), /needs a value/);
});

test("normalizeOptions applies defaults and lists every problem", () => {
  const o = options("vercel");
  assert.equal(o.id, "field-notes");
  assert.equal(o.project, "field-notes");
  assert.equal(o.out, "decision-board");
  assert.equal(o.locale, "en");
  assert.deepEqual(o.agents, ["claude", "codex", "cursor"]);
  assert.equal(o.deploy, false);

  const bad = normalizeOptions({ host: "ftp", agents: "vim", locale: "fr", out: "../x", name: "" });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.length >= 5, bad.errors.join("|"));
  assert.ok(!normalizeOptions({ ...RAW.github, owner: "" }).ok);
  assert.ok(!normalizeOptions({ ...RAW.github, repo: "a/b" }).ok);
  assert.ok(!normalizeOptions({ ...RAW.vercel, channel: "Bad Channel" }).ok);
  assert.ok(!normalizeOptions({ ...RAW.vercel, scope: "a b; rm" }).ok);
  assert.ok(!normalizeOptions({ ...RAW.local, port: 70000 }).ok);
  assert.ok(!normalizeOptions({ ...RAW.local, out: "/abs" }).ok);
  assert.equal(normalizeOptions({ ...RAW.github }).options.operator, "ada");
  assert.equal(normalizeOptions({ ...RAW.github, operator: undefined }).options.operator, "acme");
});

const isCopy = (f) => f.copyFrom !== undefined && f.content === undefined && !f.replace;

for (const host of HOST_ORDER) {
  test(`${host}: generated files match the golden snapshot`, async () => {
    const o = options(host);
    const files = await planFiles(o, { pkgRoot, today: TODAY });
    const paths = files.map((f) => f.path);
    assert.equal(new Set(paths).size, paths.length, "no path is planned twice");
    for (const f of files) assert.ok(f.content !== undefined || existsSync(join(pkgRoot, f.copyFrom)), `${f.path} has a source`);

    const generated = files.filter((f) => f.content !== undefined);
    const listing = `${paths.filter((p) => !/(^|\/)src\//.test(p)).join("\n")}\n`;
    const snapshot = { "_files.txt": listing, ...Object.fromEntries(generated.map((f) => [f.path, f.content])) };
    const workflow = files.find((f) => f.replace);
    if (workflow) snapshot["_workflow-replace.json"] = `${JSON.stringify(workflow.replace, null, 2)}\n`;
    for (const [name, content] of Object.entries(snapshot)) {
      const file = join(golden, host, name);
      if (process.env.UPDATE_GOLDEN) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, content);
      }
      assert.equal(content, await readFile(file, "utf8"), `${host}/${name} differs; rerun with UPDATE_GOLDEN=1 if intended`);
    }
    const goldenNames = (await readdirDeep(join(golden, host))).sort();
    assert.deepEqual(goldenNames, Object.keys(snapshot).sort(), "no stale golden file");
  });

  test(`${host}: the board JSON validates and carries only the chosen channel`, async () => {
    const o = options(host);
    const files = await planFiles(o, { pkgRoot, today: TODAY });
    const boardFile = files.find((f) => /data\/field-notes\.json$/.test(f.path));
    const board = JSON.parse(boardFile.content);
    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);
    const validate = ajv.compile(JSON.parse(await readFile(join(pkgRoot, "schema/board.schema.json"), "utf8")));
    assert.ok(validate(board), JSON.stringify(validate.errors));
    assert.equal(Boolean(board.project.api), host === "vercel");
    assert.equal(Boolean(board.project.github), host === "github");
    assert.equal(Boolean(board.localInbox), host === "local");
    if (host === "github") assert.equal(board.project.github.tokenless, true);
    assert.ok(!/token|secret|password/i.test(JSON.stringify(board).replace(/tokenless/g, "")));
  });
}

async function readdirDeep(dir, base = "") {
  const out = [];
  for (const name of await readdir(dir)) {
    const rel = base ? `${base}/${name}` : name;
    if ((await stat(join(dir, name))).isDirectory()) out.push(...(await readdirDeep(join(dir, name), rel)));
    else out.push(rel);
  }
  return out;
}

test("cursor agent adds its rule file, others do not", async () => {
  const withCursor = await planFiles(options("local", { agents: "cursor" }), { pkgRoot, today: TODAY });
  assert.ok(withCursor.some((f) => f.path === ".cursor/rules/decision-board.mdc"));
  const without = await planFiles(options("local", { agents: "claude" }), { pkgRoot, today: TODAY });
  assert.ok(!without.some((f) => f.path.startsWith(".cursor/")));
});

test("the instructions name the exact commands of the chosen host and agents", async () => {
  const text = async (host, extra) => (await planFiles(options(host, extra), { pkgRoot, today: TODAY })).find((f) => f.path.endsWith("AGENT_INSTRUCTIONS.md")).content;
  const v = await text("vercel");
  assert.match(v, /node scripts\/vboard-inbox\.mjs/);
  assert.match(v, /vercel board read decision-board --label db-project=field-notes/);
  assert.match(v, /vercel deploy --prod --scope acme/);
  assert.match(v, /@decision-board\/AGENT_INSTRUCTIONS\.md/);
  assert.match(v, /Cursor/);
  const g = await text("github");
  assert.match(g, /gh-inbox\.mjs/);
  assert.match(g, /\*\*ada\*\*/);
  assert.match(g, /Codex/);
  assert.doesNotMatch(g, /vboard/);
  assert.match(await text("local"), /127\.0\.0\.1:4999/);
  assert.match(await text("artifact"), /ackAt/);
});

test("the workflow is the SHA-pinned template with the site folder filled in", async () => {
  const files = await planFiles(options("github", { out: "docs/board" }), { pkgRoot, today: TODAY });
  const wf = files.find((f) => f.replace);
  assert.equal(wf.path, ".github/workflows/decision-board-pages.yml");
  assert.deepEqual(wf.replace, { __BRANCH__: "main", __SITE_DIR__: "docs/board/site" });
});

test("writePlan writes files, keeps existing ones, and overwrites only with force", async () => {
  const root = await mkdtemp(join(tmpdir(), "db-wiz-"));
  try {
    const o = options("github");
    const files = await planFiles(o, { pkgRoot, today: TODAY });
    const first = await writePlan(files, { root, pkgRoot });
    assert.equal(first.skipped.length, 0);
    const wf = await readFile(join(root, ".github/workflows/decision-board-pages.yml"), "utf8");
    assert.match(wf, /path: decision-board\/site/);
    assert.doesNotMatch(wf, /__[A-Z_]+__/);
    assert.equal(await readFile(join(root, "decision-board/site/index.html"), "utf8"), await readFile(join(pkgRoot, "index.html"), "utf8"));

    await writeFile(join(root, "decision-board/decision-board.config.json"), "mine");
    const second = await writePlan(files, { root, pkgRoot });
    assert.equal(second.written.length, 0);
    assert.equal(await readFile(join(root, "decision-board/decision-board.config.json"), "utf8"), "mine");
    const third = await writePlan(files, { root, pkgRoot, force: true });
    assert.ok(third.written.includes("decision-board/decision-board.config.json"));
    assert.match(await readFile(join(root, "decision-board/decision-board.config.json"), "utf8"), /"owner": "acme"/);
    assert.ok((await stat(join(root, "decision-board/scripts/gh-ack.mjs"))).isFile());
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a local scaffold keeps the inbox server executable", async () => {
  const root = await mkdtemp(join(tmpdir(), "db-wiz-"));
  try {
    await writePlan(await planFiles(options("local"), { pkgRoot, today: TODAY }), { root, pkgRoot });
    assert.ok(((await stat(join(root, "decision-board/scripts/inbox-server.mjs"))).mode & 0o111) !== 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("deploy commands exist only for hosts that have something to create, and never run by default", () => {
  const v = deployCommands(options("vercel"));
  assert.deepEqual(v.map((c) => c.argv.slice(0, 3).join(" ")), ["npm install", "vercel link --yes", "vercel board channels", "vercel board grants", "vercel deploy --prod"]);
  assert.ok(v.every((c) => c.argv.includes("--scope") || c.argv[0] === "npm"));
  assert.deepEqual(deployCommands(options("github"))[0].argv, ["gh", "label", "create", "decision-board-entry", "--repo", "acme/notes"]);
  assert.deepEqual(deployCommands(options("local")), []);
  assert.deepEqual(deployCommands(options("artifact")), []);
  for (const host of HOST_ORDER) assert.ok(nextSteps(options(host)).length > 0);
  assert.match(JSON.stringify(nextSteps(options("vercel"))), /Vercel Authentication for ALL deployments/);
});

async function runCli(argv, extra = {}) {
  const root = await mkdtemp(join(tmpdir(), "db-wiz-"));
  const calls = [];
  const logs = [];
  const errs = [];
  const log = console.log;
  const err = console.error;
  console.log = (...a) => logs.push(a.join(" "));
  console.error = (...a) => errs.push(a.join(" "));
  try {
    const code = await main(argv, { cwd: root, today: TODAY, run: (cmd, args, opts) => calls.push({ cmd, args, cwd: opts.cwd }), ...extra });
    return { code, calls, logs: logs.join("\n"), errs: errs.join("\n"), root };
  } finally {
    console.log = log;
    console.error = err;
  }
}

test("--yes writes the files and prints next steps without running anything", async () => {
  const r = await runCli(["init", "--yes", "--host", "vercel", "--name", "Field notes", "--scope", "acme"]);
  try {
    assert.equal(r.code, 0);
    assert.deepEqual(r.calls, []);
    assert.match(r.logs, /nothing was deployed or created/);
    assert.match(r.logs, /vercel deploy --prod --scope acme/);
    assert.ok(existsSync(join(r.root, "decision-board/AGENT_INSTRUCTIONS.md")));
  } finally {
    await rm(r.root, { recursive: true, force: true });
  }
});

test("--deploy runs the setup commands in order, in the output folder", async () => {
  const r = await runCli(["--yes", "--host", "vercel", "--name", "Field notes", "--deploy", "--out", "board"]);
  try {
    assert.equal(r.code, 0);
    assert.deepEqual(r.calls.map((c) => `${c.cmd} ${c.args.slice(0, 2).join(" ")}`), ["npm install", "vercel link --yes", "vercel board channels", "vercel board grants", "vercel deploy --prod"]);
    assert.ok(r.calls.every((c) => c.cwd.endsWith("/board")));
  } finally {
    await rm(r.root, { recursive: true, force: true });
  }
});

test("--dry-run writes nothing and invalid input exits 2 with every error", async () => {
  const dry = await runCli(["--yes", "--host", "local", "--name", "X", "--dry-run"]);
  assert.equal(dry.code, 0);
  assert.match(dry.logs, /decision-board\/AGENT_INSTRUCTIONS\.md/);
  assert.equal(existsSync(join(dry.root, "decision-board")), false);
  const bad = await runCli(["--yes", "--host", "nope"]);
  assert.equal(bad.code, 2);
  assert.match(bad.errs, /host must be one of/);
  assert.match(bad.errs, /project name is required|project id/);
  const noTty = await runCli(["init"], { stdin: new PassThrough() });
  assert.equal(noTty.code, 2);
  assert.match(noTty.errs, /--yes/);
  const unknown = await runCli(["frobnicate"]);
  assert.equal(unknown.code, 2);
  for (const r of [dry, bad, noTty, unknown]) await rm(r.root, { recursive: true, force: true });
});

test("the interactive wizard asks the questions in order and builds the Vercel setup", async () => {
  const stdin = new PassThrough();
  stdin.isTTY = true;
  const stdout = new PassThrough();
  let prompts = "";
  stdout.on("data", (d) => (prompts += d));
  const answers = ["1", "1,3", "Field notes", "", "es", "acme", "", "decision-board"];
  const root = await mkdtemp(join(tmpdir(), "db-wiz-"));
  const log = console.log;
  console.log = () => {};
  try {
    const done = main(["init"], { stdin, stdout, cwd: root, today: TODAY, run: () => {} });
    for (const a of answers) {
      await new Promise((r) => setTimeout(r, 15));
      stdin.write(`${a}\n`);
    }
    assert.equal(await done, 0);
    assert.match(prompts, /Where will the board be hosted\?/);
    assert.match(prompts, /Vercel \+ Vercel Board backend \(recommended\)/);
    assert.match(prompts, /Which agents will read the answers\?/);
    const board = JSON.parse(await readFile(join(root, "decision-board/public/data/field-notes.json"), "utf8"));
    assert.equal(board.project.locale, "es");
    assert.deepEqual(JSON.parse(await readFile(join(root, "decision-board/board.config.json"), "utf8")), { projectId: "field-notes", channel: "decision-board", boardName: null });
    assert.ok(existsSync(join(root, ".cursor/rules/decision-board.mdc")), "3 is Cursor");
  } finally {
    console.log = log;
    await rm(root, { recursive: true, force: true });
  }
});
