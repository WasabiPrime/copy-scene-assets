/**
 * Enumerate every asset reference inside a scene.
 *
 * Rather than hard-coding field names (which shift between Foundry versions — in
 * v14 the scene background/foreground moved into embedded Level documents and
 * the fog overlay became `fog.overlay`), we recursively walk the scene's data
 * and collect every string value that looks like a media asset, recording its
 * dot-path so it can be rewritten later regardless of where it lives.
 */
import { isDataURI, isExternal } from "./filepicker.mjs";

/** Selectable categories shown as the asset-type checklist in the run dialog. */
export const CATEGORIES = [
  { id: "background", labelKey: "CSA.cat.background" },
  { id: "thumb", labelKey: "CSA.cat.thumb" },
  { id: "levels", labelKey: "CSA.cat.levels" },
  { id: "tiles", labelKey: "CSA.cat.tiles" },
  { id: "tokens", labelKey: "CSA.cat.tokens" },
  { id: "drawings", labelKey: "CSA.cat.drawings" },
  { id: "notes", labelKey: "CSA.cat.notes" },
  { id: "sounds", labelKey: "CSA.cat.sounds" },
  { id: "templates", labelKey: "CSA.cat.templates" },
  { id: "regions", labelKey: "CSA.cat.regions" },
  { id: "other", labelKey: "CSA.cat.other" },
];

/** Media extensions we treat as copyable scene assets (images / video / audio). */
const MEDIA_RE = /\.(webp|png|jpe?g|gif|svg|bmp|tiff?|avif|webm|mp4|m4v|mov|ogv|ogg|oga|mp3|wav|flac|m4a|aac|opus)(\?.*)?$/i;

/** Subtrees skipped while walking (arbitrary module data / bookkeeping). */
const SKIP_KEYS = new Set(["flags", "_stats"]);

/** True when a string value points at a copyable media asset. */
function looksLikeAsset(value) {
  if (typeof value !== "string") return false;
  const src = value.trim();
  if (!src || isDataURI(src)) return false;
  // Wildcard token paths still end in an extension (e.g. goblin*.png).
  return MEDIA_RE.test(src.split("?")[0]);
}

/** Recursively yield { path, src } for every asset string in a data object. */
function* walk(node, path) {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      yield* walk(node[i], path ? `${path}.${i}` : String(i));
    }
  } else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (SKIP_KEYS.has(key)) continue;
      yield* walk(value, path ? `${path}.${key}` : key);
    }
  } else if (looksLikeAsset(node)) {
    yield { path, src: node.trim() };
  }
}

/** Derive a checklist category from the top-level segment of a dot-path. */
function pathCategory(path) {
  const seg = path.split(".")[0];
  switch (seg) {
    case "background":
    case "foreground":
    case "fog": return "background";
    case "thumb": return "thumb";
    case "levels": return "levels";
    case "tiles": return "tiles";
    case "tokens": return "tokens";
    case "drawings": return "drawings";
    case "notes": return "notes";
    case "sounds": return "sounds";
    case "templates": return "templates";
    case "regions": return "regions";
    default: return "other";
  }
}

/**
 * Scan a scene for asset references limited to the given categories.
 * @param {Scene} scene
 * @param {Set<string>|string[]} [categories] - category ids to include (defaults to all)
 * @returns {Array<{sceneId,sceneName,path,src,category,isWildcard,external}>}
 */
export function scanScene(scene, categories) {
  const cats = categories instanceof Set
    ? categories
    : categories ? new Set(categories) : null;
  const data = scene.toObject();
  const refs = [];
  for (const { path, src } of walk(data, "")) {
    const category = pathCategory(path);
    if (cats && !cats.has(category)) continue;
    refs.push({
      sceneId: scene.id,
      sceneName: scene.name,
      path,
      src,
      category,
      isWildcard: src.includes("*"),
      external: isExternal(src),
    });
  }
  return refs;
}
