// The rules of the marks 2050 units leave on the ground: who leaves them, which ground takes them, how an army wears a path instead of drawing over it, and the fixed pool they live in.
import { describe, expect, it } from 'vitest';
import { MARK_CAP, MARK_STRIDE, MARK_STYLE, MarkPool, SurfaceMap, WEAR_FULL, Wear, leavesMarks, printScale, surfaceOfType, takeOf, type Mark, type MarkPose } from '../../src/render/groundMarks';

const pose = (over: Partial<MarkPose> = {}): MarkPose => ({ airborne: false, contained: false, dead: false, ghost: false, masked: false, detected: false, stealthOpacity: 0, obscured: false, deadTemplate: null, ...over });
const mark = (over: Partial<Mark> = {}): Mark => ({ kind: 'belt', corners: [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1], v0: 0, v1: 4, strength: 0.6, tint: [0.1, 0.2, 0.3], ax: 100, ay: 100, bx: 110, by: 100, foreign: false, ...over });
const all = (): boolean => true;

describe('who leaves marks', () => {
  it('a unit on the ground does; one that flies, rides, is dead or is a remembered picture does not', () => {
    expect(leavesMarks(pose())).toBe(true);
    for (const over of [{ airborne: true }, { contained: true }, { dead: true }, { ghost: true }, { deadTemplate: 'u2050.Sabre' }]) expect(leavesMarks(pose(over)), JSON.stringify(over)).toBe(false);
  });

  it('a stealthed unit leaves none, whoever is looking: its owner sees it faint, a detecting enemy sees it, a shield hides its shape', () => {
    for (const over of [{ stealthOpacity: 0.4 }, { masked: true }, { detected: true }, { obscured: true }]) expect(leavesMarks(pose(over)), JSON.stringify(over)).toBe(false);
  });
});

describe('which ground takes them', () => {
  it('reads every kind of 2050 ground from its paint', () => {
    expect(['DesertSand', 'Dirt', 'DarkGrass', 'CropRows', 'Snow', 'PackedSnow', 'Gravel', 'RockCliff', 'Ice', 'Cobble', 'Asphalt', 'ConcretePaving'].map((n) => surfaceOfType(`u2050.terrain.${n}`)))
      .toEqual(['sand', 'dirt', 'grass', 'grass', 'snow', 'snow', 'firm', 'firm', 'firm', 'paved', 'paved', 'paved']);
    expect(surfaceOfType(null)).toBe('none');
  });

  it('takes belts as a faint scuff on paving, and no tyres or feet there', () => {
    expect(takeOf('belt', 'paved')).toBe(0.3);
    expect([takeOf('tyre', 'paved'), takeOf('foot', 'paved'), takeOf('pad', 'paved')]).toEqual([0, 0, 0]);
    expect([takeOf('belt', 'sand'), takeOf('tyre', 'grass'), takeOf('foot', 'dirt'), takeOf('pad', 'snow')]).toEqual([1, 1.12, 1, 1]);
    for (const kind of ['belt', 'tyre', 'foot', 'pad'] as const) expect(takeOf(kind, 'none')).toBe(0);
    expect([printScale('foot', 'sand'), printScale('foot', 'grass'), printScale('pad', 'grass')]).toEqual([1, 1.6, 1.3]); // a boot treads the grass flat round it
  });

  it('puts water and bridges over the paint, and a road over both the paint and the water note', () => {
    const map = new SurfaceMap({
      width: 400, height: 400, typeAt: () => 'u2050.terrain.Grass', inWater: (x) => x > 200 && x < 300,
      roads: [{ from: [0, 100], to: [400, 100], half: 16, surface: 'paved' }, { from: [190, 300], to: [310, 300], half: 24, surface: 'none' }],
    });
    expect(map.at(50, 200)).toBe('grass');
    expect(map.at(250, 200)).toBe('none'); // the river
    expect(map.at(50, 100)).toBe('paved');
    expect(map.at(50, 130)).toBe('grass'); // beside the road
    expect(map.at(250, 300)).toBe('none'); // the bridge
    expect([map.at(-5, 50), map.at(50, 401)]).toEqual(['none', 'none']); // off the map
  });
});

