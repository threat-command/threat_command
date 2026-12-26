// Owner: render. Duplicate textures left on the GPU by a context loss. When the context is lost again while the textures a rebuild re-requested are still loading, Babylon ends up with a
// second internal texture for the same URL: one is the texture every material uses, the other is in the engine's cache with its GL object and no owner (measured: two 4096 x 4096 ASTC
// atlases, 43 MB, after one loss during a recovery; 88 textures and 700 MB after six when Babylon's own rebuild also ran against a dead context, which `GraphicsRecovery` now stops).
//
// This removes only a texture that is a copy: an entry loaded from a URL, referenced by nothing, whose twin (same URL, sampling, size and format) IS referenced. Nothing is deleted on a
// guess about what might still be wanted, so a texture whose owner this does not know about is never touched unless a live copy of it exists.
import type { BaseTexture, Engine, Scene } from '@babylonjs/core';

interface InternalLike {
  source?: number;
  url?: string | null;
  samplingMode?: number;
  width?: number;
  height?: number;
  format?: number;
  isReady?: boolean;
  dispose(): void;
}

const URL_SOURCE = 1;

/** Disposes the unreferenced copies of textures that also have a referenced one; returns how many. `extraLive` names the textures held outside the scene (the skin containers' own). */
export function purgeDuplicateTextures(engine: Engine, scene: Scene, extraLive: () => Iterable<BaseTexture>): number {
  const cache = engine.getLoadedTexturesCache() as unknown as InternalLike[];
  const live = new Set<unknown>();
  const mark = (t: { getInternalTexture?(): unknown } | null | undefined): void => { const it = t?.getInternalTexture?.(); if (it) live.add(it); };
  for (const t of scene.textures) mark(t);
  for (const m of scene.materials) for (const t of m.getActiveTextures()) mark(t);
  for (const t of extraLive()) mark(t);
  for (const w of (engine as unknown as { _renderTargetWrapperCache?: { textures?: unknown[]; _depthStencilTexture?: unknown }[] })._renderTargetWrapperCache ?? []) {
    for (const t of w.textures ?? []) live.add(t);
    if (w._depthStencilTexture) live.add(w._depthStencilTexture);
  }
  const groups = new Map<string, InternalLike[]>();
  for (const t of cache) {
    if (t.source !== URL_SOURCE || !t.url || t.isReady !== true) continue;
    const key = `${t.url}|${t.samplingMode}|${t.width}x${t.height}|${t.format}`;
    const g = groups.get(key);
    if (g) g.push(t); else groups.set(key, [t]);
  }
  let purged = 0;
  for (const g of groups.values()) {
    if (g.length < 2 || !g.some((t) => live.has(t))) continue;
    for (const t of g) {
      if (live.has(t)) continue;
      t.dispose();
      purged++;
    }
  }
  return purged;
}
