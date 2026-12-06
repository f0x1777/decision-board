// Browser-only flags. The board JSON is never written.
// A thrown storage (private mode, some canvases) falls back to this session.

const ONBOARD_KEY = "decision-board:onboarded";
const SOUND_KEY = "decision-board:sound";
const CHECK_KEY = "decision-board:checklist";

const memory = { onboarded: false, sound: false, check: { dismissed: false, inbox: false, sent: false } };

function readRaw(key) {
  try {
    return { ok: true, value: localStorage.getItem(key) };
  } catch {
    return { ok: false, value: null };
  }
}

function writeRaw(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function isOnboarded() {
  if (memory.onboarded) return true;
  const raw = readRaw(ONBOARD_KEY);
  if (!raw.ok) return false;
  return raw.value === "1";
}

export function setOnboarded() {
  memory.onboarded = true;
  writeRaw(ONBOARD_KEY, "1");
}

export function clearOnboarded() {
  memory.onboarded = false;
  writeRaw(ONBOARD_KEY, null);
}

export function soundEnabled() {
  const raw = readRaw(SOUND_KEY);
  if (!raw.ok) return memory.sound;
  return raw.value === "on";
}

export function setSoundEnabled(on) {
  memory.sound = Boolean(on);
  writeRaw(SOUND_KEY, on ? "on" : "off");
}

function checkMemory() {
  return { ...memory.check };
}

export function readChecklist() {
  const raw = readRaw(CHECK_KEY);
  if (!raw.ok) return checkMemory();
  if (!raw.value) return { dismissed: false, inbox: false, sent: false };
  try {
    const parsed = JSON.parse(raw.value);
    return {
      dismissed: parsed.dismissed === true,
      inbox: parsed.inbox === true,
      sent: parsed.sent === true,
    };
  } catch {
    return { dismissed: false, inbox: false, sent: false };
  }
}

export function writeChecklist(patch) {
  const next = { ...readChecklist(), ...patch };
  memory.check = next;
  writeRaw(CHECK_KEY, JSON.stringify(next));
  return next;
}

export function noteChecklist(key) {
  const cur = readChecklist();
  if (cur[key]) return cur;
  return writeChecklist({ [key]: true });
}

/** Needs-you count in the tab title. Zero stays unbadged. */
export function formatTitle(count, viewTitle, projectName) {
  const badge = count > 0 ? `(${count}) ` : "";
  return `${badge}${viewTitle} · ${projectName}`;
}

/**
 * Overview checklist. Confirmations and notes count only from this browser's
 * overlay (`human` activity), not from history in the board file.
 */
export function checklistItems(state, flags) {
  const human = (state?.activity || []).filter((entry) => entry?.human);
  const decided = human.some((entry) => {
    const text = entry.text || "";
    return text.startsWith("confirmed ") || text.startsWith("decided:") || text.startsWith("said not yet") || text.startsWith("answered ");
  });
  const noted = human.some((entry) => entry.kind === "note");
  return [
    { id: "inbox", label: "Open Inbox", done: Boolean(flags.inbox), href: "#inbox" },
    { id: "decide", label: "Confirm or decide once", done: decided, href: "#inbox" },
    { id: "note", label: "Leave a note", done: noted, href: "#inbox" },
    { id: "send", label: "Send answers to the agent", done: Boolean(flags.sent) },
  ];
}
