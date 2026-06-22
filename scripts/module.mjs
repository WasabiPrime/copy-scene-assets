/** Entry point: register the public API and the scene context-menu entry. */
import { MODULE_ID } from "./constants.mjs";
import { openDialog } from "./run-dialog.mjs";
import { runCopy } from "./copier.mjs";
import { scanScene } from "./scanner.mjs";
import { restore } from "./rewriter.mjs";

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Resolve the scene id from a context-menu list item (HTMLElement or jQuery). */
function getEntryId(li) {
  const el = li?.[0] ?? li;
  return el?.dataset?.entryId
    ?? el?.dataset?.documentId
    ?? el?.getAttribute?.("data-entry-id")
    ?? el?.getAttribute?.("data-document-id");
}

/**
 * Add the "Copy assets…" entry. Registered against both the current and legacy
 * scene context-menu hooks; whichever the running core version fires passes the
 * options array, which we locate among the arguments.
 */
function addSceneContext(...args) {
  const options = args.find((a) => Array.isArray(a));
  if (!options) return;
  options.push({
    name: game.i18n.localize("CSA.contextMenu"),
    icon: '<i class="fas fa-copy"></i>',
    condition: () => game.user.isGM,
    callback: (li) => {
      const scene = game.scenes.get(getEntryId(li));
      if (scene) openDialog([scene]);
      else ui.notifications.warn(game.i18n.localize("CSA.error.noScenes"));
    },
  });
}

Hooks.once("ready", () => {
  const module = game.modules.get(MODULE_ID);
  if (!module) return;
  module.api = {
    /** Open the run dialog, optionally pre-selecting scenes. */
    openDialog: (scenes) => openDialog(asArray(scenes)),
    /** Run a copy programmatically. `scenes` may be a single scene or an array. */
    run: (scenes, options) => runCopy(asArray(scenes), options),
    /** Scan a scene for asset references (for inspection / scripting). */
    scanScene,
    /** Revert an in-place run using its stored backup. */
    restore,
  };
});

Hooks.on("getSceneContextOptions", addSceneContext);
Hooks.on("getSceneDirectoryEntryContext", addSceneContext);
