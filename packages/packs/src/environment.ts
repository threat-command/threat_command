// `zh-skin/environment.json` (gen.environment/0); Look milestone, docs/formats/environment.md, plan docs/plans/milestone-look.md 5.4 and 6. `gen.lod/0` is in lod.ts.
// Types only; validators are in validateEnvironment.ts. Owner of the importer side: WP-C (`packages/importer/src/skin/env/`). Readers: `packages/client/src/map/*`, `apps/game/src/render/scene.ts`.
/** `Weather.ini` and the `Weather` block of a map's `map.ini`: the camera-local snow box. Colours and counts as written. */
export interface WeatherSnowV0 {
  enabled: boolean;
  /** The converted snow texture, a pack path under `textures/`; null when the install lacks it. */
  texture: string | null;
  boxDimensions: number; boxDensity: number;
  frequencyScaleX: number; frequencyScaleY: number; amplitude: number; velocity: number;
  pointSize: number; maxPointSize: number; minPointSize: number;
  pointSprites: boolean; quadSize: number;
}

export type EnvironmentLightingV0 = 'map' | 'studio';
export interface EnvironmentTimesV0 { morning: number; afternoon: number; evening: number; night: number }

export interface EnvironmentV0 {
  schema: 'gen.environment/0';
  /** `map`: objects are lit by the map's own object lights (the Zero Hour skin). `studio`: the viewer's studio light (PBR unit packs from other sources). */
  lighting: EnvironmentLightingV0;
  /** `InfantryLight*Scale` of GameData.ini as multipliers (100 -> 1, 200 -> 2): infantry are lit this much brighter to be seen. */
  infantryLightScale: EnvironmentTimesV0;
  skyBox: {
    /** `DrawSkyBox`. */
    enabled: boolean;
    /** The sky box model, a pack path (`models/new_skybox.glb`); null when the install lacks it. */
    model: string | null;
    /** `SkyBoxPositionZ` and `SkyBoxScale`. */
    positionZ: number; scale: number;
    /** `Water.ini` `SkyboxTexture*` overrides (none in stock): pack paths. */
    textureOverrides: { north: string | null; east: string | null; south: string | null; west: string | null; up: string | null; down: string | null };
  };
  /** The cloud shadow map slid over terrain and roads (`cloudmap.tga`, off at night). */
  clouds: { texture: string | null; scrollPerSecond: [number, number]; offAtNight: boolean };
  /** The noise light map that breaks up terrain tiling (`Noise0000.tga`). */
  lightMap: { texture: string | null };
  /** The hard-coded water textures of `W3DWater.cpp`, converted: bubbles (sparkle), noise (bump), alpha edge, the moon, the caustics frames. */
  water: { bubbles: string | null; noise: string | null; alphaEdge: string | null; moon: string | null; caustics: string[] };
  /** `Weather.ini` defaults; a map's `look.weather` overrides it. */
  snow: WeatherSnowV0;
}
