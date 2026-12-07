import assert from "node:assert/strict";
import test from "node:test";
import { clearOnboarded, isOnboarded, setOnboarded } from "../src/prefs.js";
import { onboardDocPath, readRemoteOnboarded, resetOnboardSync, writeRemoteOnboarded } from "../src/onboardsync.js";

function throwingStorage() {
  const boom = () => {
    throw new Error("disabled");
  };
  return { getItem: boom, setItem: boom, removeItem: boom };
}

function cookieJar() {
  let jar = new Map();
  return {
    get cookie() {
      return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(line) {
      const [pair, ...attrs] = line.split(/;\s*/u);
      const [k, v] = pair.split("=");
      if (attrs.some((a) => a === "Max-Age=0")) jar.delete(k);
      else jar.set(k, v);
    },
    reset() {
      jar = new Map();
    },
  };
}

test("a skipped tour is remembered by the cookie when localStorage is blocked", async () => {
  globalThis.localStorage = throwingStorage();
  globalThis.document = cookieJar();
  clearOnboarded();
  assert.equal(isOnboarded(), false);
  setOnboarded();
  assert.match(globalThis.document.cookie, /decision-board-onboarded=1/u);
  // A new page load: the in-memory flag is gone, only the cookie survives.
  const { isOnboarded: freshIsOnboarded } = await import(`../src/prefs.js?reload=${Date.now()}`);
  assert.equal(freshIsOnboarded(), true);
  clearOnboarded();
  assert.doesNotMatch(globalThis.document.cookie, /decision-board-onboarded=1/u);
  delete globalThis.document;
});

function fakeClaude({ uid = "u_abc", fail = false } = {}) {
  const docs = new Map();
  const db = {
    doc: (path) => ({
      get: async () => {
        if (fail) throw new Error("denied");
        return { exists: docs.has(path), data: () => docs.get(path) };
      },
      set: async (value) => {
        if (fail) throw new Error("denied");
        docs.set(path, value);
      },
    }),
    collection: () => ({}),
  };
  return {
    docs,
    claude: { use: async (name) => (name === "db" ? db : name === "user" ? { id: async () => uid } : null) },
  };
}

test("the tour flag is kept per person in the artifact database", async () => {
  resetOnboardSync();
  const { claude, docs } = fakeClaude();
  assert.equal(await readRemoteOnboarded(claude), false);
  assert.equal(await writeRemoteOnboarded(claude, () => "2026-12-07T00:00:00Z"), true);
  assert.deepEqual(docs.get(onboardDocPath("u_abc")), { onboarded: true, at: "2026-12-07T00:00:00Z" });
  assert.equal(await readRemoteOnboarded(claude), true);
  assert.equal(onboardDocPath("u_abc"), "data/users/u_abc/decision-board");
});

test("no host or a refusing database never throws and reads as not onboarded", async () => {
  resetOnboardSync();
  assert.equal(await readRemoteOnboarded(undefined), false);
  assert.equal(await writeRemoteOnboarded(undefined), false);
  resetOnboardSync();
  const { claude } = fakeClaude({ fail: true });
  assert.equal(await readRemoteOnboarded(claude), false);
  assert.equal(await writeRemoteOnboarded(claude), false);
});

test("a failed or identity-less connection is not cached, so a later write can retry", async () => {
  resetOnboardSync();
  const { claude: healthy, docs } = fakeClaude();
  let up = false;
  const claude = { use: (name) => (up ? healthy.use(name) : Promise.reject(new Error("host not ready"))) };
  assert.equal(await writeRemoteOnboarded(claude), false);
  up = true;
  assert.equal(await writeRemoteOnboarded(claude, () => "t"), true);
  assert.deepEqual(docs.get(onboardDocPath("u_abc")), { onboarded: true, at: "t" });

  resetOnboardSync();
  let uid = null;
  const anon = fakeClaude();
  const claude2 = { use: async (name) => (name === "user" ? { id: async () => uid } : anon.claude.use(name)) };
  assert.equal(await writeRemoteOnboarded(claude2), false);
  uid = "u_abc";
  assert.equal(await writeRemoteOnboarded(claude2, () => "t2"), true);
});

test("the remote lookup is capped by one deadline covering connection and read", async () => {
  resetOnboardSync();
  const { claude: inner } = fakeClaude();
  const slow = (value, ms) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
  const claude = {
    use: async (name) => {
      const target = await inner.use(name);
      if (name === "db") return slow(target, 1000);
      return { id: () => slow("u_abc", 1000) };
    },
  };
  const started = Date.now();
  assert.equal(await readRemoteOnboarded(claude), false);
  assert.ok(Date.now() - started < 1800, `took ${Date.now() - started}ms`);
});
