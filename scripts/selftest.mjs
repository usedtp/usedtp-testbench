import { MODULE_ID } from "./diag.mjs";
import * as session from "./session.mjs";
import { register } from "./registry.mjs";
import { isTest } from "./istest.mjs";

/* Live self-test, run by usedtp Logger: build a tiny scenario, check it is tagged, remove it. */

export const OWN = "selfcheck";

export async function suite(t) {
  if (session.current()) return t.skip("a Test Bench setup is in place");
  const made = {};
  register(`${MODULE_ID}.${OWN}`, [{
    id: OWN, title: "Self check",
    async setup(box) {
      await box.scene();
      made.actor = await box.actor({ name: "Test Fighter", type: "character" });
      made.token = await box.token(made.actor, { x: 200, y: 200 });
    },
    steps: [{ id: "one", instruction: "-", expected: "-" }]
  }]);
  try {
    await t.step("a scenario builds a tagged scene, actor and token", async () => {
      await session.start(`${MODULE_ID}.${OWN}`, OWN);
      t.ok(isTest(made.actor), "actor is tagged");
      t.ok(isTest(made.token), "token is tagged");
      t.equal(canvas.scene?.id, session.current().sceneId, "viewing the test scene");
    });
    await t.step("a chat card from a test actor is tagged", async () => {
      const card = await ChatMessage.implementation.create({ content: "Test Bench self check", speaker: { actor: made.actor.id } });
      t.ok(card.flags?.usedtp?.test, "card flag");
      await t.waitFor(() => session.current().messages.includes(card.id), { message: "card recorded" });
    });
    await t.step("ending removes everything", async () => {
      const uuids = [...session.current().uuids];
      await session.end();
      t.equal(uuids.filter(u => fromUuidSync(u, { strict: false })).length, 0, "nothing left");
    });
  } finally {
    await session.end();
  }
}
