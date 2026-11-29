# usedtp Test Bench

One GM window to test the usedtp modules.

## Use
Open it with the flask button in the token controls, or from Configure Settings.

- **Run all automated** runs every module's live self-test, then whispers a summary to the GM.
- **Start** builds a scenario: a hidden test scene with test creatures. The step panel says what to do and what to expect.
  - **Pass**, **Skip**: record and go to the next step.
  - **Fail**: asks for a comment, sends a report, goes to the next step.
  - **Note**: asks for a comment, sends a report, stays on the step.
  - **Check**: runs the step's automatic check, if it has one.
  - **Reset step**: removes the step's chat cards and puts HP and effects back. Spent uses and slots are not restored.
  - **End scenario**: removes the setup, restores settings and your view.
  - **Keep setup**: leaves it for exploring. Remove it later from the main window.

A version shows **Verified** when its automated test passes and every scenario has all steps passed.

After a page reload a running scenario cannot be resumed. Remove its setup from the main window.

## Adding scenarios to a module
```js
globalThis.TestBench?.register("my-module", [{
  id: "unique-id",
  title: "What it tests",
  settings: [{ key: "myOwnSetting", value: true }],
  async setup(t) { await t.scene(); return {}; },
  steps: [{ id: "one", instruction: "Do this", expected: "See that", prepare(data, h) {}, check(data, h) { return { ok: true }; } }]
}]);
```
`t` is the usedtp Logger self-test helper. `h` has `cards(type)`, `target(...tokens)` and `control(token)`.
Test actors and scenes carry the flag `flags.usedtp-testbench.module`, so the module under test can treat them as real while other modules skip them.

## Settings
None to set. Results are stored in the world.

## Requirements
Foundry v14, dnd5e 6, usedtp Logger 1.1.2 or later.

## Errors
Errors and reports go to usedtp Logger.

## Release
Bump `version` in module.json, add a CHANGELOG entry, push to main.
