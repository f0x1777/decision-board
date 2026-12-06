import assert from "node:assert/strict";
import test from "node:test";
import { buildHtml, escapeJsonForHtmlScript } from "../scripts/bundle.mjs";

test("script JSON escapes </script and <!-- and still parses", () => {
  const raw = JSON.stringify({ a: "</script><script>alert(1)</script><!-- keep" });
  const escaped = escapeJsonForHtmlScript(raw);
  assert.equal(escaped.includes("</"), false);
  assert.equal(escaped.includes("<!--"), false);
  assert.equal(JSON.parse(escaped).a, "</script><script>alert(1)</script><!-- keep");
});

test("the single file inlines the board and makes no font or module request", () => {
  const html = buildHtml();
  assert.match(html, /<script type="application\/json" id="board-data"/);
  assert.match(html, /<script type="application\/json" id="board-index">/);
  assert.match(html, /data-project="lumen"/);
  assert.equal(html.includes("fonts.googleapis"), false);
  assert.equal(html.includes("fonts.gstatic"), false);
  assert.match(html, /data-mermaid-default="off"/);
  assert.equal(html.includes('src="https://cdn.jsdelivr.net'), false);
  assert.equal(html.includes('src="src/'), false);
  assert.equal(/^\s*import\s/m.test(html), false);
  const block = html.match(/<script type="application\/json" id="board-data"[^>]*>\n([\s\S]*?)\n<\/script>/);
  assert.ok(block, "board-data block");
  const board = JSON.parse(block[1]);
  assert.equal(board.project.id, "quarry");
  assert.ok(board.items.length > 0);
  const index = html.match(/<script type="application\/json" id="board-index">\n([\s\S]*?)\n<\/script>/);
  const boards = JSON.parse(index[1]).boards;
  assert.deepEqual(boards.map((row) => row.id), ["quarry", "lumen"]);
  assert.equal(boards[0].color, "#2231dd");
  assert.equal(boards[1].color, "#b45309");
  const lumen = html.match(/<script type="application\/json" data-project="lumen"[^>]*>\n([\s\S]*?)\n<\/script>/);
  assert.equal(JSON.parse(lumen[1]).project.id, "lumen");
  assert.equal(JSON.parse(lumen[1]).project.color, "#b45309");
  assert.match(html, /<style>/);
  assert.match(html, /system-ui/);
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(policy, "CSP meta");
  assert.match(policy[1], /default-src 'self'/);
  assert.match(policy[1], /script-src 'self' 'unsafe-inline' https:\/\/cdn\.jsdelivr\.net/);
  assert.match(policy[1], /style-src 'self' 'unsafe-inline'/);
  // Only GitHub and loopback are allowed for the optional inboxes.
  assert.match(policy[1], /connect-src 'self' https:\/\/api\.github\.com http:\/\/127\.0\.0\.1:\*;/);
  assert.equal(/https?:\/\//.test(policy[1].replace("https://cdn.jsdelivr.net", "").replace("https://api.github.com", "").replace("http://127.0.0.1:*", "")), false);
});
