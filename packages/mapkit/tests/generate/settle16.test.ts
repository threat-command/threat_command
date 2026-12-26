// Generator 1.6.0, the settlement buildings (docs/plans/maps-2050.md 4.11). Every rule has a test that names it and can fail: the right building per place, the facade to the street, the
// footprint (a shop fits a core lot, the gate measures the same box), the farmstead (a house clear of its lane, a barn with its doors to the house) and the density of each kind of place.
// 1.0 to 1.5 keep their output (goldens-1.2.0 .. goldens-1.5.0).
import { readFileSync } from 'node:fs';
import { dmath } from '@threat-command/sim';
import { createRng } from '@threat-command/sim';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, MapSrcObjectV0 } from '@threat-command/packs';
import { compile, generateChecked } from '../../src';
import { GENERATOR_VERSION } from '../../src/generate/frame';
import { FOOTPRINTS, SETTLE_CLASSES, boxBoxDist, boxOf, circumRadius, pointBoxDist, segBoxDist } from '../../src/generate/footprint';
import { insidePlace } from '../../src/generate/landuse';
import type { LatticeParams, PatchRep } from '../../src/generate/landuse';
import { SegIndex, dist, unit } from '../../src/generate/netgeom';
import type { Pt } from '../../src/generate/netgeom';
import { BUILD_DENSITY, BUILDING_CAP_XL, FARM_HOUSE_OUT, PROP_CAP_V12 } from '../../src/generate/props12';
import { ROAD_HALF, roadChecks } from '../../src/generate/roadChecks';
import type { RoadCheckEnv } from '../../src/generate/roadChecks';
import { CORNER_CLEAR, FRONT_FACE, SIDE_GAP, blockLots } from '../../src/generate/settle';
import type { SettleTemplates } from '../../src/generate/settle';
import { latticeStreets } from '../../src/generate/streets';
import { biome2050, palette2050, settingsOf } from '../helpers';

/** Pinned to 1.6.0, the version these tests were written against (the current generator is 1.7.0: tests/generate/lanes17.test.ts). */
const mk = (seed: number, extra: Partial<MapGenSettingsV0> = {}, version = '1.6.0'): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', roads: 'many', ...extra }), palette: palette2050, biome: biome2050, version });

const NAMES: SettleTemplates = { townHouse: 'u2050.prop.TownHouse', ranch: 'u2050.prop.SuburbRanch', suburbHouse: 'u2050.prop.SuburbHouse', rowShop: 'u2050.prop.RowShop' };
const SETTLE_TEMPLATES = Object.keys(FOOTPRINTS);
const isSettle = (o: MapSrcObjectV0): boolean => SETTLE_TEMPLATES.includes(o.template);

/** The kind of place a building stands in (by the plan), or null for open ground. */
function kindAt(r: ReturnType<typeof generateChecked>, o: MapSrcObjectV0): string | null {
  const plan = (r.landuse as NonNullable<typeof r.landuse>).plan;
  for (const im of plan.images) {
    const rep = plan.reps[im.rep] as PatchRep;
    if (rep.kind !== 'forest' && insidePlace(rep, im.c, im.u, o.pos[0], o.pos[1], 60)) return rep.kind;
  }
  return null;
}
const roadIndex = (r: ReturnType<typeof generateChecked>): SegIndex => {
  const ix = new SegIndex(100);
  r.folder.doc.roads.forEach((x, i) => ix.addLine(x.points as Pt[], i));
  return ix;
};

// XL maps with two players that hold a town and a suburb (seed 1), a town and a core (2, 3). Generated once.
let xlCache: ReturnType<typeof generateChecked>[] | null = null;
const xlMaps = (): ReturnType<typeof generateChecked>[] => (xlCache ??= [1, 2, 3].map((seed) => mk(seed, { size: 'XL', players: 2 })));

