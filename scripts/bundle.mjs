// Rebuild decision-board.html from the modular page.
// Node built-ins only. The modular app stays zero-build; this file is a convenience.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entry = "src/app.js";

/** `<` becomes `\u003c`, so `</script` and `<!--` cannot break out of the data block. */
export function escapeJsonForHtmlScript(jsonText) {
  return String(jsonText).replace(/</g, "\\u003c");
}

function escapeStyle(css) {
  return css.replace(/<\/style/gi, "<\\/style");
}

function escapeScript(js) {
  return js.replace(/<\/script/gi, "<\\/script");
}

function parseImport(stmt) {
  const match = stmt.match(/^import\s*\{([\s\S]*?)\}\s*from\s*["']([^"']+)["']\s*;?\s*$/);
  if (!match) throw new Error(`Unsupported import:\n${stmt}`);
  const names = match[1]
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const spec = part.match(/^([A-Za-z_$][\w$]*)\s*(?:as\s+([A-Za-z_$][\w$]*))?$/);
      if (!spec) throw new Error(`Unsupported import specifier: ${part}`);
      return { imported: spec[1], local: spec[2] || spec[1] };
    });
  return { spec: match[2], names };
}

function rewriteExport(line, exports) {
  const list = line.match(/^(\s*)export\s*\{([^}]*)\}\s*;?\s*$/);
  if (list) {
    for (const part of list[2].split(",").map((item) => item.trim()).filter(Boolean)) {
      const spec = part.match(/^([A-Za-z_$][\w$]*)\s*(?:as\s+([A-Za-z_$][\w$]*))?$/);
      if (!spec) throw new Error(`Unsupported export: ${part}`);
      exports.push({ local: spec[1], exported: spec[2] || spec[1] });
    }
    return "";
  }
  const decl = line.match(/^(\s*)export\s+((?:async\s+)?function|const|let|class)\s+([A-Za-z_$][\w$]*)/);
  if (!decl) throw new Error(`Unsupported export: ${line}`);
  exports.push({ local: decl[3], exported: decl[3] });
  return line.replace(/^(\s*)export\s+/, "$1");
}

function transformModule(source, rel) {
  const imports = [];
  const exports = [];
  const out = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith("import ") || trimmed === "import") {
      let stmt = lines[i];
      while (!stmt.includes(";") && i + 1 < lines.length) {
        i += 1;
        stmt += `\n${lines[i]}`;
      }
      if (!stmt.includes(";")) throw new Error(`Unterminated import in ${rel}`);
      imports.push(parseImport(stmt.trim()));
      continue;
    }
    if (trimmed.startsWith("export ")) {
      out.push(rewriteExport(lines[i], exports));
      continue;
    }
    out.push(lines[i]);
  }
  return { code: out.join("\n").replace(/^\n+/, "").replace(/\s+$/, ""), imports, exports };
}

function resolveSpec(fromRel, spec) {
  if (!spec.startsWith(".")) throw new Error(`Only relative imports are bundled (${fromRel} → ${spec})`);
  const abs = resolve(dirname(join(root, fromRel)), spec);
  const rel = relative(root, abs).split("\\").join("/");
  if (!rel.startsWith("src/")) throw new Error(`Import escapes src/: ${rel}`);
  return rel;
}

function loadGraph(start) {
  const mods = new Map();
  const state = new Map();
  const order = [];

  function visit(rel) {
    const mark = state.get(rel);
    if (mark === "done") return;
    if (mark === "open") throw new Error(`Import cycle at ${rel}`);
    state.set(rel, "open");
    const source = readFileSync(join(root, rel), "utf8");
    const mod = transformModule(source, rel);
    mod.deps = mod.imports.map((item) => resolveSpec(rel, item.spec));
    for (const dep of mod.deps) visit(dep);
    mods.set(rel, mod);
    state.set(rel, "done");
    order.push(rel);
  }

  visit(start);
  return { mods, order };
}

function importLines(rel, mod) {
  const groups = new Map();
  for (const item of mod.imports) {
    const key = resolveSpec(rel, item.spec);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(...item.names);
  }
  return [...groups].map(([key, names]) => {
    const specs = names
      .map((name) => (name.imported === name.local ? name.local : `${name.imported}: ${name.local}`))
      .join(", ");
    return `const { ${specs} } = __mods[${JSON.stringify(key)}];`;
  });
}

function returnLine(exports) {
  if (!exports.length) return "";
  const fields = exports.map((item) => (item.exported === item.local ? item.local : `${item.exported}: ${item.local}`));
  return `\nreturn { ${fields.join(", ")} };`;
}

