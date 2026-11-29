/* TestBench.isTest(document): true for anything made by a test run. */
export const TEST_FOLDER = "usedtp self-test";

export function isTest(doc) {
  if (!doc) return false;
  // Read the raw flags: getFlag() refuses a scope that is not a module id.
  if (doc.flags?.usedtp?.test) return true;
  if (doc.folder?.name === TEST_FOLDER) return true;
  if (doc.documentName === "Token") return isTest(doc.parent) || isTest(game.actors?.get(doc.actorId));
  const speaker = doc.speaker;
  if (!speaker) return false;
  return isTest(speaker.scene ? game.scenes?.get(speaker.scene) : null) || isTest(speaker.actor ? game.actors?.get(speaker.actor) : null);
}
