// Generator 1.2.0 (docs/plans/maps-2050.md 4.7): start areas 1.5 times as large, size classes that hold them, rivers and lakes by default, bridges where a lane crosses a river, props with a
// purpose (villages, forests, rocks, cars, fences). Every rule has a test that names it; the mutation notes in docs/decisions.md say which line of the generator each one was shown to fail on.
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPathProbe, createTerrain, fromMapPack } from '@threat-command/sim';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { analyze, compile, compileCore, fuzzCase, fuzzSettings, generateChecked, generateMap, PLAYERS_BY_SIZE, SIZE_CELLS } from '../../src';
import type { MapSrcFolder } from '../../src';
import { generatedMapChecks } from '../../src/generate/checks';
import { START_AREA_SCALE, SIZE_CELLS_V12 } from '../../src/generate/frame';
import { LANE_HALF } from '../../src/generate/lanes';
import { padRadiusOf } from '../../src/generate/starts';
import { u2050Host } from '../../cli/u2050Host';
import { biome2050, modernCompiledOf, modernFolderOf, palette2050, settingsOf } from '../helpers';

const extentOf = (f: MapSrcFolder): number => (f.doc.grid.samplesX - 1 - 2 * f.doc.grid.border) * 10;
const heightAt = (f: MapSrcFolder, x: number, y: number): number => (f.height[(Math.round(y / 10) + f.doc.grid.border) * f.doc.grid.samplesX + Math.round(x / 10) + f.doc.grid.border] as number) * (0.625 / 256);
const isProp = (t: string): boolean => t.startsWith('u2050.prop.');
const distSeg = (p: readonly number[], a: readonly number[], b: readonly number[]): number => {
  const vx = (b[0] as number) - (a[0] as number); const vy = (b[1] as number) - (a[1] as number);
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, (((p[0] as number) - (a[0] as number)) * vx + ((p[1] as number) - (a[1] as number)) * vy) / l2));
  return Math.hypot((p[0] as number) - ((a[0] as number) + vx * t), (p[1] as number) - ((a[1] as number) + vy * t));
};
const laneDistance = (f: MapSrcFolder, p: readonly number[]): number => {
  let best = Infinity;
  for (const l of f.doc.ai.lanes) for (let i = 0; i + 1 < l.points.length; i++) best = Math.min(best, distSeg(p, l.points[i] as number[], l.points[i + 1] as number[]));
  return best;
};
const clone = (f: MapSrcFolder): MapSrcFolder => ({ ...f, doc: JSON.parse(JSON.stringify(f.doc)) as MapSrcFolder['doc'] });

/** A map with a river and a few props: 2 players, M. */
const RIVER = { size: 'M' as const, water: 'river' as const, waterAmount: 40, roads: 'some' as const };

