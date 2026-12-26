// `zh-skin/lod.json` (gen.lod/0): the Low, Medium and High detail presets of GameLOD.ini; Look milestone, docs/formats/environment.md, plan docs/plans/milestone-look.md 3.1 and 6.
// Types only; the validator is in validateEnvironment.ts. Owner of the importer side: WP-C (`packages/importer/src/skin/env/lod.ts`). Readers: the options screen, the FX cap, shadows.
import type { ParticlePriorityV0 } from './fx';

export type LodPresetIdV0 = 'low' | 'medium' | 'high';
export interface LodPresetV0 {
  id: LodPresetIdV0;
  /** `MaxParticleCount`. */
  maxParticleCount: number;
  useShadowVolumes: boolean; useShadowDecals: boolean; useCloudMap: boolean; useLightMap: boolean; showSoftWaterEdge: boolean;
  /** `MaxTankTrackEdges`, `MaxTankTrackOpaqueEdges`, `MaxTankTrackFadeDelay` (converted to ticks). */
  maxTankTrackEdges: number; maxTankTrackOpaqueEdges: number; maxTankTrackFadeTicks: number;
  useBuildupScaffolds: boolean; useTreeSway: boolean; useEmissiveNightMaterials: boolean;
  /** 1 halves texture resolution. */
  textureReductionFactor: number;
  sampleCount2d: number; sampleCount3d: number; streamCount: number;
  /** From the `DynamicGameLOD` level of the same name: particles below `minParticlePriority` are not drawn, and `minParticleSkipPriority` and above are never skipped. */
  minParticlePriority: ParticlePriorityV0; minParticleSkipPriority: ParticlePriorityV0; particleSkipMask: number; debrisSkipMask: number;
}
/** `zh-skin/lod.json`. Presets in the order low, medium, high. */
export interface LodV0 {
  schema: 'gen.lod/0';
  presets: LodPresetV0[];
  /** `GameData.ini` `MaxParticleCount` (stock 2500): the cap when no preset applies. */
  gameDataMaxParticleCount: number;
}
