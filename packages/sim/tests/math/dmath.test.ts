// dmath (plan 5.5, WP-A acceptance criterion 2): accuracy against Math.* over 10^5 sampled inputs per function,
// and 50+ pinned exact outputs (tests/vectors/dmath.json) that a future port must reproduce bit for bit.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { acos, asin, atan2, cos, exp, log, pow, sin, tan } from '../../src/math/dmath';
import { createRng } from '../../src/math/rng';

const TOL = 1e-12;
const SAMPLES = 100_000;

const vectorFile = JSON.parse(readFileSync(new URL('../vectors/dmath.json', import.meta.url), 'utf8')) as {
  vectors: { fn: string; args: number[]; bits: string }[];
};

const scratch = new DataView(new ArrayBuffer(8));
function bitsOf(v: number): string {
  scratch.setFloat64(0, v);
  return scratch.getUint32(0).toString(16).padStart(8, '0') + scratch.getUint32(4).toString(16).padStart(8, '0');
}

const IMPL: Record<string, (a: number, b: number) => number> = {
  sin: (a) => sin(a), cos: (a) => cos(a), tan: (a) => tan(a), atan2: (a, b) => atan2(a, b),
  asin: (a) => asin(a), acos: (a) => acos(a), exp: (a) => exp(a), log: (a) => log(a), pow: (a, b) => pow(a, b),
};

type Rng = ReturnType<typeof createRng>;

function worstError(sample: (r: Rng) => number, ours: (x: number) => number, ref: (x: number) => number, relative: boolean): { worst: number; at: number } {
  const r = createRng(20261019);
  let worst = 0;
  let at = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const x = sample(r);
    const want = ref(x);
    const err = Math.abs(ours(x) - want) / (relative ? Math.max(1, Math.abs(want)) : 1);
    if (!(err <= worst)) { worst = err; at = x; }
  }
  return { worst, at };
}

describe('dmath accuracy vs Math (max error <= 1e-12 over 10^5 samples per function)', () => {
  const cases: [string, (r: Rng) => number, (x: number) => number, (x: number) => number, boolean][] = [
    ['sin', (r) => r.real(-1000, 1000), sin, Math.sin, false],
    ['cos', (r) => r.real(-1000, 1000), cos, Math.cos, false],
    ['tan', (r) => r.real(-1000, 1000), tan, Math.tan, true],
    ['asin', (r) => r.real(-1, 1), asin, Math.asin, false],
    ['acos', (r) => r.real(-1, 1), acos, Math.acos, false],
    ['exp', (r) => r.real(-50, 50), exp, Math.exp, true],
    ['log', (r) => r.real(0.001, 1000), log, Math.log, false],
  ];
  for (const [name, sample, ours, ref, relative] of cases) {
    it(`${name}`, () => {
      const { worst, at } = worstError(sample, ours, ref, relative);
      expect(worst, `worst at ${at}`).toBeLessThanOrEqual(TOL);
    });
  }

  it('atan2 over all quadrants', () => {
    const r = createRng(7);
    let worst = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const y = r.real(-1000, 1000);
      const x = r.real(-1000, 1000);
      worst = Math.max(worst, Math.abs(atan2(y, x) - Math.atan2(y, x)));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it('pow with fractional and integer exponents (relative error)', () => {
    const r = createRng(11);
    let worst = 0;
    for (let i = 0; i < SAMPLES; i++) {
      const x = r.real(0.001, 1000);
      const y = i % 2 === 0 ? r.real(-3, 3) : r.int(-8, 8);
      const want = Math.pow(x, y);
      worst = Math.max(worst, Math.abs(pow(x, y) - want) / Math.abs(want));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it('range reduction keeps accuracy for large angles (up to 1e6)', () => {
    const r = createRng(13);
    let worst = 0;
    for (let i = 0; i < 20_000; i++) {
      const x = r.real(-1e6, 1e6);
      worst = Math.max(worst, Math.abs(sin(x) - Math.sin(x)), Math.abs(cos(x) - Math.cos(x)));
    }
    expect(worst).toBeLessThanOrEqual(TOL);
  });

  it('known exact values and edge cases', () => {
    expect(pow(2, 10)).toBe(1024);
    expect(pow(2, -3)).toBe(0.125);
    expect(pow(5, 0)).toBe(1);
    expect(exp(0)).toBe(1);
    expect(log(1)).toBe(0);
    expect(atan2(1, 0)).toBe(Math.PI / 2);
    expect(atan2(-1, 0)).toBe(-Math.PI / 2);
    expect(atan2(0, -1)).toBeCloseTo(Math.PI, 15);
    expect(atan2(-0, -1)).toBeCloseTo(-Math.PI, 15);
    expect(sin(0)).toBe(0);
    expect(Number.isNaN(sin(Infinity))).toBe(true);
    expect(Number.isNaN(asin(1.5))).toBe(true);
    expect(Number.isNaN(log(-1))).toBe(true);
    expect(log(0)).toBe(-Infinity);
    expect(exp(1000)).toBe(Infinity);
  });
});

describe('dmath pinned vectors (tests/vectors/dmath.json)', () => {
  it('has at least 50 vectors covering every function', () => {
    expect(vectorFile.vectors.length).toBeGreaterThanOrEqual(50);
    const fns = new Set(vectorFile.vectors.map((v) => v.fn));
    expect([...fns].sort()).toEqual(['acos', 'asin', 'atan2', 'cos', 'exp', 'log', 'pow', 'sin', 'tan']);
  });

  it('every output matches its pinned bits exactly', () => {
    const bad: string[] = [];
    for (const v of vectorFile.vectors) {
      const f = IMPL[v.fn] as (a: number, b: number) => number;
      const got = bitsOf(f(v.args[0] as number, v.args[1] ?? 0));
      if (got !== v.bits) bad.push(`${v.fn}(${v.args.join(', ')}) = ${got}, pinned ${v.bits}`);
    }
    expect(bad).toEqual([]);
  });

  it('pinned vectors are also close to Math (so a wrong pin cannot hide a wrong implementation)', () => {
    for (const v of vectorFile.vectors) {
      const fn = (Math as unknown as Record<string, (...a: number[]) => number>)[v.fn] as (...a: number[]) => number;
      const want = fn(...v.args);
      const got = (IMPL[v.fn] as (a: number, b: number) => number)(v.args[0] as number, v.args[1] ?? 0);
      expect(Math.abs(got - want) / Math.max(1, Math.abs(want)), `${v.fn}(${v.args.join(', ')})`).toBeLessThanOrEqual(TOL);
    }
  });
});
