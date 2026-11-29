import { MODULE_ID, TITLE, log } from "./diag.mjs";
import { register, scenarioModules, scenariosOf } from "./registry.mjs";
import { isTest } from "./istest.mjs";
import * as session from "./session.mjs";
import { runAll } from "./runner.mjs";
import { openBench, refresh } from "./ui.mjs";
import { suite } from "./selftest.mjs";

/** Public API: globalThis.TestBench and game.modules.get("usedtp-testbench").api. */
const api = { register, isTest, open: openBench, runAll, modules: scenarioModules, scenarios: scenariosOf };
globalThis.TestBench = api;

Hooks.once("init", () => {
  game.modules.get(MODULE_ID).api = api;
  game.settings.register(MODULE_ID, "results", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, "session", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu(MODULE_ID, "open", {
    name: "TBENCH.title", label: "TBENCH.open", hint: "TBENCH.menuHint", icon: "fa-solid fa-vial", restricted: true,
    type: class extends foundry.applications.api.ApplicationV2 {
      async render() { openBench(); return this; }
    }
  });

  Hooks.on("getSceneControlButtons", controls => {
    try {
      const tools = controls?.tokens?.tools;
      if (!tools || !game.user.isGM) return;
      tools.usedtpTestbench = {
        name: "usedtpTestbench", title: "TBENCH.title", icon: "fa-solid fa-vial",
        order: Object.keys(tools).length, button: true, visible: true,
        onChange: () => log().guard("open Test Bench", () => openBench())
      };
    } catch (err) {
      log().error("scene control failed", err);
    }
  });
});

Hooks.once("ready", () => {
  log().info("ready");
  if (game.user.isGM) {
    try {
      session.load();
      if (session.current()) ui.notifications.warn(game.i18n.localize("TBENCH.leftNotice"));
    } catch (err) {
      log().error("could not read the saved test setup", err);
    }
    // Runs in the browser that makes the card, which for a GM test is this one.
    Hooks.on("preCreateChatMessage", message => {
      try {
        if (session.belongs(message)) message.updateSource({ "flags.usedtp.test": true });
      } catch (err) {
        log().error("could not tag a test card", err);
      }
    });
    Hooks.on("createChatMessage", message => {
      try {
        if (session.noteMessage(message)) refresh();
      } catch (err) {
        log().error("could not record a test card", err);
      }
    });
  }
  try {
    (game.modules.get("usedtp-logger")?.api ?? globalThis.UsedtpLogger)?.selfTest?.register(MODULE_ID, suite, { title: TITLE });
  } catch (err) {
    log().error("self-test register failed", err);
  }
});
