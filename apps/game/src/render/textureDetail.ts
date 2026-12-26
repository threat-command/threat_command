// Owner: render. Which textures are held at full size. Zoomed all the way out, a 2050 unit's 2048 textures and 1024 team masks are sampled at their second level and below (measured:
// docs/client/context-loss.md, "Texture detail by zoom"), so they are held without the top one, about 2 GB of GPU memory in a full match. Zoomed in, the textures of what is in view
// are brought back to full size; one that got there is kept a while after it leaves the view. The swap itself is in the client's render/textureBytes.ts.
import type { Scene } from '@babylonjs/core';
import { textureTier, tieredTextures } from '@threat-command/client/render/textureBytes';

/**
 * Render-target rows per unit of camera distance up to which the top level is not needed: a 2594-row target (1297 css at 2x) at zoom 821, the farthest the 2050 camera goes, plus 5%.
 * A taller target (a bigger screen) or a nearer camera puts more pixels on a texel and gets full textures.
 */
export const LOW_UP_TO_ROWS_PER_ZOOM = (2594 / 821) * 1.05;
/** How long a full texture is kept after it was last in view up close, so a pan or a wheel back and forth reloads nothing. */
export const KEEP_FULL_MS = 8000;
/** Textures shrunk per step: zooming out has no hurry, and each shrink is a load. */
const SHRINK_PER_STEP = 8;
const STEP_MS = 200;

export class TextureDetail {
  private last = -STEP_MS;
  private readonly wanted = new WeakMap<object, number>();

  /** `view`: the camera's distance and the height of what the scene is drawn into. */
  constructor(private readonly scene: Scene, private readonly view: () => { zoom: number; rows: number }) {}

  /** Call every frame before drawing. */
  update(now: number): void {
    if (now - this.last < STEP_MS) return;
    this.last = now;
    const { zoom, rows } = this.view();
    const farOut = rows <= zoom * LOW_UP_TO_ROWS_PER_ZOOM;
    textureTier.loadLow = farOut;
    const near = new Set<unknown>();
    if (!farOut) {
      const meshes = this.scene.getActiveMeshes();
      const seen = new Set<unknown>();
      for (let i = 0; i < meshes.length; i++) {
        const material = meshes.data[i]?.material;
        if (!material || seen.has(material)) continue;
        seen.add(material);
        for (const t of material.getActiveTextures()) near.add(t.getInternalTexture());
      }
    }
    let shrinks = 0;
    for (const t of tieredTextures()) {
      if (near.has(t.internal) || !this.wanted.has(t.internal)) this.wanted.set(t.internal, near.has(t.internal) ? now : now - KEEP_FULL_MS / 2);
      // one that left the view before its full size arrived is let go at once: a zoom passes over far more than it ends on
      const low = !near.has(t.internal) && (!t.isFull || now - (this.wanted.get(t.internal) as number) >= KEEP_FULL_MS);
      if (low && t.isFull && !t.wantsLow) { if (shrinks >= SHRINK_PER_STEP) continue; shrinks++; }
      t.want(low);
    }
  }
}
