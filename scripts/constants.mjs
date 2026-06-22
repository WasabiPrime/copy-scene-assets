/** Shared constants for the Copy Scene Assets module. */
export const MODULE_ID = "copy-scene-assets";

/** Minimal HTML-escaping for values interpolated into dialog markup. */
export function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"]/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
  }[c]));
}
