/**
 * Apply copied-asset paths back to a scene, schema-agnostically.
 *
 * Each reference carries a dot-path into the scene's data object, so we rewrite
 * by cloning `scene.toObject()`, setting the new paths, and applying a minimal
 * `diffObject` via `Scene#update`. This updates scene-level fields, embedded
 * collections (tokens/tiles/…), and embedded Level documents uniformly without
 * depending on exact field names.
 */
import { MODULE_ID } from "./constants.mjs";

/** Build a clone with replacements applied; returns { updated, backup }. */
function rewriteData(original, refs, map) {
  const updated = foundry.utils.deepClone(original);
  const backup = [];
  for (const ref of refs) {
    const to = map.get(ref.src);
    if (to === undefined) continue;
    const from = foundry.utils.getProperty(updated, ref.path);
    if (from === to) continue;
    foundry.utils.setProperty(updated, ref.path, to);
    backup.push({ path: ref.path, from });
  }
  return { updated, backup };
}

/** Rewrite links on the scene in place, recording a backup flag for undo. */
export async function applyInPlace(scene, refs, map) {
  const original = scene.toObject();
  const { updated, backup } = rewriteData(original, refs, map);
  if (!backup.length) return;

  const diff = foundry.utils.diffObject(original, updated);
  diff.flags = foundry.utils.mergeObject(diff.flags ?? {}, {
    [MODULE_ID]: { backup: { date: Date.now(), entries: backup } },
  });
  await scene.update(diff);
}

/** Create a copy of the scene with all links pointing at the copied assets. */
export async function applyDuplicate(scene, refs, map) {
  const { updated: data } = rewriteData(scene.toObject(), refs, map);
  delete data._id;
  data.active = false;
  data.name = game.i18n.format("CSA.duplicateName", { name: scene.name });
  return scene.constructor.create(data);
}

/** Revert an in-place run using the stored backup flag. */
export async function restore(scene) {
  const backup = scene.getFlag(MODULE_ID, "backup");
  if (!backup?.entries?.length) {
    ui.notifications.warn(game.i18n.localize("CSA.restore.none"));
    return false;
  }

  const original = scene.toObject();
  const updated = foundry.utils.deepClone(original);
  for (const entry of backup.entries) {
    foundry.utils.setProperty(updated, entry.path, entry.from ?? null);
  }

  const diff = foundry.utils.diffObject(original, updated);
  diff.flags = foundry.utils.mergeObject(diff.flags ?? {}, { [MODULE_ID]: { "-=backup": null } });
  await scene.update(diff);
  ui.notifications.info(game.i18n.localize("CSA.restore.done"));
  return true;
}
