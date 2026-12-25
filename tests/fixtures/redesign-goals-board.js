// A generic Spanish board for the Goals and Timeline screens.

const LANES = [
  { id: "a", name: "Plataforma", color: "#2563eb" },
  { id: "b", name: "Datos y catálogos de referencia", color: "#15803d" },
  { id: "c", name: "Sitio web", color: "#b45309" },
];

const task = (id, lane, status, start, due, title, extra = {}) => ({ id, kind: "task", title, status, sprint: "s1", lane, owner: "bot", start, due, ...extra });

export function goalsBoard({ long = false, locale = "es" } = {}) {
  const tail = long ? " con un nombre muy largo que tiene que partirse en varias líneas sin recortarse ni tapar nada de lo que sigue" : "";
  const items = [
    task("A-1", "a", "done", "2026-12-01", "2026-12-08", "Mover la base de prueba", { links: [{ type: "pr", number: 1, state: "merged" }] }),
    task("A-2", "a", "in_progress", "2026-12-02", "2026-12-12", `Reforzar el inicio de sesión${tail}`, { links: [{ type: "pr", number: 2, state: "open" }] }),
    task("A-3", "a", "blocked", "2026-12-10", "2026-12-24", "Publicar la versión pública"),
    task("A-4", "a", "todo", "2026-12-15", "2026-12-17", "Rotar la clave"),
    task("B-1", "b", "in_review", "2026-12-07", "2026-12-18", "Cargar el catálogo"),
    task("B-2", "b", "todo", "2026-12-16", "2026-12-31", `Cruzar los renglones${tail}`),
    task("B-3", "b", "todo", undefined, undefined, "Definir el alcance del histórico"),
    task("C-1", "c", "done", "2026-12-01", "2026-12-04", "Portada nueva"),
    task("C-2", "c", "todo", "2026-12-18", "2026-12-22", "Página de precios"),
    task("C-3", "c", "todo", "2026-12-28", "2026-12-30", "Blog"),
  ];
  return {
    project: { id: "goals-demo", name: "Demo", asOf: "2026-12-15T12:00:00Z", timezone: "UTC", locale },
    people: [{ id: "you", name: "Vos", type: "human" }, { id: "bot", name: "Agente", type: "agent" }],
    sprints: [{ id: "s1", name: "Diciembre 2026", start: "2026-12-01", length: "month" }],
    currentSprint: "s1",
    lanes: LANES,
    items,
    register: [
      { id: "D1", at: "2026-12-14T09:00:00Z", actor: "operator", kind: "decisión", text: `Congelar el alcance de la publicación${tail}.`, items: ["A-1"] },
      { id: "D2", at: "2026-12-11T10:00:00Z", actor: "bot", kind: "decision", text: "Cada cambio de datos lleva una nota para volver atrás.", items: ["B-1"], source: "https://example.org/politica" },
    ],
    activity: [{ id: "ans-A-3-1222-9346a1b3fd", at: "2026-12-13T09:00:00Z", actor: "you", item: "A-3", text: "respondió B · Publicar después", human: true }],
    repoActivity: [
      { type: "pr_opened", number: 2, at: "2026-12-12T10:00:00Z", lane: "a", title: `Reforzar el inicio de sesión${tail}` },
      { type: "pr_merged", number: 1, at: "2026-12-08T16:00:00Z", lane: "a", title: "Mover la base de prueba" },
      { type: "pr_merged", number: 3, at: "2026-12-01T16:00:00Z", lane: "a", title: "Portada" },
    ],
    panels: [
      { id: "riesgos", title: "Riesgos abiertos", kind: "table", columns: ["Riesgo", "Qué se hace", "Responsable"], rows: [["El proveedor de correo limita los envíos", `Se reparte en dos horarios${tail}`, "Agente"], ["La copia de seguridad no se probó", "Ensayo el viernes", "Vos"]], updatedAt: "2026-12-14" },
      { id: "plan", title: "Plan de la semana", kind: "list", items: ["Rotar la clave", "Probar la copia de seguridad"], description: "Lo que sigue en los próximos días." },
      { id: "nota", title: "Cómo se publica", kind: "text", text: "Primero a la prueba y después a producción.\n\n- Se revisa\n- Se publica" },
    ],
    goals: [
      { id: "cov", label: `Fuentes cubiertas${tail}`, unit: "%", baseline: 10, milestone: 70, final: 90, milestoneLabel: "Primera etapa", current: 40, previous: { value: 30, at: "2026-12-01" }, updatedAt: "2026-12-14", status: "on_track", lane: "a", note: "Medido con la corrida diaria." },
      { id: "err", label: "Errores por cada 100 pedidos", unit: "%", baseline: 14, target: 5, current: 13, previous: { value: 12 }, updatedAt: "2026-12-01", status: "behind", due: "2026-12-14" },
      { id: "items", label: "Renglones con precio", unit: "renglones", baseline: 0, target: 100000, current: 36421, updatedAt: "2026-12-13", status: "at_risk", lane: "b" },
      { id: "r3", label: "Pantallas revisadas", baseline: 0, target: 46, current: 46, updatedAt: "2026-12-15" },
      { id: "nps", label: "Satisfacción de quienes usan el producto", baseline: "sin datos", target: "alta", current: "media" },
      { id: "new", label: "Cuentas pagas", target: 20 },
    ],
  };
}
