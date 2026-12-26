// Validators and JSON Schemas of gen.environment/0 and gen.lod/0 (environment.ts, lod.ts, docs/formats/environment.md).
// Described once as tables in mapSchema.ts' vocabulary; tests/lookSchemas.test.ts keeps the files on disk equal to the rendering.
import { arr, bool, check, int, lit, num, obj, oneOf, render, nullable, path, tuple } from './mapSchema';
import type { T } from './mapSchema';
import type { EnvironmentV0, WeatherSnowV0 } from './environment';
import type { LodV0 } from './lod';
import { PARTICLE_PRIORITIES } from './validateFx';
import type { ValidationIssue, ValidationResult } from './validate';

export const ENVIRONMENT_LIGHTING = ['map', 'studio'] as const;
export const LOD_PRESET_IDS = ['low', 'medium', 'high'] as const;

const times: T = obj({ morning: num, afternoon: num, evening: num, night: num });

/** The snow box of `Weather.ini` and of a map's `Weather` block; shared by gen.environment/0 and gen.map-look/1. */
export const WEATHER_SNOW_TYPE: T = obj({
  enabled: bool, texture: nullable(path),
  boxDimensions: num, boxDensity: num, frequencyScaleX: num, frequencyScaleY: num, amplitude: num, velocity: num,
  pointSize: num, maxPointSize: num, minPointSize: num, pointSprites: bool, quadSize: num,
});

export const ENVIRONMENT_TYPE: T = obj({
  schema: lit('gen.environment/0'),
  lighting: oneOf(...ENVIRONMENT_LIGHTING),
  infantryLightScale: times,
  skyBox: obj({
    enabled: bool, model: nullable(path), positionZ: num, scale: num,
    textureOverrides: obj({ north: nullable(path), east: nullable(path), south: nullable(path), west: nullable(path), up: nullable(path), down: nullable(path) }),
  }),
  clouds: obj({ texture: nullable(path), scrollPerSecond: tuple(num, num), offAtNight: bool }),
  lightMap: obj({ texture: nullable(path) }),
  water: obj({ bubbles: nullable(path), noise: nullable(path), alphaEdge: nullable(path), moon: nullable(path), caustics: arr(path) }),
  snow: WEATHER_SNOW_TYPE,
});

const priority = oneOf(...PARTICLE_PRIORITIES);
export const LOD_TYPE: T = obj({
  schema: lit('gen.lod/0'),
  presets: arr(obj({
    id: oneOf(...LOD_PRESET_IDS), maxParticleCount: int(0),
    useShadowVolumes: bool, useShadowDecals: bool, useCloudMap: bool, useLightMap: bool, showSoftWaterEdge: bool,
    maxTankTrackEdges: int(0), maxTankTrackOpaqueEdges: int(0), maxTankTrackFadeTicks: int(0),
    useBuildupScaffolds: bool, useTreeSway: bool, useEmissiveNightMaterials: bool, textureReductionFactor: int(0),
    sampleCount2d: int(0), sampleCount3d: int(0), streamCount: int(0),
    minParticlePriority: priority, minParticleSkipPriority: priority, particleSkipMask: int(0), debrisSkipMask: int(0),
  }), 3, 3),
  gameDataMaxParticleCount: int(0),
});

export const ENVIRONMENT_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'environment.schema.json': { title: 'gen.environment/0: the sky, clouds, water extras, snow defaults and lighting mode of the skin pack', type: ENVIRONMENT_TYPE },
  'lod.schema.json': { title: 'gen.lod/0: the Low, Medium and High detail presets of the skin pack', type: LOD_TYPE },
};

export function renderEnvironmentSchema(file: string): string {
  const entry = ENVIRONMENT_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no environment schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: any, out: ValidationIssue[]) => void): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

/** The extra rules of a snow block, shared with gen.map-look/1. */
export function checkWeatherSnow(at: string, w: WeatherSnowV0, out: ValidationIssue[]): void {
  if (w.minPointSize > w.maxPointSize) out.push({ path: `${at}.minPointSize`, message: 'above maxPointSize' });
  if (w.boxDimensions <= 0) out.push({ path: `${at}.boxDimensions`, message: 'must be positive' });
}

export function validateEnvironment(v: unknown): ValidationResult<EnvironmentV0> {
  return run<EnvironmentV0>(ENVIRONMENT_TYPE, v, (d: EnvironmentV0, out) => {
    checkWeatherSnow('$.snow', d.snow, out);
    d.water.caustics.forEach((c, i) => { if (c.length === 0) out.push({ path: `$.water.caustics[${i}]`, message: 'empty path' }); });
  });
}

export function validateLod(v: unknown): ValidationResult<LodV0> {
  return run<LodV0>(LOD_TYPE, v, (d: LodV0, out) => {
    d.presets.forEach((p, i) => {
      if (p.id !== LOD_PRESET_IDS[i]) out.push({ path: `$.presets[${i}].id`, message: `presets are in the order ${LOD_PRESET_IDS.join(', ')}; got "${p.id}"` });
      if (p.maxTankTrackOpaqueEdges > p.maxTankTrackEdges) out.push({ path: `$.presets[${i}].maxTankTrackOpaqueEdges`, message: 'above maxTankTrackEdges' });
    });
  });
}
