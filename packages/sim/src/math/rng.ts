// Logic RNG (plan 5.5, decision D3): xoshiro128** (Blackman and Vigna, public domain) seeded through SplitMix32.
// 32-bit integer operations only, so every engine gives identical streams. Real implementation (phase 0 kernel);
// owner after phase 0: WP-A (docs/components/rng.md and the pinned vectors).

import type { HashWriter, Rng } from '../contracts';
import { persistClasses } from '../persist/registry';

type State = readonly [number, number, number, number];

/** One SplitMix32 step: advances `state` by the golden-ratio constant and returns the mixed word. */
function splitMix32(state: number): { state: number; value: number } {
  const next = (state + 0x9e3779b9) | 0;
  let t = next ^ (next >>> 15);
  t = Math.imul(t, 0x85ebca6b);
  t ^= t >>> 13;
  t = Math.imul(t, 0xc2b2ae35);
  return { state: next, value: (t ^ (t >>> 16)) >>> 0 };
}

/** The four state words for a seed (the seed is taken modulo 2^32). Never all zero. */
export function seedState(seed: number): [number, number, number, number] {
  let s = seed | 0;
  const words: number[] = [];
  for (let i = 0; i < 4; i++) {
    const r = splitMix32(s);
    s = r.state;
    words.push(r.value);
  }
  const out: [number, number, number, number] = [words[0] ?? 0, words[1] ?? 0, words[2] ?? 0, words[3] ?? 0];
  if ((out[0] | out[1] | out[2] | out[3]) === 0) out[0] = 1;
  return out;
}

/** The logic stream as a class: its four words are fields, so a checkpoint saves them like any other state (save/load stage 2). */
export class XoshiroRng implements Rng {
  s0 = 0;
  s1 = 0;
  s2 = 0;
  s3 = 0;

  constructor(seed: number) {
    this.load(seedState(seed));
  }

  private load(st: State): void {
    if ((st[0] | st[1] | st[2] | st[3]) === 0) throw new Error('rng state must not be all zero');
    this.s0 = st[0] | 0;
    this.s1 = st[1] | 0;
    this.s2 = st[2] | 0;
    this.s3 = st[3] | 0;
  }

  next32(): number {
    // result = rotl(s1 * 5, 7) * 9
    const m = Math.imul(this.s1, 5);
    const result = Math.imul((m << 7) | (m >>> 25), 9) >>> 0;
    const t = this.s1 << 9;
    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = (this.s3 << 11) | (this.s3 >>> 21);
    return result;
  }

  int(lo: number, hi: number): number {
    if (!Number.isInteger(lo) || !Number.isInteger(hi) || hi < lo) throw new Error(`rng.int: bad range [${lo}, ${hi}]`);
    const range = hi - lo + 1;
    if (range > 0x100000000) throw new Error('rng.int: range exceeds 2^32');
    if (range === 0x100000000) return lo + this.next32();
    // Rejection sampling: discard the uneven tail so every residue is equally likely.
    const limit = 0x100000000 - (0x100000000 % range);
    let x = this.next32();
    while (x >= limit) x = this.next32();
    return lo + (x % range);
  }

  real(lo: number, hi: number): number {
    return lo + (this.next32() / 0x100000000) * (hi - lo);
  }

  getState(): State {
    return [this.s0 >>> 0, this.s1 >>> 0, this.s2 >>> 0, this.s3 >>> 0];
  }

  setState(st: State): void {
    this.load(st);
  }

  writeHash(h: HashWriter): void {
    h.u32(this.s0 >>> 0);
    h.u32(this.s1 >>> 0);
    h.u32(this.s2 >>> 0);
    h.u32(this.s3 >>> 0);
  }
}
persistClasses(XoshiroRng);

export function createRng(seed: number): Rng {
  return new XoshiroRng(seed);
}
