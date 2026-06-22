/** The run dialog: scene multi-select, asset-type checklist, mode, target folder. */
import { escapeHTML } from "./constants.mjs";
import { FP } from "./filepicker.mjs";
import { CATEGORIES } from "./scanner.mjs";
import { runCopy } from "./copier.mjs";
import { showReport } from "./progress.mjs";

/** Build the dialog form markup. */
function buildContent(scenes, preIds) {
  const sceneRows = scenes.map((s) => `
    <label class="csa-row">
      <input type="checkbox" name="scene" value="${s.id}" ${preIds.has(s.id) ? "checked" : ""}/>
      <span>${escapeHTML(s.name)}</span>
    </label>`).join("");

  const catRows = CATEGORIES.map((c) => `
    <label class="csa-chip">
      <input type="checkbox" name="category" value="${c.id}" checked/>
      <span>${game.i18n.localize(c.labelKey)}</span>
    </label>`).join("");

  return `
  <div class="csa-form">
    <fieldset>
      <legend>
        ${game.i18n.localize("CSA.dialog.scenes")}
        <label class="csa-allscenes">
          <input type="checkbox" data-action="csa-all-scenes"/> ${game.i18n.localize("CSA.dialog.allScenes")}
        </label>
      </legend>
      <div class="csa-scenes">${sceneRows}</div>
    </fieldset>

    <fieldset>
      <legend>${game.i18n.localize("CSA.dialog.assetTypes")}</legend>
      <div class="csa-cats">${catRows}</div>
    </fieldset>

    <fieldset>
      <legend>${game.i18n.localize("CSA.dialog.mode")}</legend>
      <label class="csa-row"><input type="radio" name="mode" value="inplace" checked/> ${game.i18n.localize("CSA.dialog.modeInplace")}</label>
      <label class="csa-row"><input type="radio" name="mode" value="duplicate"/> ${game.i18n.localize("CSA.dialog.modeDuplicate")}</label>
    </fieldset>

    <fieldset>
      <legend>${game.i18n.localize("CSA.dialog.target")}</legend>
      <div class="csa-target">
        <input type="text" name="targetPath" placeholder="${game.i18n.localize("CSA.dialog.targetPlaceholder")}" readonly/>
        <button type="button" data-action="csa-browse" title="${game.i18n.localize("CSA.dialog.browse")}">
          <i class="fas fa-folder-open"></i>
        </button>
      </div>
      <input type="hidden" name="targetSource" value="data"/>
      <input type="hidden" name="targetBucket" value=""/>
    </fieldset>
  </div>`;
}

/** Wire up the folder picker and the select-all-scenes toggle. */
function attachHandlers(dialog) {
  const root = dialog.element ?? dialog;
  const pathInput = root.querySelector("[name='targetPath']");
  const sourceInput = root.querySelector("[name='targetSource']");
  const bucketInput = root.querySelector("[name='targetBucket']");

  root.querySelector("[data-action='csa-browse']")?.addEventListener("click", (event) => {
    event.preventDefault();
    const picker = new (FP())({
      type: "folder",
      current: pathInput.value || "",
      callback: (path, fp) => {
        pathInput.value = path;
        if (fp) {
          sourceInput.value = fp.activeSource ?? "data";
          bucketInput.value = fp.sources?.[fp.activeSource]?.bucket ?? "";
        }
      },
    });
    picker.render({ force: true });
  });

  root.querySelector("[data-action='csa-all-scenes']")?.addEventListener("change", (event) => {
    root.querySelectorAll("input[name='scene']").forEach((cb) => { cb.checked = event.target.checked; });
  });
}

/** Read selections directly from the dialog DOM (robust against form nesting). */
function readSelections(root) {
  const checkedValues = (name) =>
    [...root.querySelectorAll(`input[name='${name}']`)].filter((i) => i.checked).map((i) => i.value);
  const val = (name) => root.querySelector(`[name='${name}']`)?.value ?? "";
  return {
    scenes: checkedValues("scene"),
    categories: checkedValues("category"),
    mode: root.querySelector("input[name='mode']:checked")?.value || "inplace",
    target: {
      path: val("targetPath").trim(),
      source: val("targetSource") || "data",
      bucket: val("targetBucket").trim() || undefined,
    },
  };
}

/**
 * Open the Copy Scene Assets dialog and run the copy on confirm.
 * @param {Scene[]} [preselected] - scenes to pre-check (e.g. the right-clicked one)
 */
export async function openDialog(preselected = []) {
  if (!game.user.isGM) {
    ui.notifications.error(game.i18n.localize("CSA.error.gmOnly"));
    return;
  }

  const preIds = new Set(preselected.map((s) => s.id));
  const scenes = [...game.scenes.contents].sort((a, b) => a.name.localeCompare(b.name));

  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: game.i18n.localize("CSA.dialog.title"), icon: "fas fa-copy" },
    position: { width: 560 },
    content: buildContent(scenes, preIds),
    buttons: [
      {
        action: "run",
        label: game.i18n.localize("CSA.dialog.run"),
        icon: "fas fa-play",
        default: true,
        callback: (event, button, dialog) => readSelections(dialog.element),
      },
      { action: "cancel", label: game.i18n.localize("CSA.dialog.cancel"), icon: "fas fa-times" },
    ],
    render: (event, dialog) => attachHandlers(dialog),
    rejectClose: false,
  });

  if (!result || result === "cancel") return;

  if (!result.scenes.length) return ui.notifications.warn(game.i18n.localize("CSA.error.noScenes"));
  if (!result.categories.length) return ui.notifications.warn(game.i18n.localize("CSA.error.noCategories"));
  if (!result.target.path) return ui.notifications.warn(game.i18n.localize("CSA.error.noTarget"));

  const chosen = result.scenes.map((id) => game.scenes.get(id)).filter(Boolean);
  const report = await runCopy(chosen, {
    categories: new Set(result.categories),
    mode: result.mode,
    target: result.target,
    skipReuse: true,
  });
  await showReport(report);
  return report;
}
