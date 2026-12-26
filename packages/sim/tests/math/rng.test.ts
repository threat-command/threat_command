import { describe, expect, it } from 'vitest';
import { createHashWriter, createRng, seedState } from '../../src';

// Expected values come from an independent implementation of SplitMix32 seeding and xoshiro128** written in
// Python big-integer arithmetic from the published algorithm definitions, not from this code.
const VECTORS: ReadonlyArray<[number, number[]]> = [
  [0, [421714071, 3306423891, 3703563693, 2338474910, 441977797, 8869827, 2340691860, 3374835118]],
  [1, [1144403687, 1290228702, 3651710282, 626043614, 3583050788, 99905206, 2109065978, 683641877]],
  [2 ** 31, [3347848652, 972358351, 1462315450, 785650183, 3747737173, 1176203628, 1029789083, 3657046344]],
];

describe('xoshiro128** with SplitMix32 seeding (decision D3)', () => {
  for (const [seed, expected] of VECTORS) {
    it(`seed ${seed} produces the pinned first ${expected.length} outputs`, () => {
      const rng = createRng(seed);
      expect(expected.map(() => rng.next32())).toEqual(expected);
    });
  }

  it('state after 8 draws from seed 1 matches the reference', () => {
    const rng = createRng(1);
    for (let i = 0; i < 8; i++) rng.next32();
    expect(rng.getState()).toEqual([2066356355, 1149750472, 2164309313, 549954520]);
  });

  it('never seeds an all-zero state', () => {
    for (let seed = -3; seed < 200; seed++) expect(seedState(seed).some((w) => w !== 0)).toBe(true);
  });

  it('getState/setState round-trips and resumes the stream', () => {
    const a = createRng(9);
    for (let i = 0; i < 10; i++) a.next32();
    const saved = a.getState();
    const next = [a.next32(), a.next32()];
    const b = createRng(1234);
    b.setState(saved);
    expect([b.next32(), b.next32()]).toEqual(next);
    expect(() => b.setState([0, 0, 0, 0])).toThrow(/all zero/);
  });

  it('int(lo, hi) is inclusive, in range and covers every value (rejection sampling)', () => {
    const rng = createRng(5);
    const seen = new Map<number, number>();
    for (let i = 0; i < 6000; i++) {
      const v = rng.int(-2, 3);
      expect(Number.isInteger(v) && v >= -2 && v <= 3).toBe(true);
      seen.set(v, (seen.get(v) ?? 0) + 1);
    }
    expect([...seen.keys()].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2, 3]);
    for (const n of seen.values()) expect(n).toBeGreaterThan(800); // each ~1000 of 6000
    expect(rng.int(7, 7)).toBe(7);
    expect(() => rng.int(3, 2)).toThrow();
  });

  it('int has no modulo bias: a range that does not divide 2^32 still comes out uniform', () => {
    const rng = createRng(11);
    const range = 3_000_000_000; // 2^32 mod range is large, so naive modulo would favour the low residues ~2x
    let low = 0;
    const n = 20000;
    for (let i = 0; i < n; i++) if (rng.int(0, range - 1) < range / 2) low++;
    expect(low / n).toBeGreaterThan(0.48);
    expect(low / n).toBeLessThan(0.52);
  });

  it('real(lo, hi) stays in [lo, hi)', () => {
    const rng = createRng(2);
    for (let i = 0; i < 2000; i++) {
      const v = rng.real(-1.5, 2.5);
      expect(v >= -1.5 && v < 2.5).toBe(true);
    }
  });

  it('writeHash covers all four state words', () => {
    const digest = (rng: ReturnType<typeof createRng>) => {
      const h = createHashWriter();
      rng.writeHash(h);
      return h.digest();
    };
    const a = createRng(1);
    const base = digest(a);
    for (let word = 0; word < 4; word++) {
      const s = [...a.getState()] as [number, number, number, number];
      s[word] = (s[word] as number) ^ 1;
      const b = createRng(1);
      b.setState(s);
      expect(digest(b)).not.toBe(base);
    }
  });
});
