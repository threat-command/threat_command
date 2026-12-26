// Tree sway (WP-B): W3DTreeBuffer::updateSway and drawTrees.
import { describe, expect, it } from 'vitest';
import { DEFAULT_BREEZE, MAX_SWAY_TYPES, NUM_SWAY_ENTRIES, Sway, TreeSway, swayMatrix, swayTable } from '../../src/render/sway';

const still = { ...DEFAULT_BREEZE, randomness: 0 };

describe('the breeze table', () => {
  it('has 100 entries; entry 0 leans by lean + intensity along the wind (60 degrees: x sin, y cos)', () => {
    const t = swayTable(DEFAULT_BREEZE);
    expect(t).toHaveLength(NUM_SWAY_ENTRIES);
    // angle = 0.07 PI/4 * 2 = 0.10996, sin 0.10973, cos 0.99396
    expect(t[0]![0]).toBeCloseTo(Math.sin(Math.PI / 3) * 0.10973429, 6);
    expect(t[0]![1]).toBeCloseTo(Math.cos(Math.PI / 3) * 0.10973429, 6);
    expect(t[0]![2]).toBeCloseTo(0.99396 - 1, 4);
  });

  it('with no intensity the swing is a constant lean; with no lean and no intensity, no sway at all', () => {
    const lean = swayTable({ ...DEFAULT_BREEZE, intensity: 0 });
    expect(lean[0]).toEqual(lean[50]);
    const none = swayTable({ ...DEFAULT_BREEZE, intensity: 0, lean: 0 });
    expect(none.every((v) => v[0] === 0 && v[1] === 0 && v[2] === 0)).toBe(true);
  });
});

describe('Sway', () => {
  it('steps through the table at 100 / period entries a frame: 30 frames of a 150 frame period is entry 20', () => {
    const s = new Sway(still);
    s.advance(30);
    const t = swayTable(still);
    const f = s.factorOf(3);
    expect(f[0]).toBeCloseTo(t[20]![0], 9);
    expect(f[1]).toBeCloseTo(t[20]![1], 9);
    expect(f[2]).toBeCloseTo(t[20]![2], 9);
  });

  it('interpolates between entries and wraps at 99', () => {
    const s = new Sway(still);
    s.advance(0.75); // offset 0.5
    const t = swayTable(still);
    expect(s.factorOf(0)[0]).toBeCloseTo((t[0]![0] + t[1]![0]) / 2, 9);
    const w = new Sway(still);
    w.advance(149); // 99.33 -> wraps to 0.33
    expect(w.factorOf(0)[0]).toBeCloseTo(t[0]![0] * (1 - 0.3333333) + t[1]![0] * 0.3333333, 4);
  });

  it('randomness gives each sway type its own speed and strength, repeatably', () => {
    const a = new Sway(DEFAULT_BREEZE, 9);
    const b = new Sway(DEFAULT_BREEZE, 9);
    a.advance(40); b.advance(40);
    expect(a.factorOf(2)).toEqual(b.factorOf(2));
    const types = new Set(Array.from({ length: MAX_SWAY_TYPES }, (_, i) => a.factorOf(i)[0].toFixed(8)));
    expect(types.size).toBeGreaterThan(5);
  });
});

describe('swayMatrix', () => {
  it('shears by height: a point one unit up moves by (fx, fy, fz); the foot (translation) stays', () => {
    const base = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1]);
    const out = new Float32Array(16);
    swayMatrix(base, 0, [0.1, -0.2, -0.01], out, 0);
    // row 2 is the z axis: (0, 0, 1) becomes (0.1, -0.2, 0.99)
    expect(Array.from(out.slice(8, 11))).toEqual([expect.closeTo(0.1, 6), expect.closeTo(-0.2, 6), expect.closeTo(0.99, 6)]);
    expect(Array.from(out.slice(12))).toEqual([5, 6, 7, 1]);
    // the x and y axes are untouched
    expect(Array.from(out.slice(0, 3))).toEqual([1, 0, 0]);
  });
});

describe('TreeSway', () => {
  const identity = (n: number): Float32Array => {
    const m = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) m.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, i, 0, 0, 1], i * 16);
    return m;
  };

  it('moves the trees when on and puts them back upright when switched off (Low detail)', () => {
    const matrices = identity(3);
    let refreshed = 0;
    const t = new TreeSway();
    t.add({ matrices, refresh: () => { refreshed++; } });
    t.step(true, 30);
    expect(matrices[8]).not.toBe(0);
    expect(refreshed).toBe(1);
    t.step(false, 1);
    expect(Array.from(matrices.slice(8, 11))).toEqual([0, 0, 1]);
    t.step(false, 1);
    expect(refreshed).toBe(2); // restored once, not every frame
  });

  it('a tree cleared for construction (a zero matrix) is not brought back', () => {
    const matrices = identity(2);
    matrices.fill(0, 16, 32);
    const t = new TreeSway();
    t.add({ matrices, refresh: () => undefined });
    t.step(true, 30);
    expect(Array.from(matrices.slice(16, 32)).every((v) => v === 0)).toBe(true);
    t.step(false, 1);
    expect(Array.from(matrices.slice(16, 32)).every((v) => v === 0)).toBe(true);
  });

  it('each tree has a sway type, so neighbours do not swing in step', () => {
    const matrices = identity(200);
    const t = new TreeSway();
    t.add({ matrices, refresh: () => undefined });
    t.step(true, 20);
    const xs = new Set<string>();
    for (let i = 0; i < 200; i++) xs.add((matrices[i * 16 + 8] as number).toFixed(6));
    expect(xs.size).toBeGreaterThan(5);
  });
});
