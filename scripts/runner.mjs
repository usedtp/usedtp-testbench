import { MODULE_ID, log } from "./diag.mjs";
import { recordAutomated } from "./history.mjs";
import { current } from "./session.mjs";

/* Run all automated: every self-test registered with usedtp Logger, one after another, with its own runner. */

let running = false;
export const isRunning = () => running;

export const loggerApi = () => game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

export async function runAll(ids) {
  const api = loggerApi();
  if (!game.user.isGM || running || current()) return null;
  const list = ids ?? api?.selfTest?.suites() ?? [];
  if (!list.length) return [];
  running = true;
  const summaries = [];
  try {
    for (const id of list) {
      let summary;
      try {
        summary = await api.selfTest.runSuite(id);
      } catch (err) {
        log().error("self-test could not run", err, { module: id });
        summary = { moduleId: id, title: id, version: game.modules.get(id)?.version ?? "?", passed: 0, failed: 1, skipped: null, steps: [{ name: "run", pass: false, error: err.message }] };
      }
      summaries.push(summary);
      const results = foundry.utils.deepClone(game.settings.get(MODULE_ID, "results") ?? {});
      await game.settings.set(MODULE_ID, "results", recordAutomated(results, summary));
    }
    await whisper(summaries);
  } finally {
    running = false;
  }
  return summaries;
}

async function whisper(summaries) {
  const rows = summaries.map(r => {
    const status = r.skipped ? `skipped (${esc(r.skipped)})` : r.failed ? `<b>${r.failed} failed</b>, ${r.passed} passed` : `${r.passed} passed`;
    const fails = (r.steps ?? []).filter(s => !s.pass).map(s => `<li>${esc(s.name)}: ${esc(s.error)}</li>`).join("");
    return `<li>${esc(r.title)} ${esc(r.version)}: ${status}${fails ? `<ul>${fails}</ul>` : ""}</li>`;
  }).join("");
  await ChatMessage.implementation.create({
    content: `<b>Test Bench: automated tests</b><ul>${rows}</ul>`,
    whisper: game.users.filter(u => u.isGM).map(u => u.id),
    speaker: { alias: "usedtp Test Bench" }
  });
}
