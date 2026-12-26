// Light pulses on the ground: the maths of EA's dynamic light on terrain and road vertices, in TypeScript beside the GLSL twin in `terrainShaderChunks.ts` (`lookPulseLight`).
//
// EA's `W3DDisplay::createLightPulse` makes a POINT `W3DDynamicLight` (inner radius 1, far attenuation to 1 + the nugget's radius, colour = ambient = diffuse) that ramps up and down;
// `HeightMapRenderObjClass::doTheDynamicLight` (HeightMap.cpp 175-261) then adds to the vertex light that the terrain baked from the map's lights, for each enabled light within range:
//
//     factor = clamp(1 - (dist - inner) / (range - inner), 0, 1)
//     shade  = clamp(dot((lightPos - vertex) / dist, normal) * factor, 0, 1)
//     light += shade * diffuse + factor * ambient            (per channel; the total is clamped to 0..1)
//
// `W3DDynamicLight::On_Frame_Update` scales colour and range with the pulse's strength (`setDecayRange`, `setDecayColor`; the range never drops below the inner radius). The road buffer
// does the same for its vertices (`W3DRoadBuffer::loadLit4PtSection`). The light changes the vertex colour the texture is multiplied by, so a lit ground never brightens past its own
// texture, and it follows the terrain: no plane crosses the ground, so no contour of the relief shows.
//
// The terrain shader here has no normal attribute, so the normal is the ground's up (0, 0, 1): `shade` is the light's elevation over the vertex, which is what EA's term reduces to on level ground.
import type { LightPulse } from '../fx/types';

export type Rgb = readonly [number, number, number];

/** The most pulses the ground shaders take in one frame (the pool of `lightPulses` is the same size). */
export const MAX_GROUND_PULSES = 8;

/** EA ignores a pulse whose reach is under two cells and a bit (`createLightPulse`: `innerRadius + attenuationWidth < 2 * PATHFIND_CELL_SIZE + 1`). */
export const MIN_PULSE_REACH = 2 * 10 + 1;

/** The inner radius `LightPulseFXNugget` passes (`FXList.cpp` 336 and 348). */
export const PULSE_INNER_RADIUS = 1;

/** One pulse as the shader reads it: where, the inner radius, the colour already scaled by the pulse's strength, and the far range already scaled likewise. */
export interface GroundPulse { x: number; y: number; z: number; inner: number; color: Rgb; range: number }

/** The strength 0..1 of a pulse `age` ticks after it started: a ramp up over `increaseTicks`, a ramp down over `decreaseTicks`, then nothing. */
export function pulseStrength(p: Pick<LightPulse, 'increaseTicks' | 'decreaseTicks'>, age: number): number {
  if (age < 0) return 0;
  if (age < p.increaseTicks) return age / p.increaseTicks;
  const down = age - p.increaseTicks;
  if (p.decreaseTicks <= 0) return down <= 0 ? 1 : 0;
  return Math.max(0, 1 - down / p.decreaseTicks);
}

/** The pulse as the shader takes it at `nowTick` (fractional ticks), or null when it is over, not yet started, or too small for EA to make. Colour 0..255 in the FX list, 0..1 here. */
export function groundPulse(p: LightPulse, nowTick: number): GroundPulse | null {
  if (PULSE_INNER_RADIUS + p.radius < MIN_PULSE_REACH) return null;
  const k = pulseStrength(p, nowTick - p.startTick);
  if (k <= 0) return null;
  const reach = PULSE_INNER_RADIUS + p.radius;
  return { x: p.x, y: p.y, z: p.z, inner: PULSE_INNER_RADIUS, color: [(p.color[0] / 255) * k, (p.color[1] / 255) * k, (p.color[2] / 255) * k], range: Math.max(PULSE_INNER_RADIUS, k * reach) };
}

/** The uniform arrays of `lookPulseA` (x, y, z, inner) and `lookPulseB` (r, g, b, range) for the strongest pulses, at most `MAX_GROUND_PULSES`. */
export function packGroundPulses(pulses: readonly GroundPulse[]): { a: number[]; b: number[]; count: number } {
  const list = pulses.slice(0, MAX_GROUND_PULSES);
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < MAX_GROUND_PULSES; i++) {
    const p = list[i];
    if (p === undefined) { a.push(0, 0, 0, 0); b.push(0, 0, 0, 0); continue; }
    a.push(p.x, p.y, p.z, p.inner);
    b.push(p.color[0], p.color[1], p.color[2], p.range);
  }
  return { a, b, count: list.length };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** `lookPulseLight(base, world)` of the shader: the vertex light `base` (0..1 per channel) with every pulse's `doTheDynamicLight` term added, clamped to 0..1. Untouched when no pulse reaches. */
export function pulseLightAt(base: Rgb, world: readonly [number, number, number], pulses: readonly GroundPulse[]): [number, number, number] {
  let r = base[0];
  let g = base[1];
  let b = base[2];
  let touched = false;
  for (const p of pulses.slice(0, MAX_GROUND_PULSES)) {
    const dx = world[0] - p.x;
    const dy = world[1] - p.y;
    const dz = world[2] - p.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist >= p.range || p.inner < 0.1 || dist < 1e-3) continue;
    const factor = clamp01(1 - (dist - p.inner) / (p.range - p.inner));
    const shade = clamp01(clamp01(-dz / dist) * factor);
    r += shade * p.color[0] + factor * p.color[0];
    g += shade * p.color[1] + factor * p.color[1];
    b += shade * p.color[2] + factor * p.color[2];
    touched = true;
  }
  return touched ? [clamp01(r), clamp01(g), clamp01(b)] : [base[0], base[1], base[2]];
}
