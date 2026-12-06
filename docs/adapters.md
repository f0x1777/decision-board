# Adapters

An adapter loads the board JSON, keeps the human overlay, and tells the UI when
either changes. The interface lives at the top of
[`src/store.js`](../src/store.js):

```text
load()                           -> state
subscribe(fn)                    -> unsubscribe()
confirm(itemId, object)          -> state
decide(itemId, decision, note)   -> state
answer(questionId, choice, text) -> state
addNote(itemId, text)            -> state
addAttachment(itemId, file)      -> state   overlay only
removeAttachment(itemId, id)     -> state
setStatus(itemId, status)        -> state
saveSprint(sprint)               -> state
reset()                          -> state   (optional)
```

Every method returns a promise. Build the resolved state with
`resolveState(board, overlay)` from `src/store.js` so every adapter merges the
same way.

To use a different adapter, change the one line in `src/app.js`:

```js
const store = createLocalStore(storeOptions());
```

`storeOptions` in `src/app.js` picks the board document in this order: the
inline `#board-data` JSON, then `?data=`, then `data/sample.json`. Pass
`{ board }` to skip the fetch. The adapter still does not write that document.
Analytics reads `repoActivity` from it and does not fetch pull requests or commits.

## Default: local

`createLocalStore({ url })` fetches the board JSON and keeps the overlay in the
first host that works:

1. `window.storage` (Claude artifacts, feature-detected: `get` and `set` are functions),
2. `localStorage`,
3. memory for this page only.

Nothing leaves the browser except when the human copies the answer export or
opens a prefilled GitHub issue. Open tabs that share `localStorage` stay in
sync through the `storage` event. Point the board at another file with
`?data=path/to/board.json` (same origin only).

The key stays `decision-board:overlay:<project.id>`. When the page falls
through to memory, it keeps a banner up so the human can copy answers before
closing. Agents read that export with [AGENTS-lite.md](AGENTS-lite.md). Host
details are in [HOSTS.md](HOSTS.md).

Good for a single operator, demos, and trying the contract. Agents cannot read
`localStorage` or a private `window.storage`, so the export is the handoff.

## Example: Claude Artifacts database (docs only, untested)

If you publish the board as a Claude Artifact with the `db` capability, the
page can keep the overlay in the artifact's shared database, where Claude can
read it back. This sketch follows the documented `claude.use("db")` API. It has
not been run; treat it as a starting point.

```js
// src/store-claude.js — untested sketch
import { canonical, jsonEqual, validateSprint } from "./model.js";
import { emptyOverlay, resolveState } from "./store.js";

export async function createClaudeStore({ url = "data/sample.json" } = {}) {
  const db = await window.claude?.use?.("db"); // null when the capability is unavailable
  if (!db) throw new Error("No shared database here. Use createLocalStore instead.");

  let board = null;
  let overlay = emptyOverlay();
  let state = null;
  const listeners = new Set();
  const doc = () => db.doc(`boards/${board.project.id}`);

  function emit() {
    state = resolveState(board, overlay);
    listeners.forEach((fn) => fn(state));
    return state;
  }

  async function push(kind, entry) {
    const next = { ...overlay, [kind]: [...overlay[kind], entry] };
    await doc().set(next);     // one writer at a time per document
    overlay = next;
    return emit();
  }

  const id = (p) => `${p}-${Date.now().toString(36)}`;
  const at = () => new Date().toISOString();

  return {
    async load() {
      board = await (await fetch(url, { cache: "no-store" })).json();
      const snap = await doc().get();
      overlay = snap.exists ? { ...emptyOverlay(), ...snap.data() } : emptyOverlay();
      doc().onSnapshot((s) => {   // subscribe once, never in render
        if (s.exists) { overlay = { ...emptyOverlay(), ...s.data() }; emit(); }
      });
      return emit();
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    confirm(itemId, object) {
      const item = state.items.find((i) => i.id === itemId);
      const pkg = state.packages.find((p) => p.id === item?.package);
      if (!pkg || !jsonEqual(object, pkg.object)) throw new Error("The object changed. Review it again.");
      return push("confirmations", { id: id("c"), item: itemId, at: at(), object: JSON.parse(canonical(object)) });
    },
    decide: (itemId, decision, note = "") => push("decisions", { id: id("d"), item: itemId, at: at(), decision, note }),
    answer: (question, choice, text = "") => push("answers", { id: id("a"), question, at: at(), choice, text }),
    addNote: (itemId, text) => push("notes", { id: id("n"), item: itemId, at: at(), text: String(text).trim() }),
    setStatus: (itemId, status) => push("statuses", { id: id("s"), item: itemId, at: at(), status }),
    saveSprint(sprint) {
      const errors = validateSprint(sprint);
      if (errors.length) throw new Error(errors.join(" "));
      return push("sprints", { id: id("p"), at: at(), sprint });
    },
  };
}
```

Notes for this adapter:

- `claude.use("db")` resolves asynchronously and can resolve to `null`; render
  the board read-only in that case.
- Declare the capability when publishing (`capabilities: { db: {} }`) and set
  rules so only the operator writes the overlay document.
- Values in the database are untrusted. The board already renders every string
  with `textContent` and only links `http(s)` URLs.

## Writing your own

Common targets: a JSON file in the repo the agents commit to, a GitHub issue
comment, a small HTTP endpoint, a SQLite file behind a tiny server. Keep two
rules:

1. **Never let the UI rewrite the board JSON.** Store human actions apart and
   merge with `resolveState`.
2. **Keep confirmations strict.** Store a deep copy of the object and compare
   with `jsonEqual` before acting.
