import { MODULE_ID, log } from "./diag.mjs";
import { scenarioModules, scenariosOf } from "./registry.mjs";
import { scenarioStatus, isVerified } from "./history.mjs";
import * as session from "./session.mjs";
import { runAll, isRunning, loggerApi } from "./runner.mjs";

/* The Test Bench window (list of modules and scenarios) and the step panel. GM only. */

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const L = (key, data) => (data ? game.i18n.format(`TBENCH.${key}`, data) : game.i18n.localize(`TBENCH.${key}`));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
const date = at => (at ? new Date(at).toLocaleDateString() : "");
const button = (action, label, data = "", disabled = false) => `<button type="button" data-tb="${action}" ${data}${disabled ? " disabled" : ""}>${esc(label)}</button>`;

/** Plain HTML window: subclasses give body() and handle(action, dataset). */
class TextWindow extends ApplicationV2 {
  async _renderHTML() {
    const el = document.createElement("div");
    el.className = "tbench";
    el.innerHTML = this.body();
    el.querySelectorAll("[data-tb]").forEach(b => b.addEventListener("click", ev => {
      ev.preventDefault();
      if (this.busy) return;
      this.busy = true;
      log().guard(`${b.dataset.tb} button`, () => this.handle(b.dataset.tb, b.dataset))
        .finally(() => { this.busy = false; refresh(); });
    }));
    return el;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }
}

class BenchWindow extends TextWindow {
  static DEFAULT_OPTIONS = {
    id: "usedtp-testbench", window: { title: "TBENCH.title", icon: "fa-solid fa-vial", resizable: true },
    position: { width: 540, height: 560 }
  };

  body() {
    const results = game.settings.get(MODULE_ID, "results") ?? {};
    const suites = loggerApi()?.selfTest?.suites() ?? [];
    const ids = [...new Set([...suites, ...scenarioModules()])].filter(id => game.modules.get(id)?.active).sort();
    const state = session.current();
    const running = isRunning();
    const top = state
      ? `<p class="tbench-warn">${esc(L(state.kept ? "kept" : session.resumable() ? "inProgress" : "leftOver", { name: session.scenarioNow()?.title ?? state.scenarioId }))}</p>
         ${session.resumable() && !state.kept ? button("panel", L("openPanel")) : ""}${button("end", L("remove"))}`
      : button("runAll", running ? L("running") : L("runAll"), "", running || !suites.length);
    const blocks = ids.map(id => {
      const version = game.modules.get(id).version;
      const entry = results[id]?.[version];
      const auto = entry?.automated;
      const autoText = !suites.includes(id) ? L("noSuite") : !auto ? L("notRun")
        : auto.skipped ? L("skipped", { date: date(auto.at) })
        : L(auto.failed ? "failed" : "passed", { passed: auto.passed, failed: auto.failed, date: date(auto.at) });
      const scenarios = scenariosOf(id).map(s => {
        const record = entry?.scenarios?.[s.id];
        return `<li><span>${esc(s.title)} <em>${esc(L(`status.${scenarioStatus(record, s)}`))} ${esc(date(record?.at))}</em></span>
          ${button("start", L("start"), `data-module="${esc(id)}" data-scenario="${esc(s.id)}"`, !!state || running)}</li>`;
      }).join("");
      const verified = isVerified(results, id, version, scenariosOf(id)) ? ` <span class="tbench-ok">${esc(L("verified"))}</span>` : "";
      return `<section><h3>${esc(game.modules.get(id).title)} ${esc(version)}${verified}</h3>
        <p>${esc(L("automated"))}: ${esc(autoText)}</p>${scenarios ? `<ul>${scenarios}</ul>` : ""}</section>`;
    }).join("");
    return `<div class="tbench-top">${top}</div>${blocks || `<p>${esc(L("nothing"))}</p>`}`;
  }

  async handle(action, data) {
    if (action === "runAll") {
      if (!(await playersOk())) return;
      const done = runAll();
      this.render();
      await done;
    } else if (action === "start") {
      if (!(await playersOk())) return;
      ui.notifications.info(L("building"));
      await session.start(data.module, data.scenario);
      openPanel();
    } else if (action === "panel") openPanel();
    else if (action === "end") await endSession();
  }
}

