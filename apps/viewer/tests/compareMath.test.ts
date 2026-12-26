import { describe, expect, it } from 'vitest';
import type { UnitV0 } from '@threat-command/packs';
import {
  PAIR_PRESETS, aggregateStats, closeupPose, gameZoomPose, layoutSideBySide, projectedFill, resolveUnit, sameSizeScale, scaleSize, sizeOf, sizeRule, type Bounds,
} from '../src/compare/compareMath';

const box = (min: [number, number, number], max: [number, number, number]): Bounds => ({ min, max });

describe('sizeOf / sameSizeScale', () => {
  it('reads length (X), height (Y), width (Z)', () => {
    expect(sizeOf(box([-1, 0, -2], [5, 3, 2]))).toEqual({ length: 6, height: 3, width: 4 });
  });

  it('scales ours so the largest horizontal extent matches the reference', () => {
    const ref = { length: 30, width: 12, height: 8 };
    const ours = { length: 3, width: 1.5, height: 1 };
    const k = sameSizeScale(ref, ours);
    expect(k).toBe(10);
    expect(scaleSize(ours, k)).toEqual({ length: 30, width: 15, height: 10 });
  });

  it('uses the width when it is the larger horizontal extent', () => {
    expect(sameSizeScale({ length: 10, width: 20, height: 1 }, { length: 2, width: 4, height: 1 })).toBe(5);
    expect(sameSizeScale({ length: 20, width: 5, height: 1 }, { length: 2, width: 4, height: 1 })).toBe(5);
  });

  it('picks the height rule when either unit is infantry, else the horizontal rule', () => {
    expect(sizeRule('infantry', 'vehicle')).toBe('height');
    expect(sizeRule('vehicle', 'infantry')).toBe('height');
    expect(sizeRule('vehicle', 'vehicle')).toBe('horizontal');
    expect(sizeRule(undefined, null)).toBe('horizontal');
  });

  it('height rule matches heights, ignoring a wide arms-out rest pose', () => {
    const ranger = { length: 3.7, width: 19.5, height: 14.6 };   // arms out
    const warden = { length: 0.74, width: 1.43, height: 1.8 };
    const k = sameSizeScale(ranger, warden, 'height');
    expect(k).toBeCloseTo(14.6 / 1.8);
    expect(scaleSize(warden, k).height).toBeCloseTo(14.6);
    // the horizontal rule would have made the Warden about 1.7x too tall
    expect(sameSizeScale(ranger, warden, 'horizontal') / k).toBeCloseTo(19.5 / 1.43 / (14.6 / 1.8), 5);
    expect(sameSizeScale(ranger, warden, 'horizontal') / k).toBeGreaterThan(1.6);
  });

  it('falls back to 1 for empty or non-finite sizes', () => {
    const z = { length: 0, width: 0, height: 0 };
    expect(sameSizeScale({ length: 30, width: 1, height: 1 }, z)).toBe(1);
    expect(sameSizeScale(z, { length: 3, width: 1, height: 1 })).toBe(1);
    expect(sameSizeScale({ length: Infinity, width: 1, height: 1 }, { length: 3, width: 1, height: 1 })).toBe(1);
  });
});

describe('aggregateStats', () => {
  it('sums geometry and counts distinct materials and textures', () => {
    const s = aggregateStats([
      { triangles: 100, vertices: 60, material: 'a', textures: [{ key: 't1', width: 512, height: 512 }, { key: 't2', width: 1024, height: 256 }] },
      { triangles: 50, vertices: 30, material: 'a', textures: [{ key: 't1', width: 512, height: 512 }] },
      { triangles: 10, vertices: 8, material: 'b', textures: [{ key: 't3', width: 2048, height: 1024 }] },
    ]);
    expect(s).toEqual({ triangles: 160, vertices: 98, meshes: 3, materials: 2, textures: 3, largestTexture: { width: 2048, height: 1024 } });
  });

  it('is all zero with no meshes', () => {
    expect(aggregateStats([])).toEqual({ triangles: 0, vertices: 0, meshes: 0, materials: 0, textures: 0, largestTexture: null });
  });

  it('ignores meshes without a material', () => {
    expect(aggregateStats([{ triangles: 1, vertices: 3, material: null, textures: [] }]).materials).toBe(0);
  });
});

