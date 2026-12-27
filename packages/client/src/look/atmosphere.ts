// The 2050 atmosphere look (track "atmosphere" of the Threat Command visual overhaul, solar.io 2026-12-05: "no flat backdrop. The world has a horizon, depth and weather."), behind one flag:
//
//   ?atmos=clear|golden|haze    preview one preset instead of the stable map pick (2050 games only); ?atmos=off disables it
//   ?look=-atmos                switches it off like every look subsystem
//
// The camera never shows the horizon in play (37.5 degrees down, 38.6 degrees of vertical view), so what sells depth is aerial perspective: haze that grows towards the top of the
// screen where the ground is about 2.7 times farther than at the bottom, a lower ground that is hazier than a high one, and a sun whose colour and direction light the ground and the
// units alike. The sky shows only at other pitches. Pure: a query string in, the answer out; no Babylon and no DOM, so it is tested in Node.
//
// THE PRESET TABLE (read it here, tune it here; every number is in this one object)
import type { LightV0, MapLookV0 } from '@threat-command/packs';
import { SUN_BEARING_DEG, SUN_ELEVATION_DEG, SUN_ELEVATION_SHADOWS_DEG, sunTowardSim } from './envLook';
import { parseLookParam } from './params';
import type { SeasonId } from './season';

export type Rgb = readonly [number, number, number];
export type AtmosId = 'clear' | 'golden' | 'haze';
export const ATMOS_IDS: readonly AtmosId[] = ['clear', 'golden', 'haze'];

export interface Atmosphere {
  readonly id: AtmosId;
  readonly fog: {
    readonly color: Rgb;
    /** Fog density per world unit at the base height (the optical depth is this times the path length through air that thin or thicker). */
    readonly density: number;
    /** How fast the density falls with height, per world unit: the fog's scale height is 1 / falloff. */
    readonly falloff: number;
    /** The height (world y) at which the density is `density`; ground below it is hazier. */
    readonly base: number;
    /** The distance along the view ray where the fog starts. */
    readonly start: number;
    /** The most of the haze colour that ever replaces the picture, 0..1. */
    readonly max: number;
  };
  /** The sky at other pitches than the game's: the horizon colour is the fog's so the edge melts. */
  readonly sky: { readonly zenith: Rgb; readonly horizon: Rgb };
  readonly sun: {
    readonly elevationDeg: number;
    readonly color: Rgb;
    /** A multiple of the 2050 sun's strength (`SUN_2050.sun`). */
    readonly intensity: number;
  };
  /** The sky light on the units: its colour, the colour from below, and its strength (`SUN_2050.hemi` is 0.05). */
  readonly hemi: { readonly color: Rgb; readonly ground: Rgb; readonly intensity: number };
  /** The terrain's baked vertex light, replacing the map look's own (ambient and one light along the sun). */
  readonly terrain: { readonly ambient: Rgb; readonly diffuse: Rgb };
  /** How much of the proof's tamed cloud shadow is kept (1: as the clouds slice draws it, 0: none). Only the clouds slice is affected. */
  readonly cloudShadow: number;
}

