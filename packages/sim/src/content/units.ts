// Unit conversions from ruleset units to sim units (plan 5.10, docs/formats/ruleset.md "Runtime conversions").
// Spec and literal vectors: docs/components/content-units.md and tests/content/units.test.ts.

import { PI } from '../math/dmath';

/** Float32 rounding, as EA's `Real` arithmetic. */
export function f32(v: number): number {
  return Math.fround(v);
}

/** Integer milliseconds to whole frames: `ceil(ms * 3 / 100)` (EA `ceilf(ms * 0.03f)`; equal for every ms 0..600000). 2000 ms is 60 ticks. */
export function msToTicks(ms: number): number {
  return Math.ceil((ms * 3) / 100);
}

/** Real milliseconds to frames, no rounding: `ms * fround(0.03)`. */
export function realMsToTicks(ms: number): number {
  return ms * f32(0.03);
}

/** Build time in seconds to frames: `trunc(fround(fround(sec) * 30))`. 2.1 s is 62 frames (63 in exact decimal). */
export function buildTimeToTicks(sec: number): number {
  return Math.trunc(f32(f32(sec) * 30));
}

/** Distance (or any quantity) per second to per tick. */
export function perSecToPerTick(v: number): number {
  return v / 30;
}

/** Per second squared to per tick squared. */
export function perSec2ToPerTick2(v: number): number {
  return v / 900;
}

/** Degrees per second to radians per tick: 180 deg/s is pi/30. */
export function degPerSecToRadPerTick(deg: number): number {
  return ((deg * PI) / 180) / 30;
}

export function degToRad(deg: number): number {
  return (deg * PI) / 180;
}

/** Percent to multiplier: 125 is 1.25. */
export function percentToMultiplier(p: number): number {
  return p / 100;
}

/**
 * Converts a component config (or any plain JSON value) by field-name suffix, renaming the key to its sim unit:
 * `*Ms` -> `*Ticks` (ceil), `*MsReal` -> `*Ticks` (no rounding), `*DegPerSec` -> `*RadPerTick`, `*Deg` -> `*Rad`,
 * `*PerSec2` -> `*PerTick2`, `*PerSec` -> `*PerTick`, `*Percent` -> `*Fraction`.
 * Other fields pass through; arrays and nested objects are converted recursively. Pure.
 */
export function convertUnits(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(convertUnits);
  if (typeof value !== 'object' || value === null) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    const v = (value as Record<string, unknown>)[key];
    const [name, converted] = convertField(key, v);
    out[name] = converted;
  }
  return out;
}

const SUFFIXES: readonly { suffix: string; rename: string; fn: (n: number) => number }[] = [
  { suffix: 'MsReal', rename: 'Ticks', fn: realMsToTicks },
  { suffix: 'DegPerSec', rename: 'RadPerTick', fn: degPerSecToRadPerTick },
  { suffix: 'PerSec2', rename: 'PerTick2', fn: perSec2ToPerTick2 },
  { suffix: 'PerSec', rename: 'PerTick', fn: perSecToPerTick },
  { suffix: 'Ms', rename: 'Ticks', fn: msToTicks },
  { suffix: 'Deg', rename: 'Rad', fn: degToRad },
  { suffix: 'Percent', rename: 'Fraction', fn: percentToMultiplier },
];

function convertField(key: string, value: unknown): [string, unknown] {
  for (const s of SUFFIXES) {
    if (key.length > s.suffix.length && key.endsWith(s.suffix)) {
      const base = key.slice(0, key.length - s.suffix.length);
      if (typeof value === 'number') return [base + s.rename, s.fn(value)];
      if (Array.isArray(value) && value.every((x) => typeof x === 'number')) return [base + s.rename, value.map((x: number) => s.fn(x))];
    }
  }
  return [key, convertUnits(value)];
}