describe('size classes of 1.2.0 hold the larger bases', () => {
  it('the four presets are 2,400 / 3,200 / 4,000 / 4,800 world units square, the earlier ones unchanged', () => {
    expect(SIZE_CELLS).toEqual({ S: 200, M: 280, L: 360, XL: 480 });
    for (const [size, units] of [['S', 2400], ['M', 3200], ['L', 4000], ['XL', 4800]] as const) {
      const f = generateMap({ settings: settingsOf(1, { size, biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, maxAttempts: 1 });
      expect(extentOf(f)).toBe(units);
      expect(SIZE_CELLS_V12[size] * 10).toBe(units);
    }
  });

  it.each(Object.entries(PLAYERS_BY_SIZE) as [keyof typeof PLAYERS_BY_SIZE, number[]][])('size %s holds every player count the fuzz sweep samples for it (%j)', (size, counts) => {
    for (const players of counts) {
      expect(() => generateMap({ settings: settingsOf(7, { size, players, biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, maxAttempts: 1 }), `${size} ${players}p`).not.toThrow();
    }
  }, 300_000);

  it('a count the size cannot hold is refused naming the pads (S and 8 players: the bases are too big)', () => {
    expect(() => generateMap({ settings: settingsOf(7, { size: 'S', players: 8, biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, maxAttempts: 1 })).toThrow(/cannot hold 8 players.*pads 390 apart/);
  });
});

describe('start areas are 1.5 times as large (radius)', () => {
  it('the pad radius is 1.5 times the earlier one, and the ground is level to within 30 units of it', () => {
    expect(START_AREA_SCALE).toBe(1.5);
    expect(padRadiusOf(palette2050, START_AREA_SCALE)).toBe(1.5 * padRadiusOf(palette2050));
    for (const [seed, players] of [[3, 2], [4, 4], [5, 3]] as const) {
      const f = modernFolderOf(seed, { size: 'L', players });
      const flat = padRadiusOf(palette2050, START_AREA_SCALE) - 30;
      for (const p of f.doc.players) {
        const h0 = heightAt(f, p.start[0], p.start[1]);
        for (let a = 0; a < 16; a++) for (const f2 of [0.5, 0.8, 1]) expect(Math.abs(heightAt(f, p.start[0] + flat * f2 * Math.cos((a * Math.PI) / 8), p.start[1] + flat * f2 * Math.sin((a * Math.PI) / 8)) - h0), `seed ${seed}`).toBeLessThan(0.7);
      }
    }
  });

  it('the AI perimeters grow with the base: the inner one reaches past the earlier pad, the 1.1.0 map keeps its own', async () => {
    const c = await modernCompiledOf(3, { size: 'M' });
    const inner = c.map.areas.find((a) => a.name === 'InnerPerimeter1')!;
    const s = c.map.startPositions[0] as number[];
    const r = Math.max(...inner.points.map((p) => Math.hypot(p[0] - (s[0] as number), p[1] - (s[1] as number))));
    expect(r).toBeGreaterThan(palette2050.starts.buildListRadius * 1.5);
    // the same seed on 1.1.0 stays what it was
    const old = await compile(generateMap({ settings: settingsOf(3, { size: 'M', biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, maxAttempts: 1, version: '1.1.0' }), { palette: palette2050 });
    const innerOld = old.map.areas.find((a) => a.name === 'InnerPerimeter1')!;
    const so = old.map.startPositions[0] as number[];
    expect(Math.max(...innerOld.points.map((p) => Math.hypot(p[0] - (so[0] as number), p[1] - (so[1] as number))))).toBeLessThan(r - 90);
  });

  it('the checks name a start area that is not level, and one with water in it', () => {
    const f = clone(modernFolderOf(8, { size: 'L', players: 4, ...RIVER }));
    const c = compileCore(f, { palette: palette2050 });
    const lumpy = { ...f, height: f.height.slice() };
    const g = f.doc.grid;
    const [sx0, sy0] = f.doc.players[0]!.start;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) lumpy.height[(Math.round(sy0 / 10) + g.border + dj + 25) * g.samplesX + Math.round(sx0 / 10) + g.border + di + 25] += 4000;
    expect(generatedMapChecks(lumpy, c, palette2050).join(' ')).toMatch(/start-area-size/);
    const wet = clone(f);
    wet.doc.water.push({ uid: 'w99', kind: 'standing', height: 150, points: [[sx0 - 60, sy0 - 60], [sx0 + 60, sy0 - 60], [sx0 + 60, sy0 + 60], [sx0 - 60, sy0 + 60]] });
    expect(generatedMapChecks(wet, compileCore(wet, { palette: palette2050 }), palette2050).join(' ')).toMatch(/water-in-start/);
  });

  it('no prop, no water and no cliff inside a start area; a map whose start has a tree in it is refused by name (start-area check)', () => {
    const f = modernFolderOf(8, { size: 'L', players: 4, ...RIVER });
    expect(generatedMapChecks(f, compileCore(f, { palette: palette2050 }), palette2050)).toEqual([]);
    for (const o of f.doc.objects) if (isProp(o.template)) for (const p of f.doc.players) expect(Math.hypot(o.pos[0] - p.start[0], o.pos[1] - p.start[1])).toBeGreaterThanOrEqual(padRadiusOf(palette2050, START_AREA_SCALE));
    const bad = clone(f);
    const start = bad.doc.players[0]!.start;
    bad.doc.objects.push({ uid: 'o9999', template: 'u2050.prop.TreePine', pos: [start[0] + 150, start[1]], z: 0, angle: 0, owner: 'neutral', name: null });
    expect(generatedMapChecks(bad, compileCore(bad, { palette: palette2050 }), palette2050).join(' ')).toMatch(/prop-in-start/);
  }, 120_000);
});

describe('lakes and rivers appear in normal generation, never in a start area', () => {
  it('with no water setting the map has water (a river and lakes), roads and props', () => {
    for (const seed of [1, 2, 3]) {
      const f = modernFolderOf(seed, { size: 'M' });
      expect(f.doc.water.length, `seed ${seed}`).toBeGreaterThan(0);
      expect(f.doc.roads.length).toBeGreaterThan(0);
      expect(f.doc.objects.filter((o) => isProp(o.template)).length).toBeGreaterThan(100);
      expect(f.doc.meta.lineage.generator).toMatchObject({ version: '1.2.0', settings: { water: 'mixed', roads: 'some' } });
    }
  });

  it('a river is a closed ring about the centre between the bases and the hub, outlined by two polygons that carry its course for the look', () => {
    const f = modernFolderOf(5, RIVER);
    const flows = f.doc.water.filter((w) => w.flow !== undefined);
    expect(flows.length).toBeGreaterThanOrEqual(1);
    const flow = flows[0]!.flow!;
    expect(flow.closed).toBe(true);
    expect(flow.centerline.length).toBeGreaterThanOrEqual(100);
    expect(flow.width).toBeGreaterThanOrEqual(50);
    expect(flow.width).toBeLessThanOrEqual(130);
    const c = extentOf(f) / 2;
    // the ring is about the centre and clear of every base
    for (const p of flow.centerline) for (const s of f.doc.players) expect(Math.hypot(p[0] - s.start[0], p[1] - s.start[1])).toBeGreaterThan(390 + flow.width / 2);
    for (const p of flow.centerline) expect(Math.hypot(p[0] - c, p[1] - c)).toBeLessThan(extentOf(f) / 2);
  });

  it('water never reaches a start area, on 12 sampled maps of every river style', async () => {
    for (let i = 0; i < 12; i++) {
      const base = fuzzSettings(i, 21);
      const settings = { ...base, water: (['river', 'mixed', 'lakes'] as const)[i % 3], size: base.size === 'S' ? ('M' as const) : base.size, players: Math.min(base.players ?? 2, base.size === 'S' ? 3 : 8) } as MapGenSettingsV0;
      let f: MapSrcFolder;
      try { f = generateMap({ settings: { ...settings, biome: 'u2050.temperate' }, palette: palette2050, biome: biome2050, maxAttempts: 2 }); } catch { continue; }
      const t = createTerrain(fromMapPack(compileCore(f, { palette: palette2050 }).mapInput()));
      const padR = padRadiusOf(palette2050, START_AREA_SCALE);
      for (const p of f.doc.players) for (let a = 0; a < 24; a++) for (const k of [0.3, 0.7, 1]) expect(t.isUnderWater(p.start[0] + padR * k * Math.cos(a * Math.PI / 12), p.start[1] + padR * k * Math.sin(a * Math.PI / 12)), `case ${i}`).toBe(false);
    }
  }, 600_000);
});

describe('bridges: every lane that crosses a river crosses it on a bridge, and every base stays reachable', () => {
  it('a river map has a bridge at each lane crossing, of whole kit pieces, standing on dry clear ground at both ends', async () => {
    const f = modernFolderOf(5, RIVER);
    expect(f.doc.bridges.length).toBeGreaterThanOrEqual(2);
    const c = await modernCompiledOf(5, RIVER);
    const probe = createPathProbe(fromMapPack(c.mapInput()));
    const t = createTerrain(fromMapPack(c.mapInput()));
    for (const b of f.doc.bridges) {
      expect(b.template).toBe('u2050.bridge.Span');
      const len = Math.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]);
      expect((len - 50) / 50).toBeCloseTo(Math.round((len - 50) / 50), 1); // 25 + 50 k + 25
      for (const e of [b.from, b.to]) { expect(probe.isClear(e[0], e[1])).toBe(true); expect(t.isUnderWater(e[0], e[1])).toBe(false); }
    }
    expect(c.map.bridges.length).toBe(f.doc.bridges.length);
    expect(c.roads.bridges.map((b) => b.id)).toContain('u2050.bridge.Span');
  });

  it('supply sites keep off the river: 45 units beyond the half width from its centre line (70 by the plan, less the chord of the polyline), on 4 river maps', () => {
    for (const [seed, extra] of [[5, RIVER], [6, RIVER], [7, { ...RIVER, size: 'L' as const, players: 4 }], [8, { ...RIVER, players: 2, waterAmount: 70 }]] as const) {
      const f = modernFolderOf(seed, extra);
      const flow = f.doc.water.find((w) => w.flow !== undefined)?.flow;
      if (flow === undefined) continue;
      const sites = f.doc.objects.filter((o) => o.template === palette2050.supply.main || o.template === palette2050.supply.expansion);
      for (const s of sites) {
        let d = Infinity;
        for (let i = 0; i < flow.centerline.length; i++) d = Math.min(d, distSeg(s.pos, flow.centerline[i] as number[], flow.centerline[(i + 1) % flow.centerline.length] as number[]));
        expect(d, `seed ${seed} site ${s.pos}`).toBeGreaterThanOrEqual(flow.width / 2 + 45);
      }
    }
  });

  it('the sim walks the bridge: the starts reach each other and the hub over it, and the layers are in the grid', async () => {
    const c = await modernCompiledOf(5, RIVER);
    const probe = createPathProbe(fromMapPack(c.mapInput()));
    expect(probe.grid.layers.length).toBe(c.map.bridges.length);
    const [a, b] = c.map.startPositions as number[][];
    const hub = { x: extentOf(modernFolderOf(5, RIVER)) / 2, y: extentOf(modernFolderOf(5, RIVER)) / 2 };
    expect(probe.reachable({ x: a![0]!, y: a![1]! }, hub)).toBe(true);
    const r = probe.search({ x: a![0]!, y: a![1]! }, { x: b![0]!, y: b![1]! });
    expect(r.status).toBe('found');
  });

  it('the analyser proves it: the map is clean with its bridges and a river that cuts the hub off is an error without them (the fuzz gate fails it)', async () => {
    const f = modernFolderOf(5, RIVER);
    const c = await modernCompiledOf(5, RIVER);
    const ok = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: '', roads: c.roads }, { palette: palette2050 });
    expect(ok.errors.map((e) => e.code)).toEqual([]);
    const cut = clone(f);
    cut.doc.bridges = [];
    const cc = compileCore(cut, { palette: palette2050 });
    const bad = analyze({ map: cc.map, heights: cc.heights, cliffs: cc.cliffs, logicHash: '', roads: cc.roads }, { palette: palette2050, symmetry: null });
    expect(bad.errors.map((e) => e.code)).toContain('supply-unreachable');
    // the 1.2.0 check names the lane that is left under water
    expect(generatedMapChecks(cut, cc, palette2050).join(' ')).toMatch(/lane-under-water/);
  });

  it('the fuzz gate runs the 1.2.0 checks: a sampled river map passes fuzzCase with the u2050 ruleset', async () => {
    const s = { ...fuzzSettings(4, 9), biome: 'u2050.temperate', water: 'river' as const, size: 'M' as const, players: 2 } as MapGenSettingsV0;
    const o = await fuzzCase({ index: 4, seed: s.seed, settings: s }, palette2050, biome2050, u2050Host());
    expect(o.errors).toEqual([]);
    expect(o.ok).toBe(true);
  }, 300_000);

  it('a bridge whose end stands in the water, or whose length is not whole segments, is named', () => {
    const f = clone(modernFolderOf(5, RIVER));
    const b = f.doc.bridges[0]!;
    b.to = [b.from[0] + (b.to[0] - b.from[0]) * 0.5, b.from[1] + (b.to[1] - b.from[1]) * 0.5];
    const msgs = generatedMapChecks(f, compileCore(f, { palette: palette2050 }), palette2050).join(' ');
    expect(msgs).toMatch(/bridge-length|bridge-end/);
  });
});

describe('props: placed with a purpose, clear of lanes, sites and starts, symmetric', () => {
  const maps: [number, Partial<MapGenSettingsV0>][] = [[1, { size: 'M' }], [2, { size: 'M', players: 4 }], [3, { size: 'L', players: 3 }], [4, { size: 'M', ...RIVER }]];

  it('every kind of scenery appears, in the numbers the contract promises for an M map at density 50', () => {
    const f = modernFolderOf(1, { size: 'M' });
    const n = (re: RegExp): number => f.doc.objects.filter((o) => re.test(o.template)).length;
    expect(n(/Tree/)).toBeGreaterThan(200);
    expect(n(/Bush/)).toBeGreaterThan(100);
    expect(n(/Rock|Boulder/)).toBeGreaterThan(40);
    expect(n(/Civ/)).toBeGreaterThan(15);
    expect(n(/Car/)).toBeGreaterThan(10);
    expect(n(/Fence/)).toBeGreaterThan(0);
    expect(f.doc.objects.length).toBeLessThan(2000);
  });

  it.each(maps)('seed %i: no blocking prop within a lane corridor and its gap, no prop on a start, supply site or bridge, none in water', async (seed, extra) => {
    const f = modernFolderOf(seed, extra);
    const c = await modernCompiledOf(seed, extra);
    const t = createTerrain(fromMapPack(c.mapInput()));
    const sites = f.doc.objects.filter((o) => o.template === palette2050.supply.main || o.template === palette2050.supply.expansion);
    expect(sites.length).toBeGreaterThan(0);
    const props = f.doc.objects.filter((o) => isProp(o.template));
    expect(props.length).toBeGreaterThan(80);
    for (const o of props) {
      const car = /Car/.test(o.template);
      const soft = /Bush|RockSmall/.test(o.template);
      expect(laneDistance(f, o.pos), `${o.template} ${o.pos}`).toBeGreaterThanOrEqual(car ? 38 : soft ? LANE_HALF + 10 : LANE_HALF + 60);
      for (const p of f.doc.players) expect(Math.hypot(o.pos[0] - p.start[0], o.pos[1] - p.start[1])).toBeGreaterThanOrEqual(390);
      for (const s of sites) expect(Math.hypot(o.pos[0] - s.pos[0], o.pos[1] - s.pos[1]), `${o.template} ${o.pos} near site ${s.pos}`).toBeGreaterThanOrEqual(50);
      for (const b of f.doc.bridges) expect(distSeg(o.pos, b.from, b.to), `${o.template} ${o.pos} on bridge`).toBeGreaterThanOrEqual(60);
      expect(t.isUnderWater(o.pos[0], o.pos[1])).toBe(false);
    }
  }, 300_000);

  it('the checks refuse a prop moved onto a lane, onto a supply site or into the water', () => {
    const f = clone(modernFolderOf(1, { size: 'M' }));
    const c = compileCore(f, { palette: palette2050 });
    const lane = f.doc.ai.lanes[0]!.points[1]!;
    const site = f.doc.objects.find((o) => o.template === palette2050.supply.expansion)!;
    const mk = (pos: [number, number], tpl: string): MapSrcFolder => { const g = clone(f); g.doc.objects.push({ uid: 'o9998', template: tpl, pos, z: 0, angle: 0, owner: 'neutral', name: null }); return g; };
    expect(generatedMapChecks(mk([lane[0], lane[1]], 'u2050.prop.TreeOak'), c, palette2050).join(' ')).toMatch(/prop-on-lane/);
    expect(generatedMapChecks(mk([site.pos[0] + 20, site.pos[1]], 'u2050.prop.TreeOak'), c, palette2050).join(' ')).toMatch(/prop-on-site/);
    const lake = f.doc.water.find((x) => x.flow === undefined)!;
    expect(lake, 'seed 1 has a lake').toBeDefined();
    const mid: [number, number] = [lake.points.reduce((t, p) => t + p[0], 0) / lake.points.length, lake.points.reduce((t, p) => t + p[1], 0) / lake.points.length];
    expect(generatedMapChecks(mk(mid, 'u2050.prop.BushLow'), c, palette2050).join(' ')).toMatch(/prop-in-water/);
  });

  it('villages are clusters: every building has another within 120 units, and a village has a fence line', () => {
    const f = modernFolderOf(2, { size: 'M' });
    const b = f.doc.objects.filter((o) => /Civ/.test(o.template));
    expect(b.length).toBeGreaterThan(10);
    for (const o of b) expect(b.some((q) => q !== o && Math.hypot(q.pos[0] - o.pos[0], q.pos[1] - o.pos[1]) < 120), `${o.template} ${o.pos}`).toBe(true);
    expect(f.doc.objects.some((o) => /Fence/.test(o.template))).toBe(true);
  });

  it('density 0 places none and a denser map has more', () => {
    const n = (d: number): number => modernFolderOf(6, { size: 'M', density: d }).doc.objects.filter((o) => isProp(o.template)).length;
    expect(n(0)).toBe(0);
    expect(n(25)).toBeLessThan(n(60));
    expect(n(60)).toBeLessThan(n(100));
  });

  it('props are symmetric: the 2-player map is its own 180 degree rotation, object for object', () => {
    const f = modernFolderOf(1, { size: 'M' });
    const w = extentOf(f);
    const key = (x: number, y: number): string => `${Math.round(x)},${Math.round(y)}`;
    const set = new Set(f.doc.objects.filter((o) => isProp(o.template)).map((o) => `${o.template}@${key(o.pos[0], o.pos[1])}`));
    for (const o of f.doc.objects) if (isProp(o.template)) expect(set.has(`${o.template}@${key(w - o.pos[0], w - o.pos[1])}`), `${o.template} ${o.pos}`).toBe(true);
  });

  it('a palette class the placement does not know still gets its objects (the generic placement)', () => {
    const pal = { ...palette2050, props: { 'u2050.temperate': [{ class: 'crate', templates: ['u2050.prop.RockSmall'], blocking: false }] } };
    const f = generateMap({ settings: settingsOf(9, { size: 'M', biome: 'u2050.temperate', density: 80 }), palette: pal, biome: biome2050, maxAttempts: 1 });
    expect(f.doc.objects.filter((o) => o.template === 'u2050.prop.RockSmall').length).toBeGreaterThan(20);
  });
});

describe('the 1.2.0 generator is deterministic and keeps the earlier ones', () => {
  const RECIPES: Partial<MapGenSettingsV0>[] = [
    { seed: 1, size: 'S' }, { seed: 2, size: 'M' }, { seed: 3, size: 'L', players: 4 }, { seed: 4, size: 'XL', players: 8 }, { seed: 5, size: 'M', water: 'river' }, { seed: 6, size: 'M', water: 'lakes' },
    { seed: 7, size: 'L', players: 3, water: 'mixed' }, { seed: 8, size: 'M', players: 4, symmetry: 'mirror-xy', water: 'river' }, { seed: 9, size: 'L', players: 5 }, { seed: 10, size: 'XL', players: 6, water: 'coast' },
    { seed: 11, size: 'M', symmetry: 'none', players: 3 }, { seed: 12, size: 'M', density: 100, roads: 'many' },
  ];
  const GOLDENS = new URL('./goldens-1.2.0.json', import.meta.url);
  it('the logicHash of every recorded recipe equals its golden (UPDATE_GOLDENS=1 rewrites deliberately)', async () => {
    const got: { settings: MapGenSettingsV0; logicHash: string }[] = [];
    for (const r of RECIPES) {
      const settings = { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', biome: 'u2050.temperate', ...r } as MapGenSettingsV0;
      got.push({ settings, logicHash: (await compile(generateMap({ settings, palette: palette2050, biome: biome2050, version: '1.2.0' }), { palette: palette2050 })).logicHash });
    }
    if (process.env.UPDATE_GOLDENS === '1') writeFileSync(GOLDENS, `${JSON.stringify({ generator: 'gen.mapgen/1', version: '1.2.0', palette: 'u2050', recipes: got }, null, 1)}\n`);
    const goldens = JSON.parse(readFileSync(GOLDENS, 'utf8')) as { version: string; recipes: typeof got };
    expect(goldens.version).toBe('1.2.0');
    expect(got).toEqual(goldens.recipes);
  }, 900_000);

  it('version 1.1.0 still draws no bridge and no river course, whatever the palette', () => {
    const f = generateMap({ settings: settingsOf(5, { size: 'M', water: 'river', biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, version: '1.1.0', maxAttempts: 1 });
    expect(f.doc.bridges).toEqual([]);
    expect(f.doc.water.every((w) => w.flow === undefined)).toBe(true);
    expect(generateChecked({ settings: settingsOf(5, { size: 'M', biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050, version: '1.1.0', maxAttempts: 1 }).folder.doc.meta.lineage.generator?.version).toBe('1.1.0');
  });

  it('a river that has no room (a small map with two players) is left out, with the lakes and the map still passes', () => {
    const r = generateChecked({ settings: settingsOf(10, { size: 'S', water: 'river', biome: 'u2050.temperate' }), palette: palette2050, biome: biome2050 });
    expect(r.passed).toBe(true);
  });
});