export const ATMOSPHERES: Readonly<Record<AtmosId, Atmosphere>> = {
  // crisp morning: cool blue-grey haze, a little at the top of the screen and none at the bottom; a near-white warm sun at 32 degrees
  clear: {
    id: 'clear',
    fog: { color: [0.70, 0.78, 0.86], density: 0.0006, falloff: 1 / 110, base: 0, start: 255, max: 0.25 },
    sky: { zenith: [0.30, 0.50, 0.80], horizon: [0.70, 0.78, 0.86] },
    sun: { elevationDeg: 32, color: [1.0, 0.96, 0.90], intensity: 1.0 },
    hemi: { color: [0.80, 0.88, 1.0], ground: [0.34, 0.34, 0.32], intensity: 0.10 },
    terrain: { ambient: [0.40, 0.44, 0.50], diffuse: [0.95, 0.90, 0.82] },
    cloudShadow: 1,
  },
  // Sunset: peach distance and a low copper key against cool shadow fill. Leave team paint and the HUD out of the grade.
  golden: {
    id: 'golden',
    fog: { color: [1.0, 0.65, 0.43], density: 0.00096, falloff: 1 / 110, base: 0, start: 240, max: 0.35 },
    sky: { zenith: [0.28, 0.40, 0.66], horizon: [1.0, 0.65, 0.43] },
    sun: { elevationDeg: 22, color: [1.0, 0.68, 0.41], intensity: 1.05 },
    hemi: { color: [0.55, 0.68, 1.0], ground: [0.30, 0.26, 0.22], intensity: 0.22 },
    terrain: { ambient: [0.38, 0.42, 0.54], diffuse: [1.54, 1.01, 0.50] },
    cloudShadow: 1,
  },
  // 2050 smog or overcast: grey-teal haze that is heavy and thick in the low ground, a soft high sun with less strength, weak cloud shadows
  haze: {
    id: 'haze',
    fog: { color: [0.60, 0.66, 0.68], density: 0.0019, falloff: 1 / 90, base: 0, start: 225, max: 0.38 },
    sky: { zenith: [0.46, 0.54, 0.58], horizon: [0.60, 0.66, 0.68] },
    sun: { elevationDeg: 45, color: [0.95, 0.96, 0.92], intensity: 0.65 },
    hemi: { color: [0.70, 0.78, 0.80], ground: [0.36, 0.38, 0.38], intensity: 0.18 },
    terrain: { ambient: [0.43, 0.55, 0.61], diffuse: [0.48, 0.54, 0.60] },
    cloudShadow: 0.4,
  },
};

/**
 * The light of a map with a season: one preset each, since the season is the weather (a summer map's preset comes from its id). `id` names the sound bed they share with the three above.
 */
export const SEASON_ATMOSPHERES: Readonly<Record<Exclude<SeasonId, 'summer'>, Atmosphere>> = {
  // A soft low gold: warm, but the ground carries the colour, so the light is much paler than the sunset's copper.
  autumn: {
    id: 'golden',
    fog: { color: [0.90, 0.80, 0.66], density: 0.00095, falloff: 1 / 110, base: 0, start: 240, max: 0.30 },
    sky: { zenith: [0.38, 0.50, 0.68], horizon: [0.90, 0.80, 0.66] },
    sun: { elevationDeg: 28, color: [1.0, 0.87, 0.68], intensity: 1.0 },
    hemi: { color: [0.68, 0.76, 0.94], ground: [0.38, 0.30, 0.20], intensity: 0.16 },
    terrain: { ambient: [0.43, 0.43, 0.47], diffuse: [1.14, 0.95, 0.68] },
    cloudShadow: 0.8,
  },
  // A low pale sun over snow: blue in the shade, almost white in the light, and lit from below by the ground.
  winter: {
    id: 'clear',
    fog: { color: [0.78, 0.84, 0.91], density: 0.00085, falloff: 1 / 110, base: 0, start: 245, max: 0.30 },
    sky: { zenith: [0.42, 0.55, 0.74], horizon: [0.78, 0.84, 0.91] },
    sun: { elevationDeg: 27, color: [1.0, 0.94, 0.86], intensity: 0.95 },
    hemi: { color: [0.72, 0.83, 1.0], ground: [0.50, 0.54, 0.60], intensity: 0.20 },
    terrain: { ambient: [0.50, 0.57, 0.68], diffuse: [0.76, 0.68, 0.56] },
    cloudShadow: 0.6,
  },
};

/** Mapless previews keep golden. Hash the content id, never the display name, match seed or session order. */
export const DEFAULT_ATMOS = 'golden' as const;

function mapAtmosphere(mapId: string): AtmosId {
  if (!mapId) return DEFAULT_ATMOS;
  let hash = 2166136261;
  for (let i = 0; i < mapId.length; i++) hash = Math.imul(hash ^ mapId.charCodeAt(i), 16777619);
  return ATMOS_IDS[(hash >>> 0) % ATMOS_IDS.length]!;
}

