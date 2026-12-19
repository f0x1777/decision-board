(function () {
  "use strict";
  var D = window.DB, NOW = new Date(D.now);
  var main = document.getElementById("main");
  var state = { pending: D.items.slice(), answered: D.answered.slice(), history: {} };
  var dfDay = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" });
  var dfWd = new Intl.DateTimeFormat("es-AR", { weekday: "short" });
  var dfTime = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function mark(n) { return '<button type="button" class="why-mark" data-why-n="' + n + '" aria-label="Ver el cambio ' + n + ' y su motivo">' + n + "</button>"; }
  function dur(ms) {
    var m = Math.round(Math.abs(ms) / 60000);
    if (m < 60) return m + " min";
    var h = Math.floor(m / 60), r = m % 60;
    if (h < 24) return h + " h" + (r ? " " + r + " min" : "");
    return Math.round(h / 24) + " d";
  }
  function deadline(it) {
    var d = new Date(it.deadline), diff = d - NOW;
    var sameDay = d.toDateString() === NOW.toDateString();
    var when = (sameDay ? "hoy" : dfWd.format(d) + " " + dfDay.format(d)) + " " + dfTime.format(d);
    if (diff < 0) return { cls: "bad", text: "Vencida hace " + dur(diff) + " (" + when + ")" };
    if (diff < 4 * 3600e3) return { cls: "warn", text: "Vence " + when + ", en " + dur(diff) };
    return { cls: "", text: "Vence " + when };
  }

  /* ---------- Para vos ---------- */
  function card(it) {
    var dl = deadline(it), h = "";
    h += '<li class="card' + (dl.cls === "bad" ? " late" : "") + '" data-id="' + it.id + '">';
    h += '<div class="card-top"><span class="mono" translate="no">' + it.id + '</span><span aria-hidden="true">·</span><span>' + esc(it.lane) + "</span>";
    h += '<span class="chip ' + dl.cls + '">' + dl.text + "</span>";
    if (it.blocks) h += '<span class="chip">Frena ' + it.blocks + (it.blocks === 1 ? " ítem" : " ítems") + "</span>";
    h += '<span class="mute">Pedido ' + it.asked + "</span></div>";
    h += "<h3>" + esc(it.title) + "</h3><p class=\"ctx\">" + esc(it.context) + "</p>";
    if (it.kind === "decision") {
      h += '<ul class="opts" aria-label="Opciones para ' + it.id + '">';
      it.options.forEach(function (o, i) {
        h += '<li><button type="button" class="opt' + (o.rec ? " rec" : "") + '" data-answer="' + it.id + '" data-key="' + o.key + '">' +
          '<span class="k" aria-hidden="true">' + o.key + "</span><span><b>" + esc(o.label) + "</b>" + (o.rec ? ' <span class="chip acc">Recomendada</span>' : "") +
          (o.note ? '<span class="note">' + esc(o.note) + "</span>" : "") + '</span><span class="go" aria-hidden="true">Elegir</span></button></li>';
      });
      h += "</ul>";
    } else {
      h += '<p class="effect"><b>Qué pasa:</b> ' + esc(it.effect) + "</p>";
      h += '<p class="irrev"><b>No se puede deshacer:</b> ' + esc(it.irreversible) + "</p>";
      h += '<div class="confirm-row"><button type="button" class="btn primary" data-confirm="' + it.id + '">' + esc(it.confirmText) + '</button>' +
        '<a href="#/paquete" class="btn ghost" style="display:inline-flex;align-items:center;text-decoration:none">Ver objeto exacto y controles</a></div>';
    }
    h += "</li>";
    return h;
  }
  function renderPara() {
    var p = state.pending, today = p.filter(function (i) { return new Date(i.deadline) - NOW < 6 * 3600e3; }).length;
    var blocks = p.reduce(function (a, i) { return a + (i.blocks || 0); }, 0);
    var h = '<div class="page-head"><h1>Para vos</h1></div>';
    h += '<p class="summary" id="summary"><span><b class="num">' + p.length + "</b> te esperan</span><span><b class=\"num\">" + today + "</b> vencen en menos de 6 h o ya vencieron</span><span>Tu demora frena <b class=\"num\">" + blocks + "</b> ítems de trabajo</span></p>";
    if (!p.length) h += '<div class="empty"><h2>No hay nada para vos</h2><p class="mute">Cuando un agente necesite tu decisión, aparece acá con su plazo.</p></div>';
    else {
      var sorted = p.slice().sort(function (a, b) { return new Date(a.deadline) - new Date(b.deadline); });
      h += '<ol class="queue">' + sorted.map(card).join("") + "</ol>";
    }
    h += '<section class="answered" aria-labelledby="ans-h"><h2 id="ans-h">Respondidas hoy (' + state.answered.length + ")</h2><ul>";
    state.answered.forEach(function (a) {
      h += '<li><span class="mono" translate="no">' + a.id + "</span><span>" + esc(a.answer.length > 3 ? "Confirmaste" : "Elegiste " + a.answer) + " a las " + a.at + '</span><span class="chip ' + (a.sent ? "ok" : "warn") + '">' + (a.sent ? "Enviada" : "Sin enviar") + '</span><span class="mute">' + esc(a.ack) + "</span></li>";
    });
    h += "</ul></section>";
    main.innerHTML = h;
    document.getElementById("nav-count").textContent = p.length;
    document.getElementById("nav-count").setAttribute("aria-label", p.length + " pendientes");
  }
  function respond(id, label, text) {
    var idx = state.pending.findIndex(function (i) { return i.id === id; });
    if (idx < 0) return;
    var it = state.pending.splice(idx, 1)[0];
    renderRoute();
    var t = toast(text + " en " + id + ".", function () {
      clearTimeout(timer); state.pending.splice(idx, 0, it); removeToast(t); renderRoute();
    });
    var timer = setTimeout(function () {
      removeToast(t);
      state.answered.unshift({ id: id, answer: label, at: dfTime.format(new Date()), ack: "esperando lectura de un agente", sent: true });
      if (current() === "para-vos") renderRoute();
    }, 10000);
  }
  function toast(msg, undo) {
    var el = document.createElement("div"); el.className = "toast";
    el.innerHTML = "<span>" + esc(msg) + '</span><button type="button" class="btn">Deshacer</button>';
    el.querySelector("button").addEventListener("click", undo);
    document.getElementById("toasts").appendChild(el); return el;
  }
  function removeToast(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }

  /* ---------- Progreso ---------- */
  function pct(l) { return Math.round(l.done / l.total * 100); }
  function renderProgreso() {
    var S = D.sprint, h = '<div class="page-head"><h1>Progreso</h1></div>';
    h += '<p class="summary">' + esc(S.name) + ", del 14 al 27 de dic. Hoy es el día 6 de 14.</p>";
    h += '<div class="grid2"><section class="panel goalbar" aria-labelledby="g-h"><h2 id="g-h">Meta del sprint contra lo real</h2>' +
      '<div class="big">' + S.actual + ' % <span class="mute" style="font-size:1rem;font-weight:500">hecho de ' + S.goal + ' % meta</span></div>' +
      '<div class="track" role="img" aria-label="Real ' + S.actual + ' por ciento, esperado hoy ' + S.plannedToday + ' por ciento, meta ' + S.goal + ' por ciento"><i class="seg-done" style="width:' + S.actual + '%"></i><span class="mark" style="left:' + S.plannedToday + '%"></span></div>' +
      '<p class="mute">La línea negra marca lo esperado hoy: ' + S.plannedToday + ' %. Vas ' + (S.plannedToday - S.actual) + ' puntos atrás.</p></section>';
    var blockedMe = D.lanes.reduce(function (a, l) { return a + l.blockers.filter(function (b) { return b.who === "Vos"; }).length; }, 0);
    h += '<section class="panel" aria-labelledby="b-h"><h2 id="b-h">Qué frena y a quién le toca</h2><div class="big">' + blockedMe + '</div><p>bloqueos esperan una respuesta tuya. <a href="#/para-vos">Ir a Para vos</a></p>' +
      '<p class="mute" style="margin-top:8px">Los otros bloqueos son de agentes (' + D.lanes.reduce(function (a, l) { return a + l.blockers.filter(function (b) { return b.who !== "Vos"; }).length; }, 0) + ") y se ven en cada carril.</p></section></div>";
    h += '<section class="panel" style="margin-top:16px" aria-labelledby="l-h"><h2 id="l-h">Carriles</h2><div class="legend"><span style="--c:var(--accent)">Hecho</span><span style="--c:#8c95f0">En review</span><span style="--c:var(--bad)">Bloqueado</span><span style="--c:var(--ink)">Esperado hoy</span></div><ul class="lanes">';
    D.lanes.forEach(function (l, i) {
      var p = pct(l), d = p - l.plan, rv = Math.round(l.review / l.total * 100), bk = Math.round(l.blocked / l.total * 100);
      h += '<li class="lane"><div class="nm">' + esc(l.name) + "</div>" +
        '<div class="bar"><div class="track" role="img" aria-label="' + esc(l.name) + ': ' + p + ' por ciento hecho, ' + rv + ' en review, ' + bk + ' bloqueado, esperado ' + l.plan + '"><i class="seg-done" style="width:' + p + '%"></i><i class="seg-review" style="left:' + p + '%;width:' + rv + '%"></i><i class="seg-block" style="left:' + (p + rv) + '%;width:' + bk + '%"></i><span class="mark" style="left:' + l.plan + '%"></span></div></div>' +
        '<div class="pc"><b>' + p + '&nbsp;%</b><span class="delta ' + (d < -5 ? "bad" : d >= 0 ? "ok" : "mid") + '">' + (d >= 0 ? "+" : "−") + Math.abs(d) + " pts vs. esperado</span></div>" +
        '<div class="blk">' + (l.blockers.length ? l.blockers.map(function (b) { return "<div><b>" + esc(b.who) + ":</b> " + esc(b.what) + ' <span class="mono" translate="no">' + esc(b.ref) + "</span></div>"; }).join("") : '<span class="mute">Nada lo frena</span>') + "</div>" +
        '<div class="trust"><span class="chip ' + (l.trust.kind === "medido" ? "ok" : "warn") + '">' + (l.trust.kind === "medido" ? "Medido" : "Estimado") + "</span> " + esc(l.trust.text) + " · " + l.trust.at + " · <a href=\"#/progreso\">" + l.trust.links + " enlaces de evidencia</a></div></li>";
    });
    h += "</ul></section>";
    h += '<section class="panel" id="merged" style="margin-top:16px" aria-labelledby="m-h"><h2 id="m-h">PRs mergeados por día</h2><p class="mute">Del 6 al 19 de dic. Barras: cada día. Línea: promedio móvil de 7 días. Punteada: meta de ' + D.mergedTarget + " por día.</p>" + mergedChart() +
      '<details><summary>Ver los datos como tabla</summary><table class="table"><thead><tr><th>Día</th><th>Mergeados</th></tr></thead><tbody>' + D.merged.map(function (v, i) { var d = dayAt(i); return "<tr><td>" + dfWd.format(d) + " " + dfDay.format(d) + '</td><td class="tabular">' + v + (i === D.merged.length - 1 ? " (parcial)" : "") + "</td></tr>"; }).join("") + "</tbody></table></details></section>";
    main.innerHTML = h;
  }
  function dayAt(i) { var d = new Date(D.mergedStart + "T12:00:00-03:00"); d.setDate(d.getDate() + i); return d; }
  function mergedChart() {
    var W = 720, H = 260, L = 36, B = 40, T = 12, R = 8, n = D.merged.length, max = 120;
    var bw = (W - L - R) / n, y = function (v) { return T + (H - T - B) * (1 - v / max); };
    var s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-labelledby="mc-t"><title id="mc-t">PRs mergeados por día del 6 al 19 de diciembre, con promedio de 7 días y meta de ' + D.mergedTarget + "</title>";
    [0, 40, 80, 120].forEach(function (v) { s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#ebe9e1"/><text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + "</text>"; });
    D.merged.forEach(function (v, i) {
      var x = L + i * bw + 5, w = bw - 10, d = dayAt(i), wk = d.getDay() === 0 || d.getDay() === 6, last = i === n - 1;
      s += '<rect x="' + x + '" y="' + y(v) + '" width="' + w + '" height="' + (y(0) - y(v)) + '" rx="3" fill="' + (last ? "url(#hatch)" : wk ? "#aab0f0" : "#2231dd") + '"' + (last ? ' stroke="#2231dd"' : "") + "/>";
      s += '<text x="' + (x + w / 2) + '" y="' + (y(v) - 5) + '" text-anchor="middle" style="font-weight:600;fill:#1b1b18">' + v + "</text>";
      s += '<text x="' + (x + w / 2) + '" y="' + (H - 22) + '" text-anchor="middle">' + dfDay.format(d).replace(" de ", " ") + '</text><text x="' + (x + w / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + dfWd.format(d) + "</text>";
    });
    s += '<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" fill="#2231dd"/><rect x="3" width="3" height="6" fill="#fff"/></pattern></defs>';
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(D.mergedTarget) + '" y2="' + y(D.mergedTarget) + '" stroke="#1b1b18" stroke-dasharray="5 4"/><text x="' + (W - R) + '" y="' + (y(D.mergedTarget) - 5) + '" text-anchor="end" style="fill:#1b1b18;font-weight:600">Meta ' + D.mergedTarget + "</text>";
    var pts = [];
    for (var i = 6; i < n - 1; i++) { var a = D.merged.slice(i - 6, i + 1).reduce(function (p, c) { return p + c; }, 0) / 7; pts.push((L + i * bw + bw / 2) + "," + y(a)); }
    s += '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#a31d12" stroke-width="3"/>';
    var last7 = Math.round(D.merged.slice(6, 13).reduce(function (p, c) { return p + c; }, 0) / 7);
    s += "</svg>";
    return s;
  }

  /* ---------- Flujo ---------- */
  function renderFlujo() {
    var cur = D.perHour[D.hourNow], h = '<div class="page-head"><h1>Flujo</h1></div><p class="summary">Estado de los PRs a las ' + dfTime.format(NOW) + " del 19 de dic.</p>";
    h += '<section class="panel" aria-labelledby="st-h"><h2 id="st-h">PRs en vuelo por etapa</h2><div class="stages" role="list">';
    D.stages.forEach(function (s) { h += '<div class="stage" role="listitem"><div class="n">' + s.n + '</div><div class="lbl">' + s.key + "</div>" + (s.stuck ? '<div style="margin-top:6px"><span class="chip warn">' + s.stuck + (s.stuck === 1 ? " trabado" : " trabados") + "</span></div>" : "") + "</div>"; });
    h += "</div></section>";
    var avg = (D.perHour.slice(8, 20).reduce(function (a, b) { return a + b; }, 0) / 12).toFixed(1).replace(".", ",");
    h += '<section class="panel" style="margin-top:16px" aria-labelledby="th-h"><h2 id="th-h">Merges por hora, últimas 24 h</h2><div class="rate"><span class="big">' + cur + '</span><span>por hora ahora</span><span class="mute">Promedio de 08 a 20: ' + avg + " por hora. Meta: 5 a 10 por hora.</span></div>" + hourChart() + "</section>";
    h += '<section class="panel stuck-panel" style="margin-top:16px" aria-labelledby="sk-h"><h2 id="sk-h">Dónde está trabado</h2><table class="table"><thead><tr><th>PR</th><th>Etapa</th><th>Hace</th><th>Motivo</th><th>Le toca a</th></tr></thead><tbody>';
    D.stuck.forEach(function (r) { h += '<tr><td class="mono" translate="no">' + r.pr + "</td><td>" + r.stage + '</td><td class="tabular">' + r.age + "</td><td>" + esc(r.why) + '</td><td><span class="chip ' + r.level + '">' + esc(r.who) + "</span></td></tr>"; });
    h += "</tbody></table></section>";
    main.innerHTML = h;
  }
  function hourChart() {
    var W = 720, H = 220, L = 30, B = 28, T = 10, R = 8, n = 24, max = 12, bw = (W - L - R) / n, y = function (v) { return T + (H - T - B) * (1 - v / max); };
    var s = '<svg class="chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-labelledby="hc-t"><title id="hc-t">Merges por hora en las últimas 24 horas con la banda objetivo de 5 a 10 por hora</title>';
    s += '<rect x="' + L + '" y="' + y(10) + '" width="' + (W - L - R) + '" height="' + (y(5) - y(10)) + '" fill="#e3f2e8"/><text x="' + (L + 4) + '" y="' + (y(10) + 14) + '" style="fill:#14532d;font-weight:600">Banda objetivo 5 a 10</text>';
    [0, 4, 8, 12].forEach(function (v) { s += '<text x="' + (L - 6) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + v + "</text>"; });
    D.perHour.forEach(function (v, i) {
      var x = L + i * bw + 3, w = bw - 6, fut = i > D.hourNow, cl = v >= 5 ? "#14532d" : "#7a3b06";
      if (!fut) s += '<rect x="' + x + '" y="' + y(v) + '" width="' + w + '" height="' + Math.max(y(0) - y(v), 1) + '" rx="2" fill="' + cl + '"/>';
      if (i % 3 === 0) s += '<text x="' + (x + w / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + String(i).padStart(2, "0") + ":00</text>";
      if (i === D.hourNow) s += '<text x="' + (x + w / 2) + '" y="' + (y(v) - 5) + '" text-anchor="middle" style="font-weight:700">ahora</text>';
    });
    s += "</svg><p class=\"legend\"><span style=\"--c:#14532d\">Dentro o sobre la meta</span><span style=\"--c:#7a3b06\">Bajo la meta</span></p>";
    return s;
  }

  /* ---------- Paquete ---------- */
  function renderPaquete() {
    var P = D.pkg, h = '<div class="page-head"><h1>' + esc(P.title) + "</h1></div>";
    h += '<p class="summary"><span class="mono" translate="no">' + P.id + "</span><span>" + esc(P.lane) + "</span><span>Pedido " + P.asked + "</span><span class=\"chip warn\">Vence " + P.deadline + "</span></p>";
    h += '<div class="pkg-grid"><div class="stack">';
    h += '<section class="panel" aria-labelledby="o-h"><h2 id="o-h">Objeto exacto</h2><dl class="obj">' + P.object.map(function (r) { return "<dt>" + r[0] + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("") + "</dl></section>";
    h += '<section class="panel" aria-labelledby="e-h"><h2 id="e-h">Qué cambia</h2><p style="margin-top:6px">' + esc(P.effect) + '</p><p class="irrev" style="margin-top:12px"><b>Parte irreversible:</b> ' + esc(P.irreversible) + '</p><h3 style="margin-top:14px">Reversión</h3><p>' + esc(P.rollback) + "</p></section>";
    h += '<section class="panel" aria-labelledby="p-h"><h2 id="p-h">Controles previos</h2><ul class="pre">' + P.preflight.map(function (c) { return '<li><span class="ic ' + (c.ok ? "ok" : "no") + '" aria-hidden="true">' + (c.ok ? "✓" : "!") + "</span><span><span class=\"sr\" style=\"position:absolute;left:-999px\">" + (c.ok ? "Pasó: " : "Pendiente: ") + "</span>" + esc(c.t) + "</span></li>"; }).join("") + "</ul></section>";
    h += '<section class="panel" aria-labelledby="h-h"><h2 id="h-h">Huella del paquete</h2><p class="mute" style="margin:6px 0">Si el objeto cambia, la huella cambia y la confirmación deja de valer.</p><div class="hash" translate="no">' + P.hash + "</div></section></div>";
    h += '<aside class="panel sticky" aria-labelledby="c-h"><h2 id="c-h">' + esc(P.ask) + '</h2><p class="mute" style="margin:8px 0 14px">Tu confirmación queda atada a la huella de arriba. El tablero la envía a Vercel Board y un agente la lee.</p><button type="button" class="btn primary" style="width:100%" data-confirm="CO-MIG-LOTE-14">Confirmo tal cual ' + P.id + '</button><p class="mute" style="margin-top:10px;font-size:.875rem">El último control espera la ventana de las 19:30. Podés confirmar antes; el agente aplica cuando abre.</p></aside></div>';
    main.innerHTML = h;
  }

  /* ---------- router y overlay ---------- */
  var routes = { "para-vos": renderPara, progreso: renderProgreso, flujo: renderFlujo, paquete: renderPaquete };
  function current() { var r = (location.hash || "").replace("#/", ""); return routes[r] ? r : "para-vos"; }
  function renderRoute() {
    var r = current(); routes[r]();
    document.querySelectorAll(".nav a").forEach(function (a) { a.toggleAttribute("aria-current", a.dataset.route === r); if (a.dataset.route === r) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    document.title = { "para-vos": "Para vos", progreso: "Progreso", flujo: "Flujo", paquete: "Paquete" }[r] + " · Decision Board v3 (maqueta)";
    addMarks();
  }
  function addMarks() {
    var spec = {
      "para-vos": [["#summary", 1], [".card", 2], [".card .irrev", 3], [".card .opts", 4], [".answered", 5]],
      progreso: [[".lane", 6], [".trust", 7], ["#merged", 8]],
      flujo: [[".stuck-panel", 9]],
      paquete: [[".pkg-grid .panel", 10]]
    }[current()] || [];
    spec.forEach(function (p) {
      var el = main.querySelector(p[0]); if (!el) return;
      el.classList.add("has-why"); el.insertAdjacentHTML("afterbegin", mark(p[1]));
    });
  }
  window.addEventListener("hashchange", function () { renderRoute(); main.focus({ preventScroll: true }); window.scrollTo(0, 0); });
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-answer]");
    if (b) { respond(b.dataset.answer, b.dataset.key, "Elegiste " + b.dataset.key); return; }
    b = e.target.closest("[data-confirm]");
    if (b) {
      var id = b.dataset.confirm, it = state.pending.find(function (i) { return i.id === id; });
      if (it) respond(id, it.confirmText, "Confirmaste " + it.pkg); else { var t = toast("Confirmaste pkg-mig-lote-14. Se envió a Vercel Board.", function () { removeToast(t); }); setTimeout(function () { removeToast(t); }, 6000); }
      return;
    }
    b = e.target.closest("[data-why-n]");
    if (b) { openWhy(+b.dataset.whyN); }
  });
  var panel = document.getElementById("why-panel"), tog = document.getElementById("why-toggle");
  var list = document.getElementById("why-list");
  list.innerHTML = D.why.map(function (w) { return "<li><b>" + esc(w[0]) + "</b><span>" + esc(w[1]) + "</span></li>"; }).join("");
  function setWhy(on) { panel.hidden = !on; tog.setAttribute("aria-pressed", on); document.body.classList.toggle("show-why", on); }
  function openWhy(n) { setWhy(true); var li = list.children[n - 1]; if (li) { li.scrollIntoView({ block: "nearest" }); li.style.background = "var(--accent-soft)"; setTimeout(function () { li.style.background = ""; }, 1500); } }
  tog.addEventListener("click", function () { setWhy(panel.hidden); });
  document.getElementById("why-close").addEventListener("click", function () { setWhy(false); tog.focus(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) { setWhy(false); tog.focus(); } });
  if (/[?&]why=1/.test(location.search)) setWhy(true);
  renderRoute();
})();
