// Opt-in UI tones. Off unless decision-board:sound is "on".
// Oscillators only — no samples, no network.

import { soundEnabled } from "./prefs.js";

let ctx = null;

function audio() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  return ctx;
}

/** Call from the click that caused the sound, so the context may start. */
export function armSound() {
  if (!soundEnabled()) return null;
  const ac = audio();
  if (ac && ac.state === "suspended") ac.resume();
  return ac;
}

function whenRunning(ac, fn) {
  if (ac.state === "running") fn();
  else if (ac.state === "suspended") ac.resume().then(() => ac.state === "running" && fn());
}

function tone(ac, time, freq, dur, gain) {
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, time);
  amp.gain.setValueAtTime(gain, time);
  amp.gain.exponentialRampToValueAtTime(0.0001, time + dur);
  osc.connect(amp);
  amp.connect(ac.destination);
  osc.start(time);
  osc.stop(time + dur + 0.02);
}

/** confirm · deny · landed · refused. No-ops when sound is off. */
export function playSound(kind) {
  if (!soundEnabled()) return;
  const ac = audio();
  if (!ac) return;
  whenRunning(ac, () => playNow(ac, kind));
}

function playNow(ac, kind) {
  const t = ac.currentTime;
  if (kind === "confirm") {
    tone(ac, t, 523, 0.07, 0.03);
    tone(ac, t + 0.08, 784, 0.11, 0.028);
  } else if (kind === "deny") {
    tone(ac, t, 196, 0.12, 0.035);
  } else if (kind === "landed") {
    tone(ac, t, 660, 0.06, 0.03);
  } else if (kind === "refused") {
    tone(ac, t, 146, 0.05, 0.04);
    tone(ac, t + 0.07, 110, 0.08, 0.035);
  }
}
