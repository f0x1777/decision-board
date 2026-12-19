// The board JSON skeleton the wizard writes. Pure: `today` is a YYYY-MM-DD string.

const WELCOME = {
  en: {
    tagline: "Questions and approvals for my agents",
    title: "Confirm the board works",
    summary: "Answer this question to see the answer reach your agent",
    lede: "This is the first card your agent filed. Pick an option, then ask the agent to read the answer.",
    prompt: "Did this card appear on your board?",
    yes: "Yes, it works",
    yesDetail: "The agent will close this card.",
    no: "No, something is off",
    noDetail: "Say what you saw in a note; the agent will investigate.",
  },
  es: {
    tagline: "Preguntas y aprobaciones para mis agentes",
    title: "Confirmá que el tablero funciona",
    summary: "Respondé esta pregunta y mirá cómo la respuesta llega a tu agente",
    lede: "Es la primera tarjeta que cargó tu agente. Elegí una opción y pedile al agente que lea la respuesta.",
    prompt: "¿Apareció esta tarjeta en tu tablero?",
    yes: "Sí, funciona",
    yesDetail: "El agente va a cerrar esta tarjeta.",
    no: "No, hay algo mal",
    noDetail: "Contá en una nota qué viste; el agente lo va a investigar.",
  },
};

export function boardJson(o, today) {
  const t = WELCOME[o.locale] || WELCOME.en;
  const at = `${today}T00:00:00Z`;
  const sprintId = `s-${today.slice(0, 7)}`;
  const project = {
    id: o.id,
    name: o.name,
    tagline: t.tagline,
    operator: "you",
    timezone: "UTC",
    locale: o.locale,
    updatedAt: at,
  };
  if (o.host === "github") {
    project.repo = `https://github.com/${o.owner}/${o.repo}`;
    project.github = { owner: o.owner, repo: o.repo, tokenless: true };
  }
  if (o.host === "vercel") project.api = { base: "/api" };
  const board = {
    version: 1,
    project,
    currentSprint: sprintId,
    sprints: [{ id: sprintId, name: `${today.slice(0, 7)}`, start: today, length: 2 }],
    lanes: [{ id: "main", name: o.locale === "es" ? "Principal" : "Main", color: "#2231dd" }],
    people: [
      { id: "you", name: o.locale === "es" ? "Vos" : "You", kind: "human", role: o.locale === "es" ? "Operador" : "Operator", initials: "Y", color: "ink" },
      { id: "agent", name: "agent", kind: "agent", role: "Agent", lane: "main", initials: "A", color: "#2231dd" },
    ],
    items: [
      {
        id: "WELCOME-1",
        askedAt: at,
        kind: "decision",
        title: t.title,
        summary: t.summary,
        lede: t.lede,
        lane: "main",
        owner: "agent",
        agent: "agent",
        sprint: sprintId,
        status: "todo",
        needs: "you",
        question: "q-welcome-1",
      },
    ],
    questions: [
      {
        id: "q-welcome-1",
        item: "WELCOME-1",
        askedBy: "agent",
        askedAt: at,
        prompt: t.prompt,
        options: [
          { id: "yes", label: t.yes, detail: t.yesDetail },
          { id: "no", label: t.no, detail: t.noDetail },
        ],
        recommended: "yes",
      },
    ],
  };
  if (o.host === "local") board.localInbox = { port: o.port };
  return board;
}

export function boardsIndex(o) {
  return { boards: [{ id: o.id, name: o.name, src: `data/${o.id}.json` }] };
}
