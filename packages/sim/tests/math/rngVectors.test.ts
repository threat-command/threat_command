// RNG vectors file (tests/vectors/rng.json), WP-A acceptance criterion 2: first 20 outputs for seeds 0, 1, 2^31.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/math/rng';

const file = JSON.parse(readFileSync(new URL('../vectors/rng.json', import.meta.url), 'utf8')) as {
  referenceState: { state: [number, number, number, number]; first5: number[] };
  seeds: Record<string, number[]>;
};

describe('rng vectors file', () => {
  it('pins the first 20 outputs for seeds 0, 1 and 2^31', () => {
    expect(Object.keys(file.seeds).sort()).toEqual(['0', '1', '2147483648']);
    for (const [seed, expected] of Object.entries(file.seeds)) {
      expect(expected).toHaveLength(20);
      const rng = createRng(Number(seed));
      expect(expected.map(() => rng.next32())).toEqual(expected);
    }
  });

  it('agrees with first outputs derived independently (Python big-int reference, see rng.test.ts)', () => {
    expect((file.seeds['0'] as number[]).slice(0, 4)).toEqual([421714071, 3306423891, 3703563693, 2338474910]);
    expect((file.seeds['1'] as number[]).slice(0, 4)).toEqual([1144403687, 1290228702, 3651710282, 626043614]);
    expect((file.seeds['2147483648'] as number[]).slice(0, 4)).toEqual([3347848652, 972358351, 1462315450, 785650183]);
  });

  it('xoshiro128** from the published reference state [1,2,3,4] gives 11520, 0, 5927040, 70819200, 2031721883', () => {
    const rng = createRng(0);
    rng.setState(file.referenceState.state);
    expect(file.referenceState.first5).toEqual([11520, 0, 5927040, 70819200, 2031721883]);
    expect(file.referenceState.first5.map(() => rng.next32())).toEqual([11520, 0, 5927040, 70819200, 2031721883]);
  });
});
