/**
 * Thin wrappers around the Foundry FilePicker plus path helpers.
 *
 * Foundry has no server-side "copy file" operation, so copying always means:
 * fetch the asset over HTTP and re-upload it through the FilePicker API.
 * We target the v13+ namespaced implementation and fall back to the legacy
 * global for older builds.
 */

/** Resolve the active FilePicker implementation class. */
export function FP() {
  return foundry?.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
}

/** Build a route-prefixed URL for a server-relative path. */
export function getRoute(path) {
  return foundry.utils.getRoute(path);
}

/** True when the src is an absolute http(s) URL (external host or cloud bucket). */
export function isExternal(src) {
  return /^https?:\/\//i.test(src);
}

/** True when the src is an inline data: URI (e.g. a generated thumbnail). */
export function isDataURI(src) {
  return /^data:/i.test(src);
}

/** Build a fetchable URL for an asset src. */
export function assetURL(src) {
  return isExternal(src) ? src : getRoute(src);
}

/** Last path segment, ignoring any query/hash. */
export function basename(path) {
  const clean = String(path).split("?")[0].split("#")[0];
  const i = clean.lastIndexOf("/");
  return i >= 0 ? clean.slice(i + 1) : clean;
}

/** Everything before the last path segment. */
export function dirname(path) {
  const clean = String(path).split("?")[0].split("#")[0];
  const i = clean.lastIndexOf("/");
  return i >= 0 ? clean.slice(0, i) : "";
}

/** Join path parts, collapsing duplicate slashes. */
export function joinPath(...parts) {
  return parts
    .filter((p) => p !== undefined && p !== null && p !== "")
    .join("/")
    .replace(/\/{2,}/g, "/");
}

/**
 * Compute the relative path used to mirror an asset under the target folder.
 * Strips protocol/host for absolute URLs, drops query/hash, and normalises
 * slashes so the original subfolder structure is preserved under the target.
 * Wildcards (`*`) are kept intact so wildcard token paths still resolve.
 */
export function relativePathFor(src) {
  let p = src;
  if (isExternal(p)) {
    try { p = new URL(p).pathname; } catch (e) { /* leave as-is */ }
  }
  p = p.split("?")[0].split("#")[0];
  try { p = decodeURIComponent(p); } catch (e) { /* keep raw */ }
  return p.replace(/\\/g, "/").replace(/^\/+/, "");
}

/**
 * Leading path segments that are Foundry container roots rather than meaningful
 * folders. They are dropped from the mirrored target path so the output isn't
 * cluttered with `modules/`, `assets/`, … folders. For `modules/<pkg>/…` only
 * the `modules` segment is removed, keeping the package name as a subfolder.
 */
const STRIP_ROOTS = new Set([
  "modules", "systems", "worlds", "assets",
  "icons", "sounds", "cards", "ui", "fonts",
]);

/**
 * Relative path used to mirror an asset under the target folder, with the
 * leading Foundry container root stripped (see STRIP_ROOTS).
 */
export function mirrorPath(src) {
  const parts = relativePathFor(src).split("/");
  if (parts.length > 1 && STRIP_ROOTS.has(parts[0].toLowerCase())) parts.shift();
  return parts.join("/");
}
