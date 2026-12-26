// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): alpha and colour keyframe interpolation (at most 8 keys, linear between keys, MAX_KEYFRAMES = 8, ParticleSys.h:71); mutation A-2.
// Filled by WP-A. A particle does not evaluate a curve: `Particle::update` adds a per-tick rate and, when its age reaches the next key's frame, jumps to that key's value and recomputes the rate to the key after
// (ParticleSys.cpp:215-251, 405-450). `alphaRate` / `colorRate` are those two computations; `alphaAt` / `colorAt` replay the stepping from age 0 for tools and tests (the colour one without the colour scale).
import type { ParticleAlphaKeyV0, ParticleColorKeyV0 } from '@threat-command/packs';

export const MAX_KEYFRAMES = 8;

/**
 * `Particle::computeAlphaRate`: the change per tick from key `target - 1` to key `target`. Zero when the target key's frame is 0 (the end of the animation) or when `target` is past the keys
 * (EA reads one element beyond its array there; the rate that read gives is garbage, nothing relies on it).
 */
export function alphaRate(values: ArrayLike<number>, frames: ArrayLike<number>, target: number): number {
  if (target >= MAX_KEYFRAMES || target < 1) return 0;
  const f = frames[target] ?? 0;
  if (f === 0) return 0;
  const time = f - (frames[target - 1] ?? 0);
  return time === 0 ? 0 : ((values[target] ?? 0) - (values[target - 1] ?? 0)) / time;
}

/** `Particle::computeColorRate` for one channel (`channel` values are the 0..1 keys of that channel). */
export function colorRate(channel: ArrayLike<number>, frames: ArrayLike<number>, target: number): number {
  if (target >= MAX_KEYFRAMES || target < 1) return 0;
  const f = frames[target] ?? 0;
  if (f === 0) return 0;
  const time = f - (frames[target - 1] ?? 0);
  return time === 0 ? 0 : ((channel[target] ?? 0) - (channel[target - 1] ?? 0)) / time;
}

/**
 * The alpha after the update at `age` ticks since creation (a particle is updated on the tick it is made, age 0) for fixed key values (the random range of each key already drawn): the stepping of
 * `Particle::update` replayed from the first update.
 */
export function alphaAt(keys: readonly ParticleAlphaKeyV0[], age: number): number {
  const values = keys.map((k) => k.range[0]);
  const frames = keys.map((k) => k.frame);
  if (values.length === 0) return 0;
  let alpha = values[0] as number;
  let target = 1;
  let rate = alphaRate(values, frames, target);
  for (let t = 0; t <= age; t++) {
    alpha += rate;
    if (target < MAX_KEYFRAMES && (frames[target] ?? 0) !== 0) {
      if (t >= (frames[target] as number)) {
        alpha = values[target] as number;
        target++;
        rate = alphaRate(values, frames, target);
      }
    } else rate = 0;
    alpha = Math.min(1, Math.max(0, alpha));
  }
  return alpha;
}

/** The colour (0..255) after the update at `age`: the same stepping per channel, without the per-tick colour scale. */
export function colorAt(keys: readonly ParticleColorKeyV0[], age: number): [number, number, number] {
  if (keys.length === 0) return [0, 0, 0];
  const frames = keys.map((k) => k.frame);
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const ch = keys.map((k) => k.rgb[c] as number / 255);
    let v = ch[0] as number;
    let target = 1;
    let rate = colorRate(ch, frames, target);
    for (let t = 0; t <= age; t++) {
      v += rate;
      if (target < MAX_KEYFRAMES && (frames[target] ?? 0) !== 0) {
        if (t >= (frames[target] as number)) { target++; rate = colorRate(ch, frames, target); }
      } else rate = 0;
      v = Math.min(1, Math.max(0, v));
    }
    out[c] = v * 255;
  }
  return out;
}
