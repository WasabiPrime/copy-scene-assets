/** Progress bar (via the notifications API) and the final summary dialog. */
import { escapeHTML } from "./constants.mjs";

/**
 * Create a progress handle backed by a single updatable notification.
 * Degrades gracefully if the progress notification API is unavailable.
 */
export function createProgress(label) {
  let note = null;
  try {
    note = ui.notifications.info(label, { progress: true });
  } catch (e) {
    note = null;
  }
  return {
    update(pct, message) {
      try { note?.update?.({ pct, message }); } catch (e) { /* ignore */ }
    },
    done(message) {
      try { note?.update?.({ pct: 1, message }); } catch (e) { /* ignore */ }
    },
  };
}

/** Show a summary dialog: per-scene results and any failures with reasons. */
export async function showReport(report) {
  const sceneRows = report.scenes.map((s) => {
    if (s.duplicatedAs) {
      return `<li>${escapeHTML(s.name)} &rarr; <strong>${escapeHTML(s.duplicatedAs)}</strong>`
        + ` (${s.updated} ${game.i18n.localize("CSA.report.links")})</li>`;
    }
    return `<li>${escapeHTML(s.name)} &mdash; ${s.updated} ${game.i18n.localize("CSA.report.links")}</li>`;
  }).join("");

  const failRows = report.failed
    .map((f) => `<li><code>${escapeHTML(f.src)}</code> &mdash; ${escapeHTML(f.reason)}</li>`)
    .join("");

  const content = `
    <div class="csa-report">
      <p>${game.i18n.format("CSA.report.summary", {
        copied: report.copied,
        skipped: report.skipped,
        failed: report.failed.length,
      })}</p>
      <h4>${game.i18n.localize("CSA.report.scenes")}</h4>
      <ul>${sceneRows}</ul>
      ${report.failed.length ? `
        <h4>${game.i18n.localize("CSA.report.failures")}</h4>
        <p class="notes">${game.i18n.localize("CSA.report.failuresHint")}</p>
        <ul class="csa-failures">${failRows}</ul>` : ""}
    </div>`;

  await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("CSA.report.title"), icon: "fas fa-clipboard-check" },
    position: { width: 560 },
    content,
    ok: { label: game.i18n.localize("CSA.dialog.close") },
  });
}
