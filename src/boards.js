// Find the boards for this page. Inline JSON wins, so a single file never fetches.

import { parseManifest, sameOriginBoardUrl } from "./catalog.js";

function inlineBoards(doc) {
  const map = new Map();
  for (const el of doc.querySelectorAll('script[type="application/json"][data-project]')) {
    const id = el.getAttribute("data-project")?.trim();
    if (!id || map.has(id)) continue;
    map.set(id, el.textContent || "");
  }
  return map;
}

function fail(message, inline) {
  const err = new Error(message);
  err.inline = Boolean(inline);
  return err;
}

function oneSource(src, entry, inline, baseHref) {
  if (inline.has(src)) return { src, text: inline.get(src) };
  if (inline.has(entry.id) && src === entry.src) return { src, text: inline.get(entry.id) };
  const url = sameOriginBoardUrl(src, baseHref);
  if (!url) throw fail(`Project ${entry.id} source ${src} is not on this origin.`, false);
  return { src, url };
}

function entriesFromManifest(manifest, inline, baseHref, inlineError) {
  const rows = parseManifest(manifest);
  if (!rows.length) throw fail("The board index has no projects.", inlineError);
  return rows.map((entry) => {
    const list = Array.isArray(entry.src) ? entry.src : [entry.src];
    const sources = list.map((src) => oneSource(src, entry, inline, baseHref));
    if (sources.length === 1 && sources[0].text != null) return { ...entry, text: sources[0].text };
    if (sources.length === 1) return { ...entry, url: sources[0].url };
    return { ...entry, sources };
  });
}

/**
 * Board sources, first match wins:
 * 1. `#board-index` plus optional `[data-project]` blocks
 * 2. two or more `[data-project]` blocks
 * 3. `#board-data` (one project, no fetch)
 * 4. `?data=` (one project)
 * 5. `?boards=`
 * 6. `boards.json`, then `data/sample.json`
 */
export async function discoverBoards(doc, loc, fetchImpl = globalThis.fetch.bind(globalThis)) {
  const inline = inlineBoards(doc);
  const indexText = doc.getElementById("board-index")?.textContent?.trim() ?? "";
  if (indexText) {
    let manifest;
    try {
      manifest = JSON.parse(indexText);
    } catch (err) {
      throw fail(`The board index is not valid JSON (${err.message}).`, true);
    }
    const boards = entriesFromManifest(manifest, inline, loc.href, true);
    return { boards, single: boards.length < 2 };
  }

  if (inline.size > 1) {
    const boards = [...inline].map(([id, text]) => ({ id, name: id, src: id, text }));
    return { boards, single: false };
  }

  const lone = doc.getElementById("board-data")?.textContent?.trim() ?? "";
  if (lone) return { boards: [{ id: null, name: null, src: "board-data", text: lone }], single: true };

  const params = new URL(loc.href).searchParams;
  const data = params.get("data");
  if (data) {
    const url = sameOriginBoardUrl(data, loc.href);
    if (!url) throw fail("The data parameter must stay on this origin.", false);
    return { boards: [{ id: null, name: null, src: data, url }], single: true };
  }

  const boardsParam = params.get("boards");
  if (boardsParam) {
    const url = sameOriginBoardUrl(boardsParam, loc.href);
    if (!url) throw fail("The boards parameter must stay on this origin.", false);
    const res = await fetchImpl(url, { cache: "no-store" });
    if (!res.ok) throw fail(`Could not load ${url} (${res.status}).`, false);
    let manifest;
    try {
      manifest = await res.json();
    } catch (err) {
      throw fail(`The board index is not valid JSON (${err.message}).`, false);
    }
    const boards = entriesFromManifest(manifest, inline, loc.href, false);
    return { boards, single: boards.length < 2 };
  }

  const auto = sameOriginBoardUrl("boards.json", loc.href);
  if (auto) {
    try {
      const res = await fetchImpl(auto, { cache: "no-store" });
      if (res.ok) {
        let manifest;
        try {
          manifest = await res.json();
        } catch (err) {
          throw fail(`boards.json is not valid JSON (${err.message}).`, false);
        }
        const rows = parseManifest(manifest);
        if (rows.length) {
          const boards = entriesFromManifest({ boards: rows }, inline, loc.href, false);
          return { boards, single: boards.length < 2 };
        }
      }
    } catch (err) {
      if (err.inline != null) throw err;
      /* a missing index falls through to the sample board */
    }
  }

  const sample = sameOriginBoardUrl("data/sample.json", loc.href);
  return { boards: [{ id: null, name: null, src: "data/sample.json", url: sample || "data/sample.json" }], single: true };
}
