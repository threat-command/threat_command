import { Constants, PBRMaterial, type BaseTexture, type Material, type Scene, type Texture } from '@babylonjs/core';
import { genMaterialFlags, type GenMaterialFlags } from './stateLogic';

/** The glTF `extras` of a loaded material, if the loader kept them. */
export function materialExtras(m: Material): unknown {
  return (m.metadata as { gltf?: { extras?: unknown } } | null | undefined)?.gltf?.extras;
}

/**
 * Applies the engine-side `extras.gen` flags that core glTF cannot express:
 * additive/multiply/screen blending, depth write off, UV scroll registration.
 * Returns the flags so the caller can track team-colour materials.
 */
export function applyGenFlags(m: Material, flags: GenMaterialFlags, scrollers: UvScroller[]): void {
  if (flags.blend) {
    m.alphaMode = flags.blend === 'add' ? Constants.ALPHA_ADD : flags.blend === 'multiply' ? Constants.ALPHA_MULTIPLY : Constants.ALPHA_SCREENMODE;
    if (m instanceof PBRMaterial) m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  if (!flags.depthWrite) m.disableDepthWrite = true;
  if (flags.uvScroll && m instanceof PBRMaterial && m.albedoTexture) {
    scrollers.push({ texture: m.albedoTexture as Texture, u: flags.uvScroll[0], v: flags.uvScroll[1] });
  }
}

export interface UvScroller { texture: Texture | BaseTexture; u: number; v: number }

/** Advance scrolling textures (W3D UPerSec / VPerSec). */
export function tickScrollers(scrollers: readonly UvScroller[], dtSeconds: number): void {
  for (const s of scrollers) {
    const t = s.texture as Texture;
    t.uOffset = (t.uOffset + s.u * dtSeconds) % 1;
    t.vOffset = (t.vOffset + s.v * dtSeconds) % 1;
  }
}

/** A magenta/black checker used when a pack texture is absent (the pack normally ships __missing.png). */
export function missingTextureDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#000' : '#f0f'; g.fillRect(x, y, 1, 1); }
  return c.toDataURL('image/png');
}

export type { Scene };
export { genMaterialFlags };