describe('1.0 to 1.5 keep their output', () => {
  it('the palette, the footprints and the ruleset agree: a class radius is the circle round the box, and the box is the catalogue entry', () => {
    const props = JSON.parse(readFileSync(new URL('../../../../tools/content/props.json', import.meta.url), 'utf8')) as { entries: Record<string, { geometry: { majorRadius: number; minorRadius: number } }> };
    for (const [tpl, fp] of Object.entries(FOOTPRINTS)) {
      const g = props.entries[tpl.replace('u2050.prop.', '')];
      expect(g, tpl).toBeDefined();
      expect([fp.depth, fp.frontage], tpl).toEqual([(g as NonNullable<typeof g>).geometry.majorRadius, (g as NonNullable<typeof g>).geometry.minorRadius]);
    }
    for (const biome of ['u2050.temperate', 'generic.temperate']) {
      const cs = palette2050.props[biome] as NonNullable<(typeof palette2050.props)[string]>;
      for (const cls of SETTLE_CLASSES) {
        const c = cs.filter((x) => x.class === cls);
        expect(c.length, `${biome} ${cls}`).toBe(1);
        const only = c[0] as NonNullable<(typeof c)[number]>;
        expect(only.templates.length).toBe(1);
        expect(only.radius, `${biome} ${cls}`).toBe(circumRadius(FOOTPRINTS[only.templates[0] as string] as NonNullable<(typeof FOOTPRINTS)[string]>));
      }
    }
  });

  it('1.6.0 stays selectable and a map records it', () => {
    expect(GENERATOR_VERSION).not.toBe('1.6.0');
    expect(xlMaps()[0]!.folder.doc.meta.lineage.generator?.version).toBe('1.6.0');
  }, 300_000);

  it('the logicHash of every recorded 1.5.0 recipe equals its golden (goldens-1.5.0.json, recorded before 1.6.0 existed)', async () => {
    const g = JSON.parse(readFileSync(new URL('./goldens-1.5.0.json', import.meta.url), 'utf8')) as { version: string; recipes: { layout: string; players: number; size: string; seed: number; roads: string; logicHash: string }[] };
    expect(g.version).toBe('1.5.0');
    expect(g.recipes.length).toBe(16);
    for (const r of g.recipes) {
      const f = mk(r.seed, { layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many' }, '1.5.0').folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p ${r.size} ${r.seed}`).toBe(r.logicHash);
    }
  }, 900_000);

  it('1.5.0 never places a settlement building, with the new classes in the palette', () => {
    for (const seed of [1, 2, 3]) {
      const r = mk(seed, { size: 'XL', players: 2 }, '1.5.0');
      expect(r.folder.doc.objects.filter(isSettle)).toEqual([]);
      expect(r.folder.doc.objects.filter((o) => /Civ/.test(o.template)).length).toBeGreaterThan(10);
    }
  });

  it('roads none keeps the old villages (no settlement buildings, civilian ones as before)', () => {
    const r = mk(41, { size: 'M', roads: 'none' });
    expect(r.folder.doc.objects.filter(isSettle)).toEqual([]);
    expect(r.folder.doc.objects.filter((o) => /Civ/.test(o.template)).length).toBeGreaterThan(0);
  });
});

describe('the right building per place', () => {
  const byKind = (kind: string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const r of xlMaps()) for (const o of r.folder.doc.objects) if (isSettle(o) && kindAt(r, o) === kind) out[o.template] = (out[o.template] ?? 0) + 1;
    return out;
  };

  it('a town is town houses with some row shops; a suburb ranches and suburban houses and nothing else; a core row shops and town houses', () => {
    const town = byKind('town');
    expect(Object.keys(town).sort()).toEqual(['u2050.prop.RowShop', 'u2050.prop.TownHouse']);
    expect(town['u2050.prop.TownHouse'] as number).toBeGreaterThan(3 * (town['u2050.prop.RowShop'] as number));
    const sub = byKind('suburb');
    expect(Object.keys(sub).sort()).toEqual(['u2050.prop.SuburbHouse', 'u2050.prop.SuburbRanch']);
    expect(Math.min(...Object.values(sub))).toBeGreaterThan(10);
    const core = byKind('core');
    expect(Object.keys(core).sort()).toEqual(['u2050.prop.RowShop', 'u2050.prop.TownHouse']);
    expect(core['u2050.prop.RowShop'] as number).toBeGreaterThan(core['u2050.prop.TownHouse'] as number * 0.5);
  });

  it('a farmstead has a farmhouse and a barn, and nowhere else does', () => {
    for (const r of xlMaps()) {
      for (const o of r.folder.doc.objects) if (/Farmhouse|Barn/.test(o.template)) expect(kindAt(r, o), o.uid).toBe('farm');
      for (const o of r.folder.doc.objects) if (/TownHouse|RowShop|SuburbRanch|SuburbHouse/.test(o.template)) expect(kindAt(r, o), o.uid).not.toBe('farm');
    }
  });
});

describe('the facade faces the street', () => {
  it('every building of a town, suburb or core faces a street: the street runs across its heading within 0.12 radian, one setback in front of it', () => {
    let n = 0;
    for (const r of xlMaps()) {
      const ix = roadIndex(r);
      for (const o of r.folder.doc.objects) {
        const fp = FOOTPRINTS[o.template];
        if (fp === undefined || kindAt(r, o) === 'farm' || kindAt(r, o) === null) continue;
        const f: Pt = [dmath.cos(o.angle), dmath.sin(o.angle)];
        const street: Pt = [o.pos[0] + f[0] * (FRONT_FACE + fp.depth), o.pos[1] + f[1] * (FRONT_FACE + fp.depth)];
        const hit = ix.nearest(street, 6);
        expect(hit, `${o.template} ${o.uid} at ${o.pos} has no street in front of it`).not.toBeNull();
        const t = unit([hit!.seg.b[0] - hit!.seg.a[0], hit!.seg.b[1] - hit!.seg.a[1]]);
        // the heading is the street's normal: its component along the street is small
        expect(Math.abs(f[0] * t[0] + f[1] * t[1]), `${o.template} ${o.uid}`).toBeLessThan(0.12);
        n++;
      }
    }
    expect(n).toBeGreaterThan(150);
  });

  it('no quarter turn: the headings of one side of a street are all the same direction', () => {
    // a lot layout of one core block: the four sides give four headings, the inward normals reversed, nothing else
    const rep = coreRep();
    const s = latticeStreets(rep);
    const lots = blockLots('core', (s.blocks[0] as NonNullable<(typeof s.blocks)[number]>).corners, NAMES, createRng(7), streetOf(s.lines));
    const bySide = new Map<number, Set<number>>();
    for (const l of lots) { const k = Math.round(l.heading * 1000) / 1000; const set = bySide.get(l.side) ?? new Set(); set.add(k); bySide.set(l.side, set); }
    expect(bySide.size).toBeGreaterThanOrEqual(3);
    for (const set of bySide.values()) expect(set.size).toBe(1);
  });
});

const LAT: LatticeParams = { gu: 355, gv: 355, p4: 1, pCul: 0, pSpur: 0, pDiag: 0, rag: 0, warp: 0, skew: 0 };
function coreRep(): PatchRep {
  return { id: 0, kind: 'core', c: [2400, 2400], hu: 3 * LAT.gu / 2 + LAT.gu * 0.25 + 20, hv: 3 * LAT.gv / 2 + 20, r: 700, u: [1, 0], v: [0, 1], nx: 3, ny: 3, lattice: LAT, seed: 5 };
}
/** The street test of a lattice's lines: the unit tangent of the nearest line within 7 units. */
function streetOf(lines: { pts: Pt[] }[]): (x: number, y: number) => Pt | null {
  const ix = new SegIndex(100);
  lines.forEach((l, i) => ix.addLine(l.pts, i));
  return (x, y) => { const h = ix.nearest([x, y], 7); return h === null ? null : unit([h.seg.b[0] - h.seg.a[0], h.seg.b[1] - h.seg.a[1]]); };
}

describe('a shop fits a core lot: lots are packed by the real footprint', () => {
  const rep = coreRep();
  const s = latticeStreets(rep);
  const segs = s.lines.map((l) => l.pts);
  const lotBoxes = s.blocks.map((b) => blockLots('core', b.corners, NAMES, createRng(11), streetOf(s.lines)).map((l) => ({ l, box: boxOf(l.x, l.y, l.heading, FOOTPRINTS[l.template] as NonNullable<(typeof FOOTPRINTS)[string]>) })));

  it('a core block offers a continuous row of row shops on a side: three or more in a row, a gap of 10 between neighbours and 38 from the street to the facade', () => {
    const rows: number[] = [];
    for (const lots of lotBoxes) for (let side = 0; side < 4; side++) rows.push(lots.filter((x) => x.l.side === side && x.l.template === NAMES.rowShop).length);
    expect(Math.max(...rows)).toBeGreaterThanOrEqual(3);
    for (const lots of lotBoxes) for (const a of lots) for (const b of lots) {
      if (a === b || a.l.side !== b.l.side) continue;
      expect(boxBoxDist(a.box, b.box), `${a.l.template} next to ${b.l.template}`).toBeGreaterThanOrEqual(SIDE_GAP.core - 0.01);
    }
  });

  it('every lot keeps the road half width and the margin from every street of the place', () => {
    let n = 0;
    for (const lots of lotBoxes) for (const { l, box } of lots) {
      // a lot at a block corner may meet the cross street: the packing keeps CORNER_CLEAR from it
      for (const p of segs) expect(segBoxDist(box, p[0] as Pt, p[1] as Pt), `${l.template} at ${Math.round(l.x)},${Math.round(l.y)}`).toBeGreaterThanOrEqual(ROAD_HALF + 6);
      n++;
    }
    expect(n).toBeGreaterThan(40);
    expect(CORNER_CLEAR).toBeGreaterThanOrEqual(ROAD_HALF + 6);
  });

  it('the row shop would not have fitted as a circle of its 1.5.0 class radius (42): the old rule needed 66 from the road and a lot gives 56', () => {
    expect(FRONT_FACE + (FOOTPRINTS['u2050.prop.RowShop'] as NonNullable<(typeof FOOTPRINTS)[string]>).depth).toBeLessThan(18 + 42 + 6);
  });

  it('generated cores hold row shops, and the gate accepts them', async () => {
    const cores = xlMaps().filter((r) => r.landuse!.plan.reps.some((q) => q.kind === 'core'));
    expect(cores.length).toBeGreaterThanOrEqual(2);
    for (const r of cores) {
      const shops = r.folder.doc.objects.filter((o) => o.template === NAMES.rowShop && kindAt(r, o) === 'core');
      expect(shops.length).toBeGreaterThanOrEqual(10);
      expect(r.passed).toBe(true);
    }
  });
});

describe('the gate measures the same footprint', () => {
  const road = (x0: number, y0: number, x1: number, y1: number): RoadCheckEnv['doc']['roads'][number] => ({ uid: 'r1', type: 'x', points: [[x0, y0], [x1, y1]], width: 36 } as never);
  const env = (props: RoadCheckEnv['props']): RoadCheckEnv => ({
    doc: { roads: [road(0, 2000, 4000, 2000)], ai: { lanes: [] }, players: [], bridges: [] } as never,
    padR: 390, sites: [], isUnderWater: () => false, hAt: () => 0, props,
  });
  const shop = (angle: number): RoadCheckEnv['props'][number] => ({ pos: [2000, 2040], template: 'u2050.prop.RowShop', r: 36, blocking: true, cls: 'row-shop', angle });
  const faults = (e: RoadCheckEnv): string[] => roadChecks(e).filter((m) => m.startsWith('prop-on-road'));

  it('a shop 40 off the road, facade toward it (depth 19 across the road: face at 21) is clear; turned a quarter (frontage 30 across it: face at 10) is on the road', () => {
    expect(faults(env([shop(-dmath.HALF_PI)]))).toEqual([]);
    expect(faults(env([shop(0)])).length).toBe(1);
  });
  it('a house of a circle class keeps the circle rule', () => {
    expect(faults(env([{ pos: [2000, 2040], template: 'u2050.prop.CivHouse', r: 30, blocking: true, cls: 'building', angle: 0 }])).length).toBe(1);
  });
});

describe('farmsteads build: the house is clear of its lane and the barn faces it', () => {
  let farmsCache: ReturnType<typeof generateChecked>[] | null = null;
  const getFarms = (): ReturnType<typeof generateChecked>[] => (farmsCache ??= xlMaps().concat([mk(6, { size: 'XL', players: 2 }), mk(8, { size: 'XL', players: 2 }), mk(12, { size: 'XL', players: 2 }), mk(5, { size: 'M', players: 2 }), mk(7, { size: 'M', players: 2 }), mk(9, { size: 'M', players: 2 })]));
  /** The end of a farm lane as the network built it (it clips lanes at water and the map's edge): the last point along it with a road within 4 units. */
  const laneEnd = (ix: SegIndex, fs: { at: Pt; p: Pt; out: Pt }): { end: Pt; reach: number } => {
    let reach = 0;
    for (let d = 12; d <= dist(fs.at, fs.p) + 6; d += 12) { if (ix.distance([fs.at[0] + fs.out[0] * d, fs.at[1] + fs.out[1] * d], 8) > 4) break; reach = d; }
    return { end: [fs.at[0] + fs.out[0] * reach, fs.at[1] + fs.out[1] * reach], reach };
  };
  it('every farmstead whose lane was built has a farmhouse by the end of the lane, its facade to the lane, and a barn beside it with its doors to the house', () => {
    let n = 0;
    let past = 0;
    let lanes = 0;
    for (const r of getFarms()) {
      const objs = r.folder.doc.objects;
      const ix = roadIndex(r);
      for (const pg of r.landuse!.places) for (const fs of pg.farmsteads) {
        const { end, reach } = laneEnd(ix, fs);
        if (reach < 120) continue;
        const house = objs.find((o) => o.template === 'u2050.prop.Farmhouse' && dist(o.pos, end) > 55 && dist(o.pos, end) < 125 && (dmath.cos(o.angle) * (end[0] - o.pos[0]) + dmath.sin(o.angle) * (end[1] - o.pos[1])) > 40);
        lanes++;
        // a lane that ends at the map's edge, beside another lane or in a bog may have no room for a house: those are few
        if (house === undefined) continue;
        const h = house as MapSrcObjectV0;
        // the lane is in front of the house: the nearest road to the point 38 + 20 in front of its centre is within 25
        const front: Pt = [h.pos[0] + dmath.cos(h.angle) * 58, h.pos[1] + dmath.sin(h.angle) * 58];
        expect(ix.distance(front, 30), 'the house faces a road').toBeLessThan(26);
        if (FARM_HOUSE_OUT.some((off) => Math.abs(dist(h.pos, end) - off) < 2)) past++;
        const barn = objs.find((o) => o.template === 'u2050.prop.Barn' && dist(o.pos, h.pos) > 70 && dist(o.pos, h.pos) < 112);
        expect(barn, `the barn of the farmstead with its lane ending at ${end}`).toBeDefined();
        const b = barn as MapSrcObjectV0;
        const toHouse = unit([h.pos[0] - b.pos[0], h.pos[1] - b.pos[1]]);
        expect(dmath.cos(b.angle) * toHouse[0] + dmath.sin(b.angle) * toHouse[1], 'the barn doors face the house').toBeGreaterThan(0.999);
        n++;
      }
    }
    expect(lanes, 'farmsteads with a lane built').toBeGreaterThanOrEqual(8);
    expect(n, `${n} of ${lanes} farmsteads with a lane were built`).toBeGreaterThanOrEqual(Math.ceil(lanes * 0.85));
    // most houses stand past the end of the lane (the others beside its last stretch)
    expect(past).toBeGreaterThanOrEqual(Math.floor(n / 2));
  });
});

describe('density: buildings per hectare of block reach the targets, within the caps', () => {
  it('town 4, suburb 9, core 14 per hectare (within 20%), over the maps that hold such a place', () => {
    const sum: Record<string, { n: number; ha: number }> = { town: { n: 0, ha: 0 }, suburb: { n: 0, ha: 0 }, core: { n: 0, ha: 0 } };
    for (const r of xlMaps()) {
      const lu = r.landuse as NonNullable<typeof r.landuse>;
      for (const pg of lu.places) {
        const e = sum[pg.rep.kind];
        if (e === undefined) continue;
        const copies = lu.plan.images.filter((im) => im.rep === pg.rep.id).length;
        for (const b of pg.blocks) {
          let a = 0;
          for (let i = 0; i < 4; i++) { const p = b.corners[i] as Pt; const q = b.corners[(i + 1) % 4] as Pt; a += p[0] * q[1] - q[0] * p[1]; }
          e.ha += (Math.abs(a) / 2 / 202500) * copies;
        }
      }
      for (const o of r.folder.doc.objects) { const k = kindAt(r, o); if (isSettle(o) && k !== null && sum[k] !== undefined) (sum[k] as { n: number }).n++; }
    }
    for (const k of ['town', 'suburb', 'core'] as const) {
      expect((sum[k] as { ha: number }).ha, k).toBeGreaterThan(2);
      const d = (sum[k] as { n: number; ha: number }).n / (sum[k] as { n: number; ha: number }).ha;
      expect(d, k).toBeGreaterThan(BUILD_DENSITY[k].perHa * 0.8);
      expect(d, k).toBeLessThan(BUILD_DENSITY[k].perHa * 1.2);
    }
  });

  it('a suburb block offers at least twice the lots its density asks for (so the target is reachable), and the lots are inside the block', () => {
    const rep: PatchRep = { ...coreRep(), kind: 'suburb', lattice: { ...LAT, gu: 425, gv: 610 }, hu: 3 * 425 / 2 + 130, hv: 3 * 610 / 2 + 20 };
    const s = latticeStreets(rep);
    let lots = 0;
    let want = 0;
    for (const b of s.blocks) {
      lots += blockLots('suburb', b.corners, NAMES, createRng(3), streetOf(s.lines)).length;
      let a = 0;
      for (let i = 0; i < 4; i++) { const p = b.corners[i] as Pt; const q = b.corners[(i + 1) % 4] as Pt; a += p[0] * q[1] - q[0] * p[1]; }
      want += BUILD_DENSITY.suburb.perHa * Math.abs(a) / 2 / 202500;
    }
    expect(lots).toBeGreaterThanOrEqual(2 * want);
  });

  it('the caps hold: buildings within the size cap and the props within 1,600', () => {
    for (const r of xlMaps()) {
      expect(r.folder.doc.objects.filter((o) => isSettle(o) || /Civ/.test(o.template)).length).toBeLessThanOrEqual(BUILDING_CAP_XL);
      expect(r.folder.doc.objects.length).toBeLessThanOrEqual(PROP_CAP_V12 + 200);
    }
  });
});

describe('the 1.6.0 maps pass the gate', () => {
  it('no fault, no retry beyond the attempts there are', () => {
    for (const r of xlMaps()) expect(r.passed).toBe(true);
    void pointBoxDist;
  });
});
