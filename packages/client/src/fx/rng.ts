// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): the client RNG, seeded per system instance (never the sim stream, mutation A-8).
// Filled by WP-A. xoshiro128** seeded through SplitMix32, the algorithm of the sim's logic RNG (packages/sim/src/math/rng.ts) but a copy with its own state: a particle system draws from the stream
// of its own seed and never from the sim's (mutation A-8 shares them and `rng.test.ts` sees the sim hash move). 32-bit integer operations only, so every engine gives the same stream.
// `fxSeed(tick, sourceId, templateIndex, ordinal)` is the hash that seeds one system instance, so the same event stream gives the same particles at any frame rate.
export interface FxRng {
  /** The next 32-bit word. */
  next32(): number;
  /** [0, 1). */
  next(): number;
  /** `GameClientRandomValueReal(min, max)`: uniform between the two, in either order. */
  real(min: number, max: number): number;
  /** `GameClientRandomValue(lo, hi)`: an integer in [lo, hi]. */
  int(lo: number, hi: number): number;
}

function splitMix32(state: number): { state: number; value: number } {
  const next = (state + 0x9e3779b9) | 0;
  let t = next ^ (next >>> 15);
  t = Math.imul(t, 0x85ebca6b);
  t ^= t >>> 13;
  t = Math.imul(t, 0xc2b2ae35);
  return { state: next, value: (t ^ (t >>> 16)) >>> 0 };
}

/** The seed of one system instance: a mixing hash of the four parts (FNV-1a over the words with a final avalanche). Pinned by `rng.test.ts`. */
export function fxSeed(tick: number, sourceId: number, templateIndex: number, ordinal: number): number {
  let h = 0x811c9dc5;
  for (const v of [tick, sourceId, templateIndex, ordinal]) {
    h = Math.imul(h ^ (v >>> 0), 0x01000193) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  }
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return h >>> 0;
}

export function createFxRng(seed: number): FxRng {
  let s = seed | 0;
  const words: number[] = [];
  for (let i = 0; i < 4; i++) { const r = splitMix32(s); s = r.state; words.push(r.value); }
  let s0 = words[0] as number | 0;
  let s1 = words[1] as number | 0;
  let s2 = words[2] as number | 0;
  let s3 = words[3] as number | 0;
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1;
  const next32 = (): number => {
    const m = Math.imul(s1, 5);
    const result = Math.imul((m << 7) | (m >>> 25), 9) >>> 0;
    const t = s1 << 9;
    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = (s3 << 11) | (s3 >>> 21);
    return result;
  };
  const next = (): number => next32() / 0x100000000;
  return {
    next32,
    next,
    real: (min, max) => min + next() * (max - min),
    int: (lo, hi) => (hi <= lo ? lo : lo + Math.floor(next() * (hi - lo + 1))),
  };
}
