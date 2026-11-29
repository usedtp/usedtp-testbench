/*
 * Results per module version, as plain data:
 *   results[moduleId][version] = { automated: { passed, failed, skipped, at }, scenarios: { id: { at, steps: { stepId: { verdict, at } } } } }
 */
function entry(results, moduleId, version) {
  const m = (results[moduleId] ??= {});
  return (m[version] ??= { scenarios: {} });
}

export function recordAutomated(results, summary, at = Date.now()) {
  entry(results, summary.moduleId, summary.version).automated = {
    passed: summary.passed, failed: summary.failed, skipped: summary.skipped ?? null, at
  };
  return results;
}

export function recordStep(results, { moduleId, version, scenarioId, stepId, verdict }, at = Date.now()) {
  const e = entry(results, moduleId, version);
  const s = (e.scenarios[scenarioId] ??= { steps: {} });
  s.steps[stepId] = { verdict, at };
  s.at = at;
  return results;
}

/** "pass", "fail", "partial" (some steps not passed) or "none". */
export function scenarioStatus(record, scenario) {
  const verdicts = scenario.steps.map(st => record?.steps?.[st.id]?.verdict);
  if (verdicts.includes("fail")) return "fail";
  if (verdicts.every(v => v === "pass")) return "pass";
  return verdicts.some(Boolean) ? "partial" : "none";
}

/** Verified: the automated suite passes and every scenario has been walked with all steps passed. */
export function isVerified(results, moduleId, version, scenarios) {
  const e = results?.[moduleId]?.[version];
  const a = e?.automated;
  if (!a || a.failed || a.skipped || !a.passed) return false;
  return scenarios.every(s => scenarioStatus(e.scenarios?.[s.id], s) === "pass");
}
