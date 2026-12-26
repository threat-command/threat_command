// The baked prop shadows of the 2050 environment look proof, on the GPU side: the whole-map mask (envShadowMask.ts) as one R8 texture that the terrain and road shaders sample
// (`lookBake`, map/terrainShaderChunks.ts), bound through the world uniforms' binder like the live shadow map. The mask's bytes live in `ShadowMask.data`, so the texture can always be
// made again from them; the material's sampler holds a stand-in (a white texel) whenever the bake is off.
import { Constants, RawTexture, Vector4, type Scene, type ShaderMaterial } from '@babylonjs/core';
import type { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import { whiteTexture } from '@threat-command/client/map/lookTextures';
import { SUN_ELEVATION_SHADOWS_DEG } from '@threat-command/client/look/envLook';
import { ShadowMask, maskSizeFor, shadowShift } from './envShadowMask';
import type { PropLayer } from './propLayer';

/** How dark and how blue a baked shadow is: the ground colour times `(1 - a) + a * tint`. */
export const BAKE_TINT: readonly [number, number, number, number] = [0.35, 0.42, 0.6, 0.85];

export interface BakeStats { size: number; megabytes: number; instances: number; triangles: number; coveragePercent: number; ms: number; bakes: number }

export class EnvShadowBake {
  readonly mask: ShadowMask;
  private tex: RawTexture | null = null;
  private readonly unbind: () => void;
  private readonly map = new Vector4(0, 0, 0, 0);
  private readonly color = new Vector4(BAKE_TINT[0], BAKE_TINT[1], BAKE_TINT[2], BAKE_TINT[3]);
  private disposed = false;
  /** The materials whose sampler holds the mask. */
  private readonly bound = new Set<ShaderMaterial>();
  stats: BakeStats;

  /** `width` and `height` are the map's playable extent in sim units, from the origin. */
  constructor(private readonly scene: Scene, world: WorldLookUniforms, width: number, height: number) {
    const extent = Math.max(width, height);
    const size = maskSizeFor(extent);
    this.mask = new ShadowMask(size, 0, 0, extent / size);
    this.map.set(1 / extent, 0, 0, 0);
    this.stats = { size, megabytes: (size * size) / (1 << 20), instances: 0, triangles: 0, coveragePercent: 0, ms: 0, bakes: 0 };
    this.unbind = world.addBinder((m) => this.bind(m));
  }

  private bind(m: ShaderMaterial): void {
    if (this.tex === null) return; // the stand-in the material got at its creation stays
    this.bound.add(m);
    m.setTexture('lookBakeMask', this.tex);
    m.setVector4('lookBakeMap', this.map);
    m.setVector4('lookBakeColor', this.color);
  }

  /** Makes the mask again from the props now alive and uploads it; the first call makes the texture. Returns what it cost. */
  bake(props: PropLayer, elevationDeg: number = SUN_ELEVATION_SHADOWS_DEG): BakeStats {
    const t0 = performance.now();
    this.mask.clear();
    const drawn = props.bakeShadows(this.mask, shadowShift(elevationDeg));
    if (this.tex === null) {
      const size = this.mask.size;
      this.tex = RawTexture.CreateRTexture(this.mask.data, size, size, this.scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_UNSIGNED_BYTE);
      this.tex.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      this.tex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    } else {
      this.tex.update(this.mask.data);
    }
    this.map.w = 1;
    this.stats = {
      ...this.stats, instances: drawn.instances, triangles: drawn.triangles, coveragePercent: Math.round((1000 * this.mask.coverage()) / (this.mask.size * this.mask.size)) / 10,
      ms: Math.round(performance.now() - t0), bakes: this.stats.bakes + 1,
    };
    return this.stats;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unbind();
    this.map.w = 0;
    // the materials that held the mask get the stand-in back before it goes (an unbound sampler on a dead texture stopped the terrain drawing once, report 20261103-200546)
    const stand = whiteTexture(this.scene);
    for (const m of this.bound) m.setTexture('lookBakeMask', stand);
    this.bound.clear();
    this.tex?.dispose();
    this.tex = null;
  }
}
