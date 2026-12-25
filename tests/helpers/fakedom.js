// Just enough DOM for h() to build a view in node tests.
class Node {
  constructor(tag) {
    Object.assign(this, { tag, childNodes: [], attrs: {}, dataset: {}, style: { setProperty() {} }, className: "" });
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
  replaceChildren(...kids) { this.childNodes = []; this.append(...kids); }
  querySelector() { return null; }
  append(...kids) { this.childNodes.push(...kids.map((k) => (typeof k === "string" ? text(k) : k))); }
  cloneNode() { return this; }
  get textContent() { return this.data ?? this.childNodes.map((c) => c.textContent).join(""); }
  /** Every node below this one, and this one, whose dataset has `key` (equal to `value` when given). */
  find(key, value) {
    const own = key in this.dataset && (value === undefined || this.dataset[key] === value) ? [this] : [];
    return own.concat(this.childNodes.flatMap((c) => c.find(key, value)));
  }
}
const text = (data) => Object.assign(new Node("#text"), { data });

globalThis.Node = Node;
globalThis.document = { createElement: (tag) => new Node(tag), createElementNS: (_ns, tag) => new Node(tag), createTextNode: text };
globalThis.requestAnimationFrame = () => 0;
