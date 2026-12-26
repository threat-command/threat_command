// The 2050 environment look proof (docs/plans/environment-look.md, P0): five slices of the look, all behind one flag so a frame without it is what it was.
//
//   ?envlook=proof              turns the five slices on (2050 game only: the callers check that the game is the 2050 one); the ground slice is on in every 2050 game without it
//   ?look=-envLit,-envClouds,-envShadows,-envGround,-envDecor     switches one slice off alone, as every look subsystem
//   ?envlit=dim|bright          the strength of the lit unexplored map (dim: 0.40, bright: 0.60 of full light)
//   ?envdecor=<n>               how many decor instances (grass tufts and small stones); 8000 when absent
//
// Pure: a query string in, the answer out; no Babylon and no DOM, so it is tested in Node.
import type { LookSubsystemId } from './contracts';
import { parseLookParam } from './params';

export type EnvSlice = 'lit' | 'clouds' | 'shadows' | 'ground' | 'decor';
export const ENV_SLICES: readonly EnvSlice[] = ['lit', 'clouds', 'shadows', 'ground', 'decor'];
export const ENV_SLICE_ID: Readonly<Record<EnvSlice, LookSubsystemId>> = { lit: 'envLit', clouds: 'envClouds', shadows: 'envShadows', ground: 'envGround', decor: 'envDecor' };

/** The strengths of the lit unexplored map: the light level of ground nobody has seen, of ground remembered, and how much colour the unexplored ground loses. */
export interface LitStrength { readonly unexplored: number; readonly fogged: number; readonly desaturate: number }
export const LIT_STRENGTHS: Readonly<Record<'dim' | 'bright', LitStrength>> = {
  dim: { unexplored: 0.4, fogged: 0.7, desaturate: 0.55 },
  bright: { unexplored: 0.6, fogged: 0.82, desaturate: 0.4 },
};

/** The sun's elevation of the 2050 game: 40 degrees, and 30 with the shadows slice on (a shadow is 1.2 and 1.7 times its caster's height). */
export const SUN_ELEVATION_DEG = 40;
export const SUN_ELEVATION_SHADOWS_DEG = 30;
export const DEFAULT_DECOR_COUNT = 8000;
/** The sun's bearing from the default camera's view (the camera looks along -z): 0 behind the camera, 180 facing it. `light2050.ts` takes it from here. */
export const SUN_BEARING_DEG = 155;

/** The unit vector from the ground toward the sun in sim axes (x east, y north, z up), for the ground's per-pixel light. */
export function sunTowardSim(elevationDeg: number, bearingDeg: number = SUN_BEARING_DEG): [number, number, number] {
  const a = (bearingDeg * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)];
}

export interface EnvLook {
  /** `?envlook=proof` is present. Everything below is false without it. */
  readonly proof: boolean;
  has(slice: EnvSlice): boolean;
  readonly lit: LitStrength;
  readonly decorCount: number;
}

export function parseEnvLook(search: string): EnvLook {
  const params = new URLSearchParams(search);
  const proof = params.get('envlook') === 'proof';
  const off = parseLookParam(params.get('look')).off;
  const lit = LIT_STRENGTHS[params.get('envlit') === 'bright' ? 'bright' : 'dim'];
  const n = Number(params.get('envdecor'));
  const decorCount = params.has('envdecor') && Number.isInteger(n) && n >= 0 && n <= 100000 ? n : DEFAULT_DECOR_COUNT;
  // the ground relief is not part of the proof any more: every 2050 game has it, `?look=-envGround` turns it off
  return { proof, has: (slice) => (proof || slice === 'ground') && !off.has(ENV_SLICE_ID[slice]), lit, decorCount };
}

/** The look of the page's own address (a page with no `location`, a test, has no proof). */
export function envLookFromLocation(): EnvLook {
  return parseEnvLook(typeof location === 'undefined' ? '' : location.search);
}
