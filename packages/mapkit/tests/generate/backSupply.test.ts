// Generator 1.4.0, main supplies behind the base (docs/plans/maps-2050.md 4.9). solar.io, 2026-10-26: "update the maps so that the starting supply areas are away from the road. Most RTS games
// have the starter supply areas in the back away from the enemy. Ours are upfront right on the roads our enemies are coming on." Every claim has a test that names it; the gate's checks
// are shown to fail on a map moved to the front or onto a road, and 1.0 to 1.3 are held to what they were.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPathProbe, fromMapPack } from '@threat-command/sim';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { compile, generateChecked, generateMap } from '../../src';
import type { MapSrcFolder } from '../../src';
import { backSupplyChecks } from '../../src/generate/checks';
import { GENERATOR_VERSION, GENERATOR_VERSIONS, START_AREA_SCALE } from '../../src/generate/frame';
import type { Layout } from '../../src/generate/frame';
import { padRadiusOf } from '../../src/generate/starts';
import { MAIN_BACK_ENEMIES_MIN, MAIN_CLEAR_MIN, MAIN_GATE_ANGLE_MIN, MAIN_PASS_MIN, mainSites, reportMain } from '../../src/generate/supplyMetrics';
import { biome2050, palette2050, settingsOf } from '../helpers';

const pad = padRadiusOf(palette2050, START_AREA_SCALE);
// the tests of 1.4.0's promises run on 1.4.0 (the current generator is later: roads15.test.ts)
const mk = (seed: number, extra: Partial<MapGenSettingsV0>, version = '1.4.0'): MapSrcFolder => generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version }).folder;
const clone = (f: MapSrcFolder): MapSrcFolder => ({ ...f, doc: JSON.parse(JSON.stringify(f.doc)) as MapSrcFolder['doc'] });
const supplyOf = new Set([palette2050.supply.main]);
async function probeOf(f: MapSrcFolder): Promise<ReturnType<typeof createPathProbe>> { return createPathProbe(fromMapPack((await compile(f, { palette: palette2050 })).mapInput())); }

const LAYOUT_RECIPES: [Layout, Partial<MapGenSettingsV0>][] = [
  ['star', { players: 4, size: 'L' }], ['ring', { players: 4, size: 'L' }], ['fronts', { players: 4, size: 'L' }], ['valley', { players: 2, size: 'M' }], ['corridors', { players: 4, size: 'L' }], ['scatter', { players: 4, size: 'L' }],
  ['star', { players: 2, size: 'M' }], ['fronts', { players: 2, size: 'M' }], ['scatter', { players: 3, size: 'M' }],
];

