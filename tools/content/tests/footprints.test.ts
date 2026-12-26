// 2050 footprints follow Zero Hour (docs/decisions.md, "2050 footprints follow Zero Hour"): every object but the kept ones has a committed footprint, rounded to even numbers, and the
// built ruleset uses it over the archetype's geometry.
import { describe, expect, it } from 'vitest';
import { buildRules } from '../build-rules';
import { DESIGNED, KEEP, even, footprintsFor, readFootprints } from '../zh-footprints';

describe('footprints', () => {
  const file = readFootprints();
  const built = buildRules();
  const objects = built.files['objects']?.entries ?? [];

  it('every 2050 object but the kept ones and the helper objects has a footprint, and its numbers are even', () => {
    expect(file).not.toBeNull();
    expect(objects.length).toBeGreaterThan(100);
    for (const o of objects) {
      const id = o['id'] as string;
      if (KEEP.has(id) || built.helperObjects.includes(id) || built.standInObjects.includes(id)) { expect(file!.objects[id], id).toBeUndefined(); continue; }
      // a power's helper with art of its own (a strike carrier, a missile) keeps its archetype's footprint
      if (built.decoyArt[id] !== undefined && !id.startsWith('u2050.Decoy')) { expect(file!.objects[id], id).toBeUndefined(); continue; }
      // a decoy building has the footprint of the building it copies
      if (built.decoyArt[id] !== undefined) { expect(file!.objects[id], id).toBeUndefined(); expect(o['geometry'], id).toEqual(objects.find((x) => x['id'] === built.decoyArt[id])!['geometry']); continue; }
      const g = file!.objects[id]?.geometry;
      expect(g, id).toBeDefined();
      for (const v of [g!.majorRadius, g!.minorRadius, g!.height]) expect(v % 2, `${id} ${v}`).toBe(0);
    }
  });

  it('the built ruleset takes the footprint over the archetype: the Command Hub is Zero Hour\'s command centre size, a Levy its counterpart\'s', () => {
    const geo = (id: string): Record<string, unknown> => objects.find((o) => o['id'] === id)!['geometry'] as Record<string, unknown>;
    expect(geo('u2050.CommandHub')).toEqual({ shape: 'box', majorRadius: 60, minorRadius: 70, height: 50, small: false });
    expect(geo('u2050.Levy')).toMatchObject({ majorRadius: 10, height: 12 });
    // a kept object keeps the archetype's
    expect(geo('u2050.SupplyDock')).toMatchObject({ majorRadius: 20, minorRadius: 20 });
  });

  it('footprintsFor rounds to even numbers, names the counterpart, and refuses an object without one', () => {
    expect(even(15)).toBe(16);
    expect(even(7)).toBe(8);
    expect(even(0.4)).toBe(2);
    const zh = (id: string) => (id === 'zh.A' ? { shape: 'box' as const, majorRadius: 15, minorRadius: 9, height: 13 } : undefined);
    const f = footprintsFor(['x.One'], { 'x.One': 'zh.A' }, zh);
    expect(f.objects['x.One']).toEqual({ counterpart: 'zh.A', geometry: { shape: 'box', majorRadius: 16, minorRadius: 10, height: 14 } });
    expect(() => footprintsFor(['x.Two'], {}, zh)).toThrow(/x.Two/);
  });

  it('the four capturable structures have hand-written design footprints (no Zero Hour counterpart): footprintsFor leaves them out, the built ruleset takes them, and the pad, mast and hall sizes stay', () => {
    const designed = ['u2050.obj.MisfireCannon', 'u2050.obj.DroneTower', 'u2050.obj.WarFactory', 'u2050.obj.SolarTower'];
    expect([...DESIGNED].sort()).toEqual([...designed].sort());
    expect(footprintsFor(designed, {}, () => undefined).objects).toEqual({});
    for (const id of designed) expect(file!.objects[id], id).toBeDefined();
    const geo = (id: string): Record<string, unknown> => objects.find((o) => o['id'] === id)!['geometry'] as Record<string, unknown>;
    // kept (footprint-fit.json): the cannon's pad and the drone tower's mast, not the barrel's sweep or the drones in the air; the hall, not the factory's apron
    expect(geo('u2050.obj.MisfireCannon')).toMatchObject({ majorRadius: 28, minorRadius: 16, height: 42 });
    expect(geo('u2050.obj.DroneTower')).toMatchObject({ majorRadius: 14, minorRadius: 14, height: 60 });
    expect(geo('u2050.obj.WarFactory')).toMatchObject({ majorRadius: 30, minorRadius: 30, height: 48 });
    expect(geo('u2050.obj.SolarTower')).toMatchObject({ majorRadius: 26, minorRadius: 26, height: 66 });
  });
});
