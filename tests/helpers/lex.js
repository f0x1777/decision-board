// offset-aware mini lexer
export function lex(s, base = 0) {
  const out = []; let i = 0; const n = s.length;
  const push = (type, v, a, b, x) => out.push({ type, v, a: base + a, b: base + b, ...x });
  while (i < n) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && s[i + 1] === "/") { while (i < n && s[i] !== "\n") i++; continue; }
    if (c === "/" && s[i + 1] === "*") { i = s.indexOf("*/", i + 2) + 2; continue; }
    if (c === '"' || c === "'") { let j = i + 1, v = ""; while (j < n && s[j] !== c) { if (s[j] === "\\") { v += s[j + 1] === "n" ? "\n" : s[j + 1]; j += 2; } else v += s[j++]; } push("str", v, i, j + 1, { exprs: [] }); i = j + 1; continue; }
    if (c === "`") {
      let j = i + 1, v = ""; const exprs = []; const inner = [];
      while (j < n && s[j] !== "`") {
        if (s[j] === "\\") { v += s[j + 1] === "n" ? "\n" : s[j + 1]; j += 2; continue; }
        if (s[j] === "$" && s[j + 1] === "{") {
          let d = 1, k = j + 2;
          while (k < n && d) { if (s[k] === "`") { k++; while (k < n && s[k] !== "`") k += s[k] === "\\" ? 2 : 1; } else if (s[k] === "{") d++; else if (s[k] === "}") d--; k++; }
          exprs.push(s.slice(j + 2, k - 1)); inner.push([s.slice(j + 2, k - 1), j + 2]); v += "{}"; j = k; continue;
        }
        v += s[j++];
      }
      push("str", v, i, j + 1, { exprs }); i = j + 1;
      for (const [src, at] of inner) { push("p", "(", at, at); out.push(...lex(src, base + at)); push("p", ")", at, at); }
      continue;
    }
    if (c === "/") { const p = out[out.length - 1]; if (!p || (p.type === "p" && !/[)\]}]/.test(p.v)) || /^(return|typeof)$/.test(p.v)) { let j = i + 1, cls = false; while (j < n) { if (s[j] === "\\") j += 2; else { if (s[j] === "[") cls = true; else if (s[j] === "]") cls = false; else if (s[j] === "/" && !cls) break; j++; } } j++; while (/[a-z]/.test(s[j])) j++; push("re", "", i, j); i = j; continue; } }
    const id = /^[A-Za-z_$][\w$]*/.exec(s.slice(i, i + 80)); if (id) { push("id", id[0], i, i + id[0].length); i += id[0].length; continue; }
    const m = /^(===|!==|==|!=|=>|\?\?|\?\.|&&|\|\||\+=|.)/.exec(s.slice(i, i + 3)); push("p", m[0], i, i + m[0].length); i += m[0].length;
  }
  return out;
}
