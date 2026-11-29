import { MODULE_ID, log } from "./diag.mjs";
import { findScenario } from "./registry.mjs";
import { recordStep } from "./history.mjs";

/*
 * One scenario at a time, in the GM's browser. The state is saved in a world setting, so a setup left behind by a
 * reload (or by Keep setup) can still be removed.
 *
 * Sandbox actors, scenes and tokens are made with usedtp Logger's self-test helpers (TestContext).
 */

let state = null;   // saved
let live = null;    // { t, data, snapshot }: this browser only, lost on reload

export const runnerUrl = "../../usedtp-logger/scripts/selftest.mjs";
let loadRunner = () => import(runnerUrl);
/** Tests swap in a fake runner. */
export function setRunnerLoader(fn) { loadRunner = fn; }

export const current = () => state;
export const resumable = () => !!(state && live);

const save = () => game.settings.set(MODULE_ID, "session", state ? foundry.utils.deepClone(state) : {});

export function load() {
  const saved = game.settings.get(MODULE_ID, "session");
  state = saved?.scenarioId ? foundry.utils.deepClone(saved) : null;
  live = null;
}

export const scenarioNow = () => (state ? findScenario(state.moduleId, state.scenarioId) : null);
export const stepNow = () => scenarioNow()?.steps[state.index] ?? null;

const testActors = () => (state?.uuids ?? []).map(u => fromUuidSync(u, { strict: false })).filter(d => d?.documentName === "Actor");

/** What a step's prepare() and check() get. */
function helpers() {
  return {
    t: live.t,
    /** Chat cards made by this scenario, oldest first, optionally of one type. */
    cards: type => state.messages.map(id => game.messages.get(id)).filter(m => m && (!type || m.type === type)),
    target: (...tokens) => {
      for (const tk of [...game.user.targets]) tk.setTarget(false, { releaseOthers: false });
      for (const d of tokens) d.object?.setTarget(true, { releaseOthers: false });
    },
    control: token => token.object?.control({ releaseOthers: true })
  };
}

/** Does this chat message come from the running test? */
export function belongs(message) {
  if (!state) return false;
  const s = message.speaker ?? {};
  if (s.scene && s.scene === state.sceneId) return true;
  return !!s.actor && state.uuids.includes(`Actor.${s.actor}`);
}

export function noteMessage(message) {
  if (!live || !belongs(message) || state.messages.includes(message.id)) return false;
  state.messages.push(message.id);
  save();
  return true;
}

async function forceSettings(scenario) {
  for (const s of scenario.settings ?? []) {
    const module = s.module ?? state.moduleId;
    const before = game.settings.get(module, s.key);
    state.settings.push({ module, key: s.key, before });
    await save();
    await game.settings.set(module, s.key, s.value);
  }
}

/** Build the setup for a scenario. Returns true when the first step is ready. */
export async function start(moduleId, scenarioId) {
  if (state) throw new Error("A test setup is already in place. End it first.");
  const scenario = findScenario(moduleId, scenarioId);
  if (!scenario) throw new Error(`no scenario ${moduleId}/${scenarioId}`);
  const { TestContext } = await loadRunner();
  state = {
    moduleId, scenarioId, version: game.modules.get(moduleId)?.version ?? "?", index: 0, kept: false,
    uuids: [], messages: [], settings: [], sceneId: null, previousScene: game.scenes.viewed?.id ?? null, verdicts: {}
  };
  const t = new TestContext(MODULE_ID);
  const flags = { [MODULE_ID]: { module: moduleId }, usedtp: { test: true } };
  const track = t.track.bind(t);
  t.track = doc => { if (doc?.uuid) state.uuids.push(doc.uuid); return track(doc); };
  const actor = t.actor.bind(t);
  t.actor = data => actor({ ...data, flags: { ...(data.flags ?? {}), ...flags } });
  const scene = t.scene.bind(t);
  t.scene = async (data = {}) => {
    const made = await scene({ name: `Test Bench: ${scenario.title}`, flags, ...data });
    state.sceneId = made.id;
    return made;
  };
  live = { t, data: null, snapshot: null };
  try {
    await forceSettings(scenario);
    live.data = await scenario.setup(t);
    await save();
    await beginStep();
    return true;
  } catch (err) {
    log().error("scenario setup failed", err, { module: moduleId, scenario: scenarioId });
    await end();
    throw err;
  }
}

function snapshot() {
  return {
    messages: [...state.messages],
    actors: testActors().map(a => ({
      uuid: a.uuid,
      hp: a.system?.attributes?.hp?.value,
      temp: a.system?.attributes?.hp?.temp ?? 0,
      effects: [...(a.effects ?? [])].map(e => e.id)
    }))
  };
}

async function beginStep() {
  const step = stepNow();
  if (!step) return;
  live.snapshot = snapshot();
  if (step.prepare) await step.prepare(live.data, helpers());
}