describe('layoutSideBySide', () => {
  it('puts both on the grid, centred on Z, with a gap and no overlap', () => {
    const l = box([-10, 2, -3], [10, 8, 5]);   // 20 long, off-centre
    const r = box([0, -1, -1], [10, 4, 1]);    // 10 long
    const lay = layoutSideBySide(l, r, 0.5);
    const lx0 = l.min[0] + lay.leftAt[0], lx1 = l.max[0] + lay.leftAt[0];
    const rx0 = r.min[0] + lay.rightAt[0], rx1 = r.max[0] + lay.rightAt[0];
    expect(rx0 - lx1).toBeCloseTo(10);          // gap = 0.5 * 20
    expect(lx0).toBeCloseTo(-20);               // total = 20 + 10 + 10 = 40, centred on 0
    expect(rx1).toBeCloseTo(20);
    expect(l.min[1] + lay.leftAt[1]).toBeCloseTo(0);
    expect(r.min[1] + lay.rightAt[1]).toBeCloseTo(0);
    expect((l.min[2] + l.max[2]) / 2 + lay.leftAt[2]).toBeCloseTo(0);
    expect(lay.bounds.max[1]).toBe(6);
  });
});

describe('cameras', () => {
  it('game zoom is the EA camera: pitch 37.5, 232 high, hfov 50, looking at the ground under the midpoint', () => {
    const p = gameZoomPose(box([-20, 0, -4], [60, 10, 6]));
    expect(p.target[0]).toBeCloseTo(20);
    expect(p.target[1]).toBe(0);
    expect(p.target[2]).toBeCloseTo(1);
    expect(p.radius * Math.sin((37.5 * Math.PI) / 180)).toBeCloseTo(232);
    expect(p.beta).toBeCloseTo(Math.PI / 2 - (37.5 * Math.PI) / 180);
    expect(p.hfov).toBeCloseTo((50 * Math.PI) / 180);
  });

  it('close-up keeps every corner inside the viewport at any aspect ratio', () => {
    const boxes = [box([-60, 0, -20], [60, 30, 20]), box([-5, 0, -1], [5, 20, 1]), box([0, 0, 0], [200, 10, 150])];
    for (const b of boxes) for (const aspect of [0.4, 0.8, 1.0, 1.6, 2.4, 3.5]) for (const vfov of [0.5, 0.8, 1.1]) {
      const pose = closeupPose(b, aspect, vfov);
      const fill = projectedFill(b, pose, aspect, vfov);
      expect(Math.max(fill.x, fill.y)).toBeLessThanOrEqual(1 - 0.08 + 1e-9);
      expect(Math.max(fill.x, fill.y)).toBeGreaterThan(0.85 - 0.08);   // and it is not backed off needlessly
    }
  });

  it('close-up backs off further for bigger scenes and tighter windows', () => {
    const small = closeupPose(box([0, 0, 0], [10, 5, 5]), 1.6, 0.8);
    const big = closeupPose(box([0, 0, 0], [100, 50, 50]), 1.6, 0.8);
    const narrow = closeupPose(box([0, 0, 0], [10, 5, 5]), 0.5, 0.8);
    expect(big.radius).toBeCloseTo(small.radius * 10);
    expect(narrow.radius).toBeGreaterThan(small.radius);
    expect(small.target).toEqual([5, 2.5, 2.5]);
  });
});

describe('presets / resolveUnit', () => {
  const u = (id: string, label: string | null): UnitV0 => ({ id, label, faction: 'usa', general: 'g', category: 'vehicle', kinds: [], variations: [] });
  it('lists the four required pairs', () => {
    expect(PAIR_PRESETS.map((p) => [p.ours, p.zh])).toEqual([
      ['u2050.Sabre', 'zh.AmericaTankCrusader'], ['u2050.Warden', 'zh.AmericaInfantryRanger'],
      ['u2050.Mantis', 'zh.AmericaVehicleComanche'], ['u2050.Foundry', 'zh.AmericaWarFactory'],
    ]);
  });
  it('resolves by id first, then by label, preferring America', () => {
    const units = [u('zh.ChinaFactory', 'War Factory'), u('zh.AmericaWarFactoryX', 'War Factory'), u('zh.AmericaTankCrusader', 'Crusader')];
    expect(resolveUnit(units, 'zh.AmericaTankCrusader', 'Whatever')).toMatchObject({ via: 'id' });
    const r = resolveUnit(units, 'zh.AmericaWarFactory', 'War Factory');
    expect(r.via).toBe('label');
    expect(r.unit?.id).toBe('zh.AmericaWarFactoryX');
    expect(resolveUnit(units, 'nope', 'nothing')).toEqual({ unit: null, via: 'none' });
  });
});