class StepPanel extends TextWindow {
  static DEFAULT_OPTIONS = {
    id: "usedtp-testbench-panel", window: { title: "TBENCH.panel", icon: "fa-solid fa-list-check" },
    position: { width: 360, left: 120, top: 80 }
  };

  result = null;

  body() {
    const scenario = session.scenarioNow();
    if (!scenario) return `<p>${esc(L("ended"))}</p>`;
    const step = session.stepNow();
    const endButtons = `<div class="tbench-row">${button("end", L("end"))}${button("keep", L("keep"))}</div>`;
    if (!step) {
      const verdicts = session.current().verdicts;
      const list = scenario.steps.map((s, i) => `<li>${esc(L("stepN", { n: i + 1 }))}: ${esc(L(`verdict.${verdicts[s.id] ?? "none"}`))}</li>`).join("");
      return `<h3>${esc(scenario.title)}</h3><p>${esc(L("done"))}</p><ul>${list}</ul>${endButtons}`;
    }
    const check = this.result ? `<p class="${this.result.ok ? "tbench-ok" : "tbench-warn"}">${esc(L(this.result.ok ? "checkOk" : "checkBad"))} ${esc(this.result.detail)}</p>` : "";
    return `<h3>${esc(scenario.title)}</h3>
      <p><b>${esc(L("stepOf", { n: session.current().index + 1, total: scenario.steps.length }))}</b></p>
      <p><b>${esc(L("do"))}:</b> ${esc(step.instruction)}</p>
      <p><b>${esc(L("expect"))}:</b> ${esc(step.expected)}</p>${check}
      <div class="tbench-row">${button("pass", L("pass"))}${button("fail", L("fail"))}${button("note", L("note"))}</div>
      <div class="tbench-row">${button("check", L("check"), "", !step.check)}${button("reset", L("reset"))}${button("skip", L("skip"))}</div>
      ${endButtons}`;
  }

  async handle(action) {
    if (action === "end") return endSession();
    if (action === "keep") {
      await session.keep();
      return this.close();
    }
    if (action === "check") {
      this.result = await session.check();
      return;
    }
    if (action === "reset") await session.resetStep();
    else if (action === "pass") await session.judge("pass");
    else if (action === "skip") await session.judge("skip");
    else if (action === "fail" || action === "note") {
      const comment = await askComment(L(action));
      if (comment === null) return;
      const outcome = action === "fail" ? await session.judge("fail", comment) : await session.note(comment);
      ui.notifications.info(L(`sent.${["logged", "sent", "queued"].includes(outcome) ? outcome : "unknown"}`));
      if (action === "note") return;
    }
    this.result = null;
  }
}

async function askComment(title) {
  const value = await DialogV2.wait({
    window: { title },
    content: `<p>${esc(L("what"))}</p><textarea name="comment" rows="4"></textarea>`,
    buttons: [
      { action: "ok", label: L("send"), default: true, callback: (event, b) => ({ comment: b.form.elements.comment.value }) },
      { action: "cancel", label: L("cancel") }
    ],
    rejectClose: false
  });
  return typeof value?.comment === "string" ? value.comment : null;
}

/** Tests move the GM's view and post cards, so ask first while players are connected. */
async function playersOk() {
  const players = game.users.filter(u => u.active && !u.isGM).map(u => u.name);
  if (!players.length) return true;
  return !!(await DialogV2.confirm({ window: { title: L("title") }, content: `<p>${esc(L("players", { names: players.join(", ") }))}</p>`, rejectClose: false }));
}

async function endSession() {
  const problems = await session.end();
  if (problems?.length) ui.notifications.warn(L("endProblems"));
  await panel?.close();
}

let bench = null;
let panel = null;

export function openBench() {
  if (!game.user.isGM) return;
  bench ??= new BenchWindow();
  bench.render(true);
}

export function openPanel() {
  panel ??= new StepPanel();
  panel.result = null;
  panel.render(true);
}

export function refresh() {
  if (bench?.rendered) bench.render();
  if (panel?.rendered) panel.render();
}