/** `?atmos=` wins; then the season's own light; then the stable pick from the map's id. */
export function parseAtmosphere(search: string, mapId = '', season: SeasonId = 'summer'): Atmosphere | null {
  const params = new URLSearchParams(search);
  if (parseLookParam(params.get('look')).off.has('atmos')) return null;
  const asked = params.get('atmos');
  if (asked === 'off') return null;
  const id = ATMOS_IDS.find((i) => i === asked);
  if (id === undefined && season !== 'summer') return SEASON_ATMOSPHERES[season];
  return ATMOSPHERES[id ?? mapAtmosphere(mapId)];
}

export function atmosphereFromLocation(mapId = '', season: SeasonId = 'summer'): Atmosphere | null {
  return parseAtmosphere(typeof location === 'undefined' ? '' : location.search, mapId, season);
}

/** The sun's elevation the 2050 game uses: the preset's, else 30 degrees with the shadows slice, else 40. Every user of the sun (units, baked prop shadows, ground relief) asks here. */
export function sunElevationDeg(atmos: Atmosphere | null, shadowsSlice: boolean): number {
  return atmos?.sun.elevationDeg ?? (shadowsSlice ? SUN_ELEVATION_SHADOWS_DEG : SUN_ELEVATION_DEG);
}

/** The unit vector from the ground toward the sun in Babylon axes (y up, the game's right-handed scene): what the sky's sun glow points at. */
export function sunTowardBabylon(elevationDeg: number, bearingDeg: number = SUN_BEARING_DEG): [number, number, number] {
  const s = sunTowardSim(elevationDeg, bearingDeg);
  return [s[0], s[2], -s[1]];
}

/** The map look with its terrain light replaced for the current time of day: an ambient and one light travelling along the preset's sun (EA's lightPos is the way the light goes). */
export function atmosphereLook(look: MapLookV0, atmos: Atmosphere): MapLookV0 {
  const toward = sunTowardSim(atmos.sun.elevationDeg);
  const light: LightV0 = { ambient: [...atmos.terrain.ambient], diffuse: [...atmos.terrain.diffuse], direction: [-toward[0], -toward[1], -toward[2]] };
  const now = look.lighting[look.timeOfDay];
  return { ...look, lighting: { ...look.lighting, [look.timeOfDay]: { ...now, terrain: [light] } } };
}

/** The `lookCloudTame` value that keeps `cloudShadow` of the proof's cloud contrast (tame 1 keeps 30 percent: the shader mixes the cloud map towards white by 0.7 * tame). */
export function cloudTameFor(cloudShadow: number): number {
  return (1 - 0.3 * cloudShadow) / 0.7;
}

// ---- the fog ----

/**
 * The shader's fog (`shroudLayer.ts`, `atmosFog`), in TypeScript so its arithmetic is tested. Exponential height fog integrated along the view ray: the density at height y is
 * `density * exp(-falloff * (y - base))`; from the camera at height `camY` the ray reaches a point `dist` away at height `pointY`. The integral from `start` to `dist` is closed form,
 * `a * (e0 - e1) / (b * dy)` with dy the ray's vertical slope; a level ray (`b * dy * span` tiny) is `a * e0 * span`. The share of the haze colour is `1 - exp(-optical depth)`, capped at `max`.
 */
export function fogAmount(f: Atmosphere['fog'], camY: number, pointY: number, dist: number): number {
  const span = dist - f.start;
  if (!(span > 0)) return 0;
  const dy = (pointY - camY) / dist;
  const ys = camY + f.start * dy;
  const exp0 = Math.exp(clampExp(-f.falloff * (ys - f.base)));
  const k = f.falloff * dy;
  const tau = Math.abs(k * span) < 1e-3 ? f.density * exp0 * span : (f.density * exp0 * (1 - Math.exp(clampExp(-k * span)))) / k;
  return Math.min(1 - Math.exp(-Math.max(tau, 0)), f.max);
}

const clampExp = (x: number): number => Math.max(-60, Math.min(60, x));