describe('worn ground', () => {
  it('takes less from each unit of a column, and never fills in', () => {
    const wear = new Wear();
    const got = Array.from({ length: 30 }, () => wear.take(500, 500, 0.62, 1));
    expect(got[0]).toBeCloseTo(0.62, 5);
    expect(got[1]!).toBeLessThan(got[0]! * 0.6);
    expect(got[29]!).toBeLessThan(0.1);
    // what is left of the ground under all thirty: marks lie over each other, each covering its share
    expect(got.slice(0, 10).reduce((bare, s) => bare * (1 - s * 0.5), 1)).toBeGreaterThan(1 - WEAR_FULL - 0.15);
  });

  it('recovers, and leaves the ground beside it alone', () => {
    const wear = new Wear();
    for (let i = 0; i < 10; i++) wear.take(500, 500, 0.62, 1);
    expect(wear.take(516, 500, 0.62, 1)).toBeCloseTo(0.62, 5);
    expect(wear.take(500, 500, 0.62, 61)).toBeGreaterThan(0.6);
  });
});

describe('the pool', () => {
  it('writes a mark once, with its place, pattern, life, colour and birth', () => {
    const pool = new MarkPool(4);
    pool.add(mark({ kind: 'tyre' }), 12, all);
    expect(pool.verts.length).toBe(4 * 4 * MARK_STRIDE);
    expect([...pool.verts.slice(MARK_STRIDE, 2 * MARK_STRIDE)].map((v) => Math.round(v * 100) / 100)).toEqual([1, 0, 0, 1, 0, 1, 17, 0.1, 0.2, 0.3, 12]);
    expect(pool.takeWritten()).toEqual([[0, 1]]);
    expect(pool.takeWritten()).toEqual([]);
  });

  it('forgets each kind at its own age: belts last longest, footprints least', () => {
    const kinds = ['belt', 'pad', 'tyre', 'foot'] as const;
    expect(kinds.map((k) => MARK_STYLE[k].life)).toEqual([24, 20, 17, 12]);
    const pool = new MarkPool(16);
    for (const kind of kinds) pool.add(mark({ kind }), 0, all);
    expect([11, 13, 18, 21, 25].map((t) => pool.count(t).alive)).toEqual([4, 3, 2, 1, 0]);
    expect(pool.span(23)).toEqual([0, 4]);
    expect(pool.span(25)).toBeNull();
  });

  it('never grows: past its size the oldest go, and only the new part is sent up', () => {
    expect(MARK_CAP).toBe(24000);
    const pool = new MarkPool(8);
    for (let i = 0; i < 6; i++) pool.add(mark(), 0, all);
    expect([pool.span(1), pool.takeWritten()]).toEqual([[0, 6], [[0, 6]]]);
    for (let i = 0; i < 5; i++) pool.add(mark(), 1, all);
    expect(pool.count(1).alive).toBe(8);
    expect(pool.takeWritten()).toEqual([[6, 2], [0, 3]]);
    expect(pool.span(1)).toEqual([0, 8]);
    pool.clear();
    expect([pool.span(1), pool.count(1).alive]).toEqual([null, 0]);
  });

  it("shows an enemy's mark only while the viewer sees all of it, and the viewer's own always", () => {
    const pool = new MarkPool(8);
    let edge = 105; // the viewer sees west of this
    const seen = (x: number): boolean => x < edge;
    pool.add(mark(), 0, seen);
    pool.add(mark({ foreign: true }), 0, seen); // reaches past the edge
    pool.add(mark({ foreign: true, ax: 90, bx: 100 }), 0, seen);
    const shown = (): boolean[] => [0, 1, 2].map((s) => pool.show[s * 4]! > 0);
    expect(shown()).toEqual([true, false, true]);
    edge = 95;
    expect(pool.look(1, seen)).toBe(true);
    expect(shown()).toEqual([true, false, false]);
    expect(pool.look(1, seen)).toBe(false); // nothing to send up
    edge = 200;
    pool.look(2, seen);
    expect(shown()).toEqual([true, true, true]);
    expect(pool.look(30, () => false)).toBe(false); // all gone by now
  });
});