describe('1.4.0 is a generator version, and 1.0 to 1.3 keep their output', () => {
  it('the versions are 1.0.0 .. 1.8.0 and 1.4.0 is one of them', () => {
    expect([...GENERATOR_VERSIONS]).toEqual(['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.9.0', '1.10.0', '1.11.0', '1.12.0']);
    expect(GENERATOR_VERSION).toBe('1.12.0');
    expect(mk(3, { players: 2, size: 'M' }).doc.meta.lineage.generator?.version).toBe('1.4.0');
  });

  it('the logicHash of every recorded 1.3.0 recipe equals its golden (goldens-1.3.0.json, recorded from the generator before 1.4.0 existed)', async () => {
    const g = JSON.parse(readFileSync(new URL('./goldens-1.3.0.json', import.meta.url), 'utf8')) as { version: string; recipes: { layout: string; players: number; size: string; seed: number; resources: string; logicHash?: string }[] };
    expect(g.version).toBe('1.3.0');
    const withHash = g.recipes.filter((r) => r.logicHash !== undefined);
    expect(withHash.length).toBeGreaterThanOrEqual(18);
    for (const r of withHash) {
      const f = generateChecked({ settings: settingsOf(r.seed, { biome: 'u2050.temperate', layout: r.layout as Layout, players: r.players, size: r.size as 'M', resources: r.resources as 'low' }), palette: palette2050, biome: biome2050, version: '1.3.0' }).folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p`).toBe(r.logicHash);
    }
  }, 900_000);

  it('1.3.0 still puts its mains in front (40 degrees either side of the way to the middle), 1.4.0 behind', () => {
    const old = mk(7, { players: 4, size: 'L', layout: 'star' }, '1.3.0');
    const now = mk(7, { players: 4, size: 'L', layout: 'star' });
    const front = mainSites(old.doc, supplyOf, pad).map((m) => reportMain(old.doc, m, pad).fromExits as number);
    const back = mainSites(now.doc, supplyOf, pad).map((m) => reportMain(now.doc, m, pad).fromExits as number);
    expect(front.length).toBeGreaterThan(0);
    expect(Math.max(...front)).toBeLessThan(90);
    expect(Math.min(...back)).toBeGreaterThanOrEqual(100);
  });
});

describe('the main supply stands behind the base', () => {
  for (const [layout, extra] of LAYOUT_RECIPES) {
    it(`${layout} with ${extra.players ?? 2} players: on the back side, clear of every road and lane, and the gate finds nothing`, async () => {
      for (const seed of [1, 2, 3]) {
        const f = mk(seed, { ...extra, layout });
        const mains = mainSites(f.doc, supplyOf, pad);
        expect(mains.length, 'mains').toBeGreaterThanOrEqual(f.doc.players.length * 2);
        for (const m of mains) {
          const r = reportMain(f.doc, m, pad);
          expect(r.fromGates, `${layout} seed ${seed} start ${m.start + 1}: angle from the nearest gate`).toBeGreaterThanOrEqual(MAIN_GATE_ANGLE_MIN);
          expect(Math.min(r.road, r.lane, r.bridge), `${layout} seed ${seed} start ${m.start + 1}: clearance`).toBeGreaterThanOrEqual(MAIN_CLEAR_MIN);
          expect(r.r, 'inside the start area, outside the build list').toBeGreaterThan(240);
          expect(r.r).toBeLessThan(pad);
        }
        expect(backSupplyChecks(f.doc, palette2050, pad, await probeOf(f)), `${layout} seed ${seed}`).toEqual([]);
      }
    }, 300_000);
  }

  it('every base has the same number of mains (one, two or three by the resources setting) at the same distance on a symmetric map', () => {
    for (const [resources, count] of [['low', 1], ['standard', 2], ['high', 3]] as const) {
      const f = mk(5, { players: 4, size: 'L', layout: 'star', resources });
      const mains = mainSites(f.doc, supplyOf, pad);
      for (let i = 0; i < 4; i++) expect(mains.filter((m) => m.start === i).length, `${resources} start ${i + 1}`).toBe(count);
      expect(new Set(mains.map((m) => Math.round(m.r))).size).toBe(1);
    }
  });

  it('the contested and expansion supply is where it was: the sites outside every start area are the same as 1.3.0 draws them', () => {
    const a = mk(9, { players: 4, size: 'L', layout: 'ring' }, '1.3.0');
    const b = mk(9, { players: 4, size: 'L', layout: 'ring' });
    const outside = (f: MapSrcFolder): string[] => f.doc.objects.filter((o) => o.template === palette2050.supply.expansion && f.doc.players.every((p) => Math.hypot(p.start[0] - o.pos[0], p.start[1] - o.pos[1]) >= pad)).map((o) => `${o.pos[0]},${o.pos[1]}`).sort();
    expect(outside(b).length).toBeGreaterThan(0);
    expect(outside(b)).toEqual(outside(a));
  });
});

describe('the gate fails a map whose mains are in front or on a road (each check is shown to fail)', () => {
  const base = mk(2, { players: 4, size: 'L', layout: 'star' });
  const moved = (mutate: (f: MapSrcFolder, mains: ReturnType<typeof mainSites>) => void): MapSrcFolder => {
    const f = clone(base);
    const mains = mainSites(f.doc, supplyOf, pad);
    mutate(f, mains);
    return f;
  };
  const move = (f: MapSrcFolder, pos: readonly number[], to: [number, number]): void => {
    const o = f.doc.objects.find((x) => x.pos[0] === pos[0] && x.pos[1] === pos[1] && x.template === palette2050.supply.main);
    if (o === undefined) throw new Error('no such object');
    o.pos = to;
  };

  it('the unmoved map has no fault', async () => {
    expect(backSupplyChecks(base.doc, palette2050, pad, await probeOf(base))).toEqual([]);
  });

  it('main-supply-front: a main put on the side the lanes leave by (the 1.3.0 place) is named', async () => {
    const f = moved((g, mains) => {
      const m = mains[0]!;
      const s = g.doc.players[m.start]!.start;
      const goal = g.doc.ai.lanes.find((l) => l.target === m.start + 1)!.points.slice(-1)[0]!;
      const d = Math.hypot(goal[0] - s[0], goal[1] - s[1]);
      move(g, m.pos, [Math.round(s[0] + ((goal[0] - s[0]) / d) * m.r * 0.6), Math.round(s[1] + ((goal[1] - s[1]) / d) * m.r * 0.6)]);
    });
    const faults = backSupplyChecks(f.doc, palette2050, pad, await probeOf(f));
    expect(faults.some((x) => x.startsWith('main-supply-front:')), faults.join('\n')).toBe(true);
  });

  it('main-supply-road: a main put beside a lane is named (needs ' + MAIN_CLEAR_MIN + ')', async () => {
    const f = moved((g, mains) => {
      const m = mains[0]!;
      const lane = g.doc.ai.lanes.find((l) => l.target === m.start + 1)!;
      // at the lane's gate, still inside the start area
      const gate = lane.points[lane.points.length - 1]!;
      const s = g.doc.players[m.start]!.start;
      move(g, m.pos, [Math.round(s[0] + (gate[0] - s[0]) * 0.95), Math.round(s[1] + (gate[1] - s[1]) * 0.95)]);
    });
    const faults = backSupplyChecks(f.doc, palette2050, pad, await probeOf(f));
    expect(faults.some((x) => x.startsWith('main-supply-road:')), faults.join('\n')).toBe(true);
  });

  it('main-supply-approach: a main on the army\'s way between two bases is named (needs ' + MAIN_PASS_MIN + ')', async () => {
    const f = moved((g, mains) => {
      // at the edge of the start area of base 1, on the line to base 2, where the pathfinder's route leaves it
      const m = mains[0]!;
      const a = g.doc.players[0]!.start; const b = g.doc.players[1]!.start;
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      move(g, m.pos, [Math.round(a[0] + ((b[0] - a[0]) / d) * (pad - 20)), Math.round(a[1] + ((b[1] - a[1]) / d) * (pad - 20))]);
    });
    const faults = backSupplyChecks(f.doc, palette2050, pad, await probeOf(f));
    expect(faults.some((x) => x.startsWith('main-supply-approach:')), faults.join('\n')).toBe(true);
  });

  it('main-supply-count: a base with a main fewer is named', async () => {
    const f = clone(base);
    const i = f.doc.objects.findIndex((o) => o.template === palette2050.supply.main && Math.hypot(o.pos[0] - f.doc.players[0]!.start[0], o.pos[1] - f.doc.players[0]!.start[1]) < pad);
    f.doc.objects.splice(i, 1);
    const faults = backSupplyChecks(f.doc, palette2050, pad, await probeOf(f));
    expect(faults.some((x) => x.startsWith('main-supply-count:')), faults.join('\n')).toBe(true);
  });

  it('the thresholds are the ones the report states (back side ' + MAIN_GATE_ANGLE_MIN + ', enemies ' + MAIN_BACK_ENEMIES_MIN + ', clearance ' + MAIN_CLEAR_MIN + ', approach ' + MAIN_PASS_MIN + ')', () => {
    expect([MAIN_GATE_ANGLE_MIN, MAIN_BACK_ENEMIES_MIN, MAIN_CLEAR_MIN, MAIN_PASS_MIN]).toEqual([45, 45, 140, 100]);
  });
});

describe('the start-area pads are the starts\' own (the setup showed a 2-player map\'s pads under 4 start markers)', () => {
  it('start-pads: one start per player at the player\'s place, no two start areas overlapping; moving a start off its pad is named', async () => {
    const f = clone(generateMap({ settings: settingsOf(4, { biome: 'u2050.temperate', players: 4, size: 'XL', layout: 'fronts' }), palette: palette2050, biome: biome2050, maxAttempts: 1 }));
    const { generatedMapChecks } = await import('../../src/generate/checks');
    const comp = await compile(f, { palette: palette2050 });
    // Pin the XL recipe before the cannon-route optimization, including objective lineage in the source hash. sourceHash is the 1.12.0 one (1.11.0 gave 40cd9510...; logicHash and lookHash are the same at both versions).
    const { sourceHash, logicHash, lookHash } = comp;
    expect({ sourceHash, logicHash, lookHash }).toEqual({
      sourceHash: '798315743e95d6c599646899faa79491b9a71224f64ba1d81b8c93bc36fa402e',
      logicHash: 'c91ed6301a436b129bb218452ecfaa5bf4323f9ab313b7e4889611baa3594e5d',
      lookHash: 'e6e7a9e62f6215a51ef66eff7d1e7fb5428e0b3f663c2795acb117e85f330744',
    });
    expect(generatedMapChecks(f, comp, palette2050).filter((x) => x.startsWith('start-pads:') || x.startsWith('start-area-size:'))).toEqual([]);
    // a start moved onto another's pad: its own pad is no longer under it
    const g = clone(f);
    g.doc.players[1]!.start = [g.doc.players[0]!.start[0] + 40, g.doc.players[0]!.start[1]];
    const faults = generatedMapChecks(g, await compile(g, { palette: palette2050 }), palette2050);
    expect(faults.some((x) => x.startsWith('start-pads:') || x.startsWith('start-area-size:')), faults.join('\n')).toBe(true);
  }, 300_000);
});