/** Undo what happened during this step (chat cards, HP, effects) and prepare it again. */
export async function resetStep() {
  if (!live?.snapshot) return;
  const before = live.snapshot;
  for (const id of state.messages.filter(id => !before.messages.includes(id))) await game.messages.get(id)?.delete();
  state.messages = [...before.messages];
  for (const a of before.actors) {
    const actor = fromUuidSync(a.uuid, { strict: false });
    if (!actor) continue;
    const added = [...(actor.effects ?? [])].map(e => e.id).filter(id => !a.effects.includes(id));
    if (added.length) await actor.deleteEmbeddedDocuments("ActiveEffect", added);
    if (a.hp !== undefined) await actor.update({ "system.attributes.hp.value": a.hp, "system.attributes.hp.temp": a.temp });
  }
  await save();
  await beginStep();
}

/** Run the step's automatic check, if it has one. */
export async function check() {
  const step = stepNow();
  if (!step?.check || !live) return null;
  try {
    const result = await step.check(live.data, helpers());
    return { ok: !!result?.ok, detail: result?.detail ?? "" };
  } catch (err) {
    log().error("scenario check failed", err, { module: state.moduleId, scenario: state.scenarioId, step: step.id });
    return { ok: false, detail: `The check itself failed: ${err.message}` };
  }
}

/** State of the test, attached to Fail and Note reports. */
export function context() {
  const step = stepNow();
  const since = live?.snapshot?.messages ?? [];
  return {
    module: state.moduleId, version: state.version, scenario: state.scenarioId, step: step?.id ?? null,
    messageId: state.messages.filter(id => !since.includes(id)).at(-1),
    cards: state.messages.filter(id => !since.includes(id)).map(id => game.messages.get(id)).filter(Boolean).map(m => ({
      id: m.id, type: m.type, targets: (m.system?.targets ?? []).map(d => d.name),
      rolls: (m.rolls ?? []).map(r => r.total), flags: m.flags?.[state.moduleId] ?? null
    })),
    actors: testActors().map(a => ({
      name: a.name, hp: a.system?.attributes?.hp?.value, statuses: [...(a.statuses ?? [])],
      effects: [...(a.effects ?? [])].map(e => e.name),
      disposition: game.scenes.get(state.sceneId)?.tokens.find(tk => tk.actorId === a.id)?.disposition
    })),
    targets: [...(game.user.targets ?? [])].map(tk => tk.name),
    settings: state.settings.map(s => ({ module: s.module, key: s.key, value: game.settings.get(s.module, s.key) }))
  };
}

/** Pass, fail or skip the current step and move on. Fail sends a report. */
export async function judge(verdict, comment = "") {
  const step = stepNow();
  if (!step) return null;
  const results = foundry.utils.deepClone(game.settings.get(MODULE_ID, "results") ?? {});
  recordStep(results, { moduleId: state.moduleId, version: state.version, scenarioId: state.scenarioId, stepId: step.id, verdict });
  await game.settings.set(MODULE_ID, "results", results);
  state.verdicts[step.id] = verdict;
  const outcome = verdict === "fail" ? await log().report("error", { comment, context: context() }) : null;
  log().info("step judged", { module: state.moduleId, scenario: state.scenarioId, step: step.id, verdict });
  state.index += 1;
  await save();
  if (live) await beginStep();
  return outcome;
}

/** A note on the current step: sends a report, stays on the step. */
export function note(comment) {
  return log().report("unclear", { comment, context: context() });
}

/** Leave the setup in place for exploring. */
export async function keep() {
  if (!state) return;
  state.kept = true;
  await save();
}

/** Remove everything the scenario made and put settings and the view back. */
export async function end() {
  if (!state) return;
  const done = state;
  const problems = [];
  const attempt = async (what, fn) => {
    try { await fn(); } catch (err) { problems.push(what); log().error(`could not ${what}`, err); }
  };
  for (const tk of [...(game.user.targets ?? [])]) tk.setTarget(false, { releaseOthers: false });
  for (const id of done.messages) await attempt(`delete chat card ${id}`, async () => game.messages.get(id)?.delete());
  if (live) await attempt("run the sandbox cleanup", () => live.t.cleanup());
  // After a reload there is no sandbox object left: go back by hand.
  const previous = game.scenes.get(done.previousScene);
  if (previous && game.scenes.viewed?.id === done.sceneId) await attempt("return to the previous scene", () => previous.view());
  for (const uuid of [...done.uuids].reverse()) {
    await attempt(`delete ${uuid}`, async () => fromUuidSync(uuid, { strict: false })?.delete());
  }
  for (const s of [...done.settings].reverse()) await attempt(`restore ${s.module}.${s.key}`, () => game.settings.set(s.module, s.key, s.before));
  state = null;
  live = null;
  await save();
  return problems;
}
