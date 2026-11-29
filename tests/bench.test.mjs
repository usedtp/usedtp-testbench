import assert from "node:assert/strict";
import { test } from "node:test";

const settings = new Map();
const calls = [];
const messages = new Map();
const docs = new Map();
const logger = {
  debug() {}, info() {}, warn() {}, unclear() {},
  error: (m, e) => calls.push(["error", m, e]),
  report: async (c, o) => { calls.push(["report", c, o]); return "logged"; },
  async guard(label, fn) { try { return await fn(); } catch (err) { this.error(`${label} failed`, err); return undefined; } }
};
const suites = new Map();
const loggerApi = { register: () => logger, selfTest: { suites: () => [...suites.keys()], runSuite: async id => suites.get(id)() } };
globalThis.foundry = { utils: { deepClone: v => structuredClone(v) } };
globalThis.game = {
  modules: { get: id => (id === "usedtp-logger" ? { api: loggerApi } : { version: "1.0.0", active: true }) },
  settings: { get: (m, k) => settings.get(`${m}.${k}`), set: async (m, k, v) => { settings.set(`${m}.${k}`, v); return v; } },
  user: { isGM: true, targets: new Set() },
  users: [],
  scenes: { viewed: { id: "home" }, get: () => null },
  actors: { get: id => docs.get(`Actor.${id}`) },
  messages
};
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
globalThis.fromUuidSync = u => docs.get(u) ?? null;
globalThis.ChatMessage = { implementation: { create: async d => { calls.push(["chat", d]); } } };

const registry = await import("../scripts/registry.mjs");
const history = await import("../scripts/history.mjs");
const session = await import("../scripts/session.mjs");
const { isTest } = await import("../scripts/istest.mjs");
const { runAll } = await import("../scripts/runner.mjs");

class FakeContext {
  created = [];
  track(doc) { this.created.push(doc); docs.set(doc.uuid, doc); return doc; }
  async scene(data) { return this.track({ ...data, id: "s1", uuid: "Scene.s1", documentName: "Scene", delete: async () => docs.delete("Scene.s1") }); }
  async actor(data) {
    const actor = {
      ...data, id: "a1", uuid: "Actor.a1", documentName: "Actor", effects: [], system: { attributes: { hp: { value: 30, temp: 0 } } },
      update: async u => { actor.system.attributes.hp.value = u["system.attributes.hp.value"]; },
      delete: async () => docs.delete("Actor.a1")
    };
    return this.track(actor);
  }
  async cleanup() { for (const d of this.created) await d.delete(); }
}
session.setRunnerLoader(async () => ({ TestContext: FakeContext }));

let hero;
const scenario = {
  id: "ff", title: "Friendly Fire", settings: [{ key: "warnMode", value: "both" }],
  async setup(t) { await t.scene(); hero = await t.actor({ name: "Test Fighter" }); return {}; },
  steps: [
    { id: "one", instruction: "do", expected: "see", check: (d, h) => ({ ok: h.cards("attack").length === 1 }) },
    { id: "two", instruction: "do", expected: "see" }
  ]
};
const card = id => ({ id, type: "attack", speaker: { scene: "s1" }, system: {}, rolls: [], delete: async () => messages.delete(id) });
const reset = () => { settings.clear(); settings.set("m.warnMode", "gm"); settings.set("usedtp-testbench.results", {}); messages.clear(); docs.clear(); calls.length = 0; };

test("register rejects a scenario without steps or with a repeated id", () => {
  assert.throws(() => registry.register("x", [{ id: "a", title: "A", setup() {}, steps: [] }]), /no steps/);
  assert.throws(() => registry.register("x", [scenario, scenario]), /two scenarios/);
});

test("a scenario forces settings, tags test documents, records verdicts and cleans up", async () => {
  reset();
  registry.register("m", [scenario]);
  await session.start("m", "ff");
  assert.equal(settings.get("m.warnMode"), "both");
  assert.equal(hero.flags["usedtp-testbench"].module, "m");
  assert.ok(isTest(hero));
  assert.equal((await session.check()).ok, false);

  messages.set("c1", card("c1"));
  assert.ok(session.noteMessage(messages.get("c1")));
  assert.equal(session.noteMessage({ id: "c9", speaker: { scene: "elsewhere" } }), false, "real cards are left alone");
  assert.equal((await session.check()).ok, true);
  await session.judge("pass");

  messages.set("c2", card("c2"));
  session.noteMessage(messages.get("c2"));
  hero.system.attributes.hp.value = 10;
  await session.resetStep();
  assert.equal(messages.has("c2"), false, "step card removed");
  assert.ok(messages.has("c1"), "earlier card kept");
  assert.equal(hero.system.attributes.hp.value, 30);

  await session.judge("fail", "wrong");
  const report = calls.find(c => c[0] === "report");
  assert.equal(report[2].comment, "wrong");
  assert.equal(report[2].context.step, "two");
  const results = settings.get("usedtp-testbench.results");
  assert.equal(history.scenarioStatus(results.m["1.0.0"].scenarios.ff, scenario), "fail");

  await session.end();
  assert.equal(settings.get("m.warnMode"), "gm", "setting restored");
  assert.equal(messages.size, 0);
  assert.equal(docs.size, 0);
  assert.equal(session.current(), null);
});

test("a setup left by a reload can still be removed", async () => {
  reset();
  await session.start("m", "ff");
  session.load();
  assert.equal(session.resumable(), false);
  await session.end();
  assert.equal(docs.size, 0);
  assert.equal(settings.get("m.warnMode"), "gm");
});

test("a setup error reaches the logger and leaves nothing behind", async () => {
  reset();
  registry.register("m", [{ ...scenario, id: "bad", async setup(t) { await t.scene(); throw new Error("boom"); } }]);
  await assert.rejects(session.start("m", "bad"), /boom/);
  assert.ok(calls.some(c => c[0] === "error" && c[1] === "scenario setup failed"));
  assert.equal(docs.size, 0);
  assert.equal(session.current(), null);
  registry.register("m", [scenario]);
});

test("run all records each suite, including one that throws", async () => {
  reset();
  suites.set("good", async () => ({ moduleId: "good", title: "Good", version: "1.0.0", passed: 3, failed: 0, skipped: null, steps: [] }));
  suites.set("broken", async () => { throw new Error("nope"); });
  const out = await runAll();
  assert.equal(out.length, 2);
  const results = settings.get("usedtp-testbench.results");
  assert.equal(results.good["1.0.0"].automated.passed, 3);
  assert.equal(results.broken["1.0.0"].automated.failed, 1);
  assert.ok(calls.some(c => c[0] === "error"));
  assert.ok(history.isVerified(results, "good", "1.0.0", []));
  assert.equal(history.isVerified(results, "good", "1.0.0", [scenario]), false);
});
