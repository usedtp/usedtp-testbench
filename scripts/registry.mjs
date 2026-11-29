/*
 * Scenarios registered by modules: TestBench.register(moduleId, scenarios).
 *
 * Scenario: { id, title, summary, settings?: [{ module?, key, value }], setup(t) -> data, steps: [Step] }
 * Step:     { id, instruction, expected, prepare?(data, h), check?(data, h) -> { ok, detail } }
 */
const registry = new Map();

export function register(moduleId, scenarios) {
  const list = [].concat(scenarios ?? []);
  const seen = new Set();
  for (const s of list) {
    if (!s?.id || !s.title || typeof s.setup !== "function") throw new Error(`${moduleId}: a scenario needs id, title and setup`);
    if (seen.has(s.id)) throw new Error(`${moduleId}: two scenarios called ${s.id}`);
    seen.add(s.id);
    if (!s.steps?.length) throw new Error(`${moduleId}: scenario ${s.id} has no steps`);
    if (s.steps.some(st => !st.id || !st.instruction || !st.expected)) throw new Error(`${moduleId}: every step of ${s.id} needs id, instruction and expected`);
  }
  registry.set(moduleId, list);
}

export const scenariosOf = moduleId => registry.get(moduleId) ?? [];
export const scenarioModules = () => [...registry.keys()];
export const findScenario = (moduleId, id) => scenariosOf(moduleId).find(s => s.id === id) ?? null;