export function bundleModules() {
  const { mods, order } = loadGraph(entry);
  const parts = ["const __mods = Object.create(null);"];
  for (const rel of order) {
    const mod = mods.get(rel);
    const header = importLines(rel, mod);
    parts.push(
      [
        `// ${rel}`,
        `__mods[${JSON.stringify(rel)}] = (() => {`,
        header.join("\n"),
        mod.code,
        `${returnLine(mod.exports)}\n})();`,
      ]
        .filter((chunk) => chunk !== "")
        .join("\n"),
    );
  }
  return `${parts.join("\n\n")}\n`;
}

function stripOptionalFonts(html) {
  return html
    .replace(/<script\b[^>]*\bdata-optional-fonts\b[^>]*>[\s\S]*?<\/script>\s*/gi, "")
    .replace(/<link\b[^>]*(?:fonts\.googleapis\.com|fonts\.gstatic\.com)[^>]*>\s*/gi, "");
}

function jsonBlock(attrs, file) {
  const value = JSON.parse(readFileSync(join(root, file), "utf8"));
  return [`<script type="application/json" ${attrs}>`, escapeJsonForHtmlScript(JSON.stringify(value, null, 2)), "</script>"].join("\n");
}

function boardBlocks() {
  const index = {
    boards: [
      { id: "quarry", name: "Quarry", color: "#2231dd", src: ["quarry", "quarry-group"] },
      { id: "lumen", name: "Lumen", color: "#b45309", src: "lumen" },
    ],
  };
  return [
    `<script type="application/json" id="board-index">\n${escapeJsonForHtmlScript(JSON.stringify(index, null, 2))}\n</script>`,
    jsonBlock('id="board-data" data-project="quarry" data-color="#2231dd"', "data/sample.json"),
    jsonBlock('data-project="quarry-group"', "data/quarry-group.json"),
    jsonBlock('data-project="lumen" data-color="#b45309"', "data/lumen.json"),
  ].join("\n");
}

export function buildHtml() {
  let html = readFileSync(join(root, "index.html"), "utf8");
  html = html.replace('data-mermaid-default="on"', 'data-mermaid-default="off"');
  if (!html.includes('data-mermaid-default="off"')) {
    throw new Error("bundle must default Mermaid rendering off");
  }
  html = stripOptionalFonts(html);
  if (!html.includes('href="src/styles.css"')) throw new Error("index.html is missing src/styles.css");
  // Every local stylesheet, in page order, becomes one <style>.
  const sheet = /[ \t]*<link\b[^>]*href="(src\/[^"]+\.css)"[^>]*>\n?/g;
  const css = [...html.matchAll(sheet)].map(([, file]) => readFileSync(join(root, file), "utf8")).join("\n");
  let placed = false;
  html = html.replace(sheet, () => {
    if (placed) return "";
    placed = true;
    return `<style>\n${escapeStyle(css)}\n</style>\n`;
  });
  const moduleTag = '<script type="module" src="src/app.js"></script>';
  if (!html.includes(moduleTag)) throw new Error("index.html is missing the module script");
  const script = escapeScript(bundleModules());
  const block = [boardBlocks(), '<script type="module">', script.trimEnd(), "</script>"].join("\n");
  html = html.replace(moduleTag, block);
  if (html.includes("fonts.googleapis") || html.includes("fonts.gstatic")) {
    throw new Error("bundle still references Google Fonts");
  }
  if (html.includes('src="src/') || html.includes("href=\"src/")) {
    throw new Error("bundle still references a modular asset");
  }
  if (!html.includes('id="board-data"')) throw new Error("bundle is missing board-data");
  if (!html.includes('id="board-index"')) throw new Error("bundle is missing board-index");
  if (!html.includes('data-project="lumen"')) throw new Error("bundle is missing the second board");
  checkSyntax(script);
  if (!html.endsWith("\n")) html += "\n";
  return html;
}

function checkSyntax(script) {
  const dir = mkdtempSync(join(tmpdir(), "decision-board-bundle-"));
  const file = join(dir, "bundle.mjs");
  try {
    writeFileSync(file, script);
    const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
    if (result.status !== 0) {
      throw new Error(result.stderr || result.stdout || "bundled module failed the syntax check");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function isMain() {
  const entryArg = process.argv[1];
  if (!entryArg) return false;
  try {
    return realpathSync(entryArg) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return pathToFileURL(resolve(entryArg)).href === import.meta.url;
  }
}

if (isMain()) {
  const html = buildHtml();
  writeFileSync(join(root, "decision-board.html"), html);
}
