/**
 * Copy engine: dedupe references, mirror the directory structure under the
 * target folder, copy files (fetch + upload) with skip-and-reuse, expand
 * wildcard token paths, then hand off to the rewriter to update links.
 */
import {
  FP, assetURL, isExternal, basename, dirname, mirrorPath, joinPath,
} from "./filepicker.mjs";
import { scanScene } from "./scanner.mjs";
import { applyInPlace, applyDuplicate } from "./rewriter.mjs";
import { createProgress } from "./progress.mjs";

/** Per-run state for the chosen destination (source/bucket/base + caches). */
function makeContext(target) {
  return {
    source: target.source || "data",
    bucket: target.bucket || undefined,
    base: String(target.path || "").replace(/\/+$/, ""),
    browseCache: new Map(),
    ensuredDirs: new Set(),
  };
}

function bucketOpts(ctx) {
  return ctx.bucket ? { bucket: ctx.bucket } : {};
}

/** List a destination directory, caching the result (empty when missing). */
async function browseDir(ctx, dir) {
  if (ctx.browseCache.has(dir)) return ctx.browseCache.get(dir);
  let listing = { files: [], dirs: [] };
  try {
    listing = await FP().browse(ctx.source, dir, bucketOpts(ctx));
  } catch (e) {
    // Directory does not exist yet — treated as empty.
  }
  ctx.browseCache.set(dir, listing);
  return listing;
}

/** Recursively create a destination directory, ignoring "already exists". */
async function ensureDir(ctx, dir) {
  if (!dir || ctx.ensuredDirs.has(dir)) return;
  const parts = dir.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur = cur ? `${cur}/${part}` : part;
    if (ctx.ensuredDirs.has(cur)) continue;
    try {
      await FP().createDirectory(ctx.source, cur, bucketOpts(ctx));
    } catch (e) {
      // createDirectory throws when the folder exists — that is fine.
    }
    ctx.ensuredDirs.add(cur);
  }
}

/**
 * Copy one concrete (non-wildcard) asset to the destination.
 * @returns {{path: string|null, status: "copied"|"skipped"|"failed", reason?: string}}
 */
async function copyFile(ctx, src, opts) {
  const destPath = joinPath(ctx.base, mirrorPath(src));
  const destDir = dirname(destPath);
  const fileName = basename(destPath);

  await ensureDir(ctx, destDir);
  const listing = await browseDir(ctx, destDir);
  const existing = listing.files.find((f) => basename(f) === fileName);
  if (existing && opts.skipReuse) {
    return { path: existing, status: "skipped" };
  }

  try {
    const response = await fetch(assetURL(src));
    if (!response.ok) return { path: null, status: "failed", reason: `HTTP ${response.status}` };
    const blob = await response.blob();
    const file = new File([blob], fileName, { type: blob.type || "application/octet-stream" });
    const result = await FP().upload(ctx.source, destDir, file, bucketOpts(ctx), { notify: false });
    const newPath = result?.path ?? destPath;
    listing.files.push(newPath); // keep cache warm for subsequent files in this dir
    return { path: newPath, status: "copied" };
  } catch (e) {
    return { path: null, status: "failed", reason: e?.message ?? String(e) };
  }
}

/** Expand a wildcard path to concrete files, trying the data then public source. */
async function expandWildcard(src) {
  if (isExternal(src)) throw new Error("external wildcard unsupported");
  for (const source of ["data", "public"]) {
    try {
      const result = await FP().browse(source, src, { wildcard: true });
      if (result?.files?.length) return result.files;
    } catch (e) {
      // try the next source
    }
  }
  return [];
}

/**
 * Copy every file matching a wildcard token path and return the rewritten
 * (still wildcarded) path pointing at the destination directory.
 */
async function copyWildcard(ctx, src, opts) {
  let matches;
  try {
    matches = await expandWildcard(src);
  } catch (e) {
    return { path: null, status: "failed", reason: `wildcard: ${e?.message ?? e}` };
  }
  if (!matches.length) return { path: null, status: "failed", reason: "no wildcard matches" };

  let lastDir = null;
  let anyCopied = false;
  let lastFailure = null;
  for (const match of matches) {
    const result = await copyFile(ctx, match, opts);
    if (result.status === "failed") { lastFailure = result.reason; continue; }
    if (result.status === "copied") anyCopied = true;
    lastDir = dirname(result.path);
  }
  if (lastDir === null) {
    return { path: null, status: "failed", reason: lastFailure ?? "wildcard copy failed" };
  }
  return { path: joinPath(lastDir, basename(src)), status: anyCopied ? "copied" : "skipped" };
}

/**
 * Run a full copy + rewrite for one or more scenes.
 * @param {Scene[]} scenes
 * @param {object} options
 * @param {Set<string>} options.categories - asset categories to include
 * @param {"inplace"|"duplicate"} options.mode
 * @param {{source:string, path:string, bucket?:string}} options.target
 * @param {boolean} [options.skipReuse=true]
 * @returns {Promise<object>} report
 */
export async function runCopy(scenes, options) {
  const skipReuse = options.skipReuse !== false;
  const ctx = makeContext(options.target);

  // Gather references and the unique set of sources to copy.
  const perScene = new Map();
  const uniqueSrcs = new Map(); // src -> { isWildcard }
  for (const scene of scenes) {
    const refs = scanScene(scene, options.categories);
    perScene.set(scene.id, refs);
    for (const ref of refs) {
      if (!uniqueSrcs.has(ref.src)) uniqueSrcs.set(ref.src, { isWildcard: ref.isWildcard });
    }
  }

  const total = uniqueSrcs.size;
  const progress = createProgress(game.i18n.localize("CSA.progress.copying"));
  const map = new Map(); // oldSrc -> newSrc
  const report = { copied: 0, skipped: 0, failed: [], total, scenes: [] };

  let i = 0;
  for (const [src, meta] of uniqueSrcs) {
    i++;
    progress.update(i / Math.max(total, 1),
      game.i18n.format("CSA.progress.file", { i, total, name: basename(src) }));
    const result = meta.isWildcard
      ? await copyWildcard(ctx, src, { skipReuse })
      : await copyFile(ctx, src, { skipReuse });
    if (result.status === "failed") {
      report.failed.push({ src, reason: result.reason });
    } else {
      map.set(src, result.path);
      if (result.status === "copied") report.copied++; else report.skipped++;
    }
  }

  progress.done(game.i18n.localize("CSA.progress.applying"));

  // Rewrite links for each scene using whatever was successfully copied.
  for (const scene of scenes) {
    const refs = perScene.get(scene.id).filter((ref) => map.has(ref.src));
    if (!refs.length) {
      report.scenes.push({ name: scene.name, updated: 0 });
      continue;
    }
    if (options.mode === "duplicate") {
      const created = await applyDuplicate(scene, refs, map);
      report.scenes.push({ name: scene.name, duplicatedAs: created?.name, updated: refs.length });
    } else {
      await applyInPlace(scene, refs, map);
      report.scenes.push({ name: scene.name, updated: refs.length });
    }
  }

  return report;
}
