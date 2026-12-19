/* Datos sintéticos. Ids y carriles imitan los de Licitar; nada es real. */
window.DB = {
  now: "2026-12-19T18:20:00-03:00",
  sprint: { name: "Sprint 9", start: "2026-12-14", end: "2026-12-27", goal: 60, actual: 47, plannedToday: 52 },
  items: [
    { id: "CO-SALUD-FECHAS", kind: "decision", lane: "Fuentes de salud", title: "Fuentes de salud sin fecha de cierre",
      context: "41 fuentes publican licitaciones sin fecha de cierre. Con tu respuesta el agente las habilita hoy y el carril sigue.",
      deadline: "2026-12-19T21:00:00-03:00", blocks: 3, asked: "hace 3 h",
      options: [
        { key: "A", label: "Habilitar las 41 como «abierta sin fecha»", note: "Se ven todas; 9 pueden estar vencidas.", rec: true },
        { key: "B", label: "Habilitar sólo las 12 con fecha en el PDF", note: "Perdemos 29 fuentes por ahora." },
        { key: "C", label: "Dejarlas apagadas", note: "El carril queda en 31 %." } ] },
    { id: "CO-HETZNER-CI", kind: "confirm", lane: "Plataforma y CI", title: "Borrar 6 servidores de CI viejos",
      context: "Los 6 hosts no responden hace 9 días y no tienen runner registrado. Borrarlos corta el gasto mensual.",
      deadline: "2026-12-20T11:00:00-03:00", blocks: 1, asked: "hace 1 día", pkg: "pkg-ci-decommission",
      effect: "Borra 6 servidores y los saca del inventario.",
      irreversible: "Destruye los discos. No toma snapshot.",
      confirmText: "Confirmo tal cual pkg-ci-decommission" },
    { id: "CO-MIG-LOTE-14", kind: "confirm", lane: "Histórico", title: "Aplicar 4 migraciones a producción",
      context: "Habilitan el histórico de precios por renglón. Pasaron los gates 1 a 6 sobre el SHA indicado.",
      deadline: "2026-12-19T19:30:00-03:00", blocks: 2, asked: "hace 5 h", pkg: "pkg-mig-lote-14", late: false,
      effect: "Agrega 2 tablas y 2 funciones. No reescribe filas existentes.",
      irreversible: "Ninguna parte es destructiva. La reversión está escrita por archivo.",
      confirmText: "Confirmo tal cual pkg-mig-lote-14" },
    { id: "CO-PRECIOS-MONEDA", kind: "decision", lane: "Precios", title: "Moneda por defecto del histórico de precios",
      context: "El histórico muestra tres monedas. Falta elegir cuál se ve primero; las otras quedan a un toque.",
      deadline: "2026-12-21T12:00:00-03:00", blocks: 0, asked: "hace 1 día",
      options: [
        { key: "A", label: "Pesos, con USD MEP al lado", note: "Dato de muestra: 9 de cada 10 proveedores lo piden así.", rec: true },
        { key: "B", label: "USD oficial BNA" },
        { key: "C", label: "Pesos ajustados por IPC" } ] },
    { id: "CO-RUNNERS-EXCESO", kind: "decision", lane: "Plataforma y CI", title: "Qué hacer con la cola de CI en horas pico",
      context: "La cola espera 40 min en promedio entre las 15 y las 18. Eso frena el merge, que hoy rinde 4 por hora.",
      deadline: "2026-12-18T18:00:00-03:00", blocks: 2, asked: "hace 1 día", overdue: true,
      options: [
        { key: "A", label: "Sumar 2 runners con crédito gratis", note: "Cuesta 0 hasta el 28 dic.", rec: true },
        { key: "B", label: "Partir los tests en 3 grupos", note: "Una semana de trabajo." },
        { key: "C", label: "No hacer nada" } ] }
  ],
  answered: [
    { id: "CO-AFIP-RETRY", answer: "B", at: "14:02", ack: "claude leyó 14:03 · aplicado 14:41", sent: true },
    { id: "CO-BLOG-PUBLICAR", answer: "Confirmo tal cual pkg-blog-12", at: "11:15", ack: "codex leyó 11:16 · en ejecución", sent: true },
    { id: "CO-SNOMED-FASE-A", answer: "A", at: "09:48", ack: "sin lectura todavía · reintento en 30 s", sent: false }
  ],
  lanes: [
    { name: "Histórico", done: 31, review: 6, blocked: 4, total: 52, plan: 55, blockers: [{ who: "Vos", what: "Aplicar 4 migraciones", ref: "CO-MIG-LOTE-14" }], trust: { kind: "medido", text: "Conteo de issues cerrados", at: "18:07", links: 31 } },
    { name: "Renglones y catálogos", done: 19, review: 5, blocked: 2, total: 44, plan: 45, blockers: [{ who: "Agente codex", what: "Carga de catálogo, 2 PRs en review", ref: "#9127" }], trust: { kind: "medido", text: "Conteo de issues cerrados", at: "18:07", links: 19 } },
    { name: "Fuentes de salud", done: 12, review: 3, blocked: 6, total: 39, plan: 42, blockers: [{ who: "Vos", what: "Fuentes sin fecha de cierre", ref: "CO-SALUD-FECHAS" }], trust: { kind: "medido", text: "Fuentes activas con ingesta en 24 h", at: "17:50", links: 12 } },
    { name: "Fuentes: operaciones", done: 22, review: 2, blocked: 0, total: 33, plan: 60, blockers: [], trust: { kind: "estimado", text: "Sin medición propia; sale de los issues", at: "18:07", links: 22 } },
    { name: "Plataforma y CI", done: 27, review: 4, blocked: 5, total: 41, plan: 70, blockers: [{ who: "Vos", what: "Cola de CI en horas pico", ref: "CO-RUNNERS-EXCESO" }, { who: "Vos", what: "Borrar servidores viejos", ref: "CO-HETZNER-CI" }], trust: { kind: "medido", text: "Espera de la cola de merge, 7 días", at: "18:00", links: 8 } },
    { name: "Inversores y métricas", done: 8, review: 1, blocked: 0, total: 16, plan: 50, blockers: [], trust: { kind: "medido", text: "SELECT agregado a la base de producción", at: "18:07", links: 4 } },
    { name: "Precios", done: 14, review: 3, blocked: 1, total: 36, plan: 44, blockers: [{ who: "Vos", what: "Moneda por defecto", ref: "CO-PRECIOS-MONEDA" }], trust: { kind: "estimado", text: "Cobertura de renglones no medida todavía", at: "18:07", links: 14 } },
    { name: "Búsqueda y aprendizaje", done: 10, review: 2, blocked: 0, total: 28, plan: 38, blockers: [], trust: { kind: "estimado", text: "Sin medición propia", at: "18:07", links: 10 } }
  ],
  merged: [12,58,64,72,81,69,14,9,77,88,83,71,92,64],
  mergedStart: "2026-12-06",
  mergedTarget: 100,
  stages: [
    { key: "Implementando", n: 23, stuck: 2 },
    { key: "En review", n: 17, stuck: 3 },
    { key: "CI", n: 31, stuck: 4 },
    { key: "Cola de merge", n: 9, stuck: 1 },
    { key: "Mergeados hoy", n: 64, stuck: 0 }
  ],
  perHour: [2,1,0,0,0,0,1,3,5,6,8,7,9,6,7,5,4,4,3,7,8,0,0,0],
  hourNow: 18,
  stuck: [
    { pr: "#9140", stage: "CI", age: "3 h 10 min", why: "Esperando un runner libre", who: "Cola de CI", level: "warn" },
    { pr: "#9133", stage: "CI", age: "2 h 40 min", why: "Test de contrato falla en 2 de 5 intentos", who: "Agente claude", level: "bad" },
    { pr: "#9119", stage: "En review", age: "5 h", why: "Falta la segunda review de otra familia", who: "Agente codex", level: "warn" },
    { pr: "#9102", stage: "Cola de merge", age: "1 h 50 min", why: "Conflicto con la migración #9099", who: "Agente claude", level: "bad" },
    { pr: "#9088", stage: "Implementando", age: "1 día", why: "Lease sin actividad hace 8 h", who: "Sin dueño activo", level: "warn" }
  ],
  pkg: {
    id: "pkg-mig-lote-14", title: "Aplicar 4 migraciones a producción", lane: "Histórico",
    asked: "19 dic 13:12", deadline: "19 dic 19:30", ask: "¿Confirmás aplicar este lote a producción?",
    object: [
      ["Operación", "Aplicar 4 archivos de supabase/migrations al proyecto de producción, uno por uno, con el wrapper que registra el ledger."],
      ["Proyecto", "Producción (Brasil)"],
      ["Commit", "9f3c2a1 sobre staging, PR de promoción #9150"],
      ["Archivos", "20261219_histo_precios_tabla · 20261219_histo_precios_rpc · 20261219_renglones_idx · 20261219_moneda_ref"]
    ],
    effect: "Agrega 2 tablas y 2 funciones. El código de main sigue funcionando sin cambios.",
    irreversible: "No borra ni reescribe nada. Si algo sale mal, la reversión está escrita por archivo.",
    rollback: "Ejecutar los 4 archivos de reversión en orden inverso. Tiempo estimado: 6 min.",
    hash: "sha256:3b1f0c7e9a4d58e2c6a1f7d09b3e4c52a8d6e1f4b7c90a23d5e8f6b1c4a7d932",
    preflight: [
      { ok: true, t: "Replay desde cero con pgTAP en base aislada" },
      { ok: true, t: "CI requerida en verde en los 4 PR" },
      { ok: true, t: "Reviews sobre el commit exacto" },
      { ok: true, t: "Ledger esperado y objetos inexistentes en destino" },
      { ok: true, t: "Backup de las tablas afectadas, restauración ensayada" },
      { ok: true, t: "Reversión escrita para cada archivo" },
      { ok: false, t: "Ventana de tráfico bajo: empieza a las 19:30 y todavía no llegó" }
    ]
  },
  why: [
    ["Una sola lista de lo que te espera", "Hoy hay 13 pedidos en una bandeja con panel de propiedades de 260 px. Acá cada uno ocupa una tarjeta con una oración de contexto."],
    ["La opción recomendada va primera", "Elegís con un toque. Antes había que abrir el pedido, leer el objeto y buscar el botón."],
    ["Lo irreversible se ve sin abrir nada", "El objeto exacto queda plegado; lo que no se puede deshacer queda a la vista junto al botón."],
    ["Responder saca el pedido al instante", "Con deshacer por 10 segundos. Evita ver pendientes que ya contestaste."],
    ["Estado de envío visible", "Muestra si tu respuesta llegó a Vercel Board y si un agente la leyó."],
    ["Cada carril dice qué lo frena y quién", "En lugar de seis columnas de conteos, una barra y una causa."],
    ["Señal de confianza por carril", "Distingue un número medido de uno estimado y enlaza la evidencia."],
    ["Fechas en el gráfico", "Los merges por día llevan fecha, meta y promedio de 7 días."],
    ["Dónde se traba el flujo", "Un PR trabado nombra el motivo y a quién le toca."],
    ["Un paquete se lee de arriba abajo", "Objeto, efecto, parte irreversible, reversión, controles previos y hash, en ese orden."]
  ]
};
