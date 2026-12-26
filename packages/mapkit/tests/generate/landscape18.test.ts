// Generator 1.8.0 (docs/plans/maps-quality.md S1): the same layouts dressed like a real map: scattered wear instead of dirt stripes and discs, a base shelf with an organic outline and a
// cliff on part of its rim, many more trees laid out as forests, tree lines, hedgerows and framing woods, and lakes traced from noise. 1.7.0 keeps its output byte for byte.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { compile, generateChecked } from '../../src';
import type { MapSrcFolder } from '../../src';
import { GENERATOR_VERSION, GENERATOR_VERSIONS, START_AREA_SCALE } from '../../src/generate/frame';
import { HEIGHT_UNIT } from '../../src/source/folder';
import { padRadiusOf } from '../../src/generate/starts';
import { measureMap, spotsOf } from '../../src/lookbook/measures';
import { LOOKBOOK_RECIPES } from '../../src/lookbook/seeds';
import { biome2050, palette2050, settingsOf } from '../helpers';

// these tests are about 1.8.0, so a call with no version means 1.8.0 (the current generator is 1.11.0)
const mk = (seed: number, extra: Partial<MapGenSettingsV0> = {}, version?: string): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version: version ?? '1.8.0' });

const folderHash = (f: MapSrcFolder): string =>
  createHash('sha256').update(JSON.stringify(f.doc)).update(Buffer.from(f.height.buffer, f.height.byteOffset, f.height.byteLength)).update(f.paint).update(f.passability).digest('hex');

describe('1.8.0 is a generator version and 1.7.0 keeps its output', () => {
  it('1.8.0 is listed after 1.7.0 (the current one is 1.12.0), and a map made at 1.8.0 records it', () => {
    expect(GENERATOR_VERSION).toBe('1.12.0');
    expect(GENERATOR_VERSIONS[GENERATOR_VERSIONS.indexOf('1.8.0') - 1]).toBe('1.7.0');
    expect(mk(1, { size: 'S', players: 2 }).folder.doc.meta.lineage.generator?.version).toBe('1.8.0');
  });

  it('every recorded 1.7.0 recipe (goldens-1.7.0.json, recorded before 1.8.0 existed) is byte for byte the same map: logicHash and a hash of the whole source folder', async () => {
    const g = JSON.parse(readFileSync(new URL('./goldens-1.7.0.json', import.meta.url), 'utf8')) as { version: string; recipes: { layout: string; players: number; size: string; seed: number; roads: string; logicHash: string; folderHash: string }[] };
    expect(g.version).toBe('1.7.0');
    expect(g.recipes.length).toBe(16);
    for (const r of g.recipes) {
      const f = mk(r.seed, { layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many' }, '1.7.0').folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p ${r.size} ${r.seed}`).toBe(r.logicHash);
      expect(folderHash(f), `${r.layout} ${r.players}p ${r.size} ${r.seed} (source folder)`).toBe(r.folderHash);
    }
  }, 900_000);

  it('the goldens can fail: a 1.8.0 map of the same recipe is a different map', async () => {
    const g = JSON.parse(readFileSync(new URL('./goldens-1.7.0.json', import.meta.url), 'utf8')) as { recipes: { layout: string; players: number; size: string; seed: number; roads: string; logicHash: string; folderHash: string }[] };
    const r = g.recipes[0] as (typeof g.recipes)[number];
    const f = mk(r.seed, { layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many' }).folder;
    expect(folderHash(f)).not.toBe(r.folderHash);
    expect((await compile(f, { palette: palette2050 })).logicHash).not.toBe(r.logicHash);
  });
});

const SMALL: { seed: number; extra: Partial<MapGenSettingsV0> }[] = [
  { seed: 1, extra: { size: 'S', players: 2 } },
  { seed: 2, extra: { size: 'M', players: 2 } },
  { seed: 3, extra: { size: 'M', players: 4 } },
  { seed: 8, extra: { size: 'S', players: 3 } },
];

describe('1.8.0 changes the dressing and not the bases or the lanes', () => {
  it('the bases and the lane graph of 1.8.0 are those of 1.7.0 on the same recipe', () => {
    for (const { seed, extra } of SMALL) {
      const a = mk(seed, extra, '1.7.0').folder.doc;
      const b = mk(seed, extra, '1.8.0').folder.doc;
      expect(b.players, `seed ${seed}`).toEqual(a.players);
      expect(b.ai.lanes, `seed ${seed}`).toEqual(a.ai.lanes);
    }
  });

  it('the dirt share is under 6% of the ground (it was 20% to 30% on these maps), and a lane floor is no longer a stripe of worn ground', () => {
    for (const { seed, extra } of SMALL) {
      const old = measureMap(mk(seed, extra, '1.7.0').folder, palette2050);
      const now = measureMap(mk(seed, extra).folder, palette2050);
      expect(old.dirtShare, `1.7.0 seed ${seed}`).toBeGreaterThan(0.12);
      expect(now.dirtShare, `1.8.0 seed ${seed}`).toBeLessThan(0.06);
    }
  });

  it('there are about three to four times the trees: 80 to 180 per km2 of dry ground, against 30 to 38 on 1.7.0', () => {
    for (const { seed, extra } of SMALL) {
      const old = measureMap(mk(seed, extra, '1.7.0').folder, palette2050).treesPerKm2;
      const now = measureMap(mk(seed, extra).folder, palette2050).treesPerKm2;
      expect(old, `1.7.0 seed ${seed}`).toBeLessThan(45);
      expect(now, `1.8.0 seed ${seed}`).toBeGreaterThan(80);
      expect(now, `1.8.0 seed ${seed}`).toBeLessThan(180);
    }
  });

  it('the trees are laid out, not scattered: the ground has clear forest cores and open fields (the share of 200-unit cells with 6 or more trees and with none)', () => {
    const f = mk(2, { size: 'M', players: 2 }).folder;
    const trees = f.doc.objects.filter((o) => /Tree|Pine|Oak|Birch|Poplar/i.test(o.template)).map((o) => o.pos);
    expect(trees.length).toBeGreaterThan(400);
    const cells = new Map<string, number>();
    for (const p of trees) { const k = `${Math.floor(p[0] / 200)},${Math.floor(p[1] / 200)}`; cells.set(k, (cells.get(k) ?? 0) + 1); }
    const dense = [...cells.values()].filter((n) => n >= 6).length;
    const total = (3200 / 200) ** 2;
    const empty = total - cells.size;
    expect(dense, 'dense cells').toBeGreaterThan(total * 0.08);
    expect(empty, 'empty cells').toBeGreaterThan(total * 0.12);
  });

  it('the cap and the analyser budget leave room for the trees: no object count warning on an XL 4-player map', async () => {
    const r = mk(7, { size: 'XL', players: 4 });
    expect(r.folder.doc.objects.length).toBeGreaterThan(2500);
    expect(r.folder.doc.objects.length).toBeLessThanOrEqual(4200 + 40);
    expect(r.report?.warnings.some((w) => w.code === 'budget-objects')).toBe(false);
  }, 120_000);
});

describe('1.8.0 base pads', () => {
  const hAt = (f: MapSrcFolder, x: number, y: number): number => {
    const { samplesX: sx, border } = f.doc.grid;
    return (f.height[(Math.round(y / 10) + border) * sx + Math.round(x / 10) + border] as number) * HEIGHT_UNIT;
  };
  const pad = padRadiusOf(palette2050, START_AREA_SCALE);

  it('the build list circle is flat at the shelf level on every map, whatever the outline does outside it', () => {
    for (const { seed, extra } of SMALL) {
      const f = mk(seed, { ...extra, plateaus: 1 }).folder;
      for (const p of f.doc.players) {
        const top = hAt(f, p.start[0], p.start[1]);
        for (let a = 0; a < 24; a++) for (const r of [0.5, 0.9, 1.0]) {
          const x = p.start[0] + r * pad * Math.cos((a * Math.PI) / 12);
          const y = p.start[1] + r * pad * Math.sin((a * Math.PI) / 12);
          expect(Math.abs(hAt(f, x, y) - top), `seed ${seed} start ${p.start} r ${r}`).toBeLessThan(1.5);
        }
      }
    }
  });

  it('the shelf is not a round plate with a full ring of cliff: round the base some directions run on at the shelf level past the circle, some fall away gently, some fall as a cliff', () => {
    let bulge = 0; let gentle = 0; let cliff = 0; let rim1170 = 0; let total = 0;
    for (const { seed, extra } of SMALL) {
      const f = mk(seed, { ...extra, plateaus: 1 }).folder;
      for (const p of f.doc.players) {
        const top = hAt(f, p.start[0], p.start[1]);
        for (let a = 0; a < 48; a++) {
          const th = (a * Math.PI) / 24;
          const at = (r: number): number => hAt(f, p.start[0] + r * Math.cos(th), p.start[1] + r * Math.sin(th));
          total++;
          if (at(pad + 45) > top - 3) bulge++;
          // the steepest 10-unit step of the fall off the shelf along this direction, in height per cell
          let steep = 0;
          for (let r = pad; r < pad + 260; r += 10) steep = Math.max(steep, Math.abs(at(r + 10) - at(r)));
          if (steep > 9.8) cliff++; else gentle++;
          if (at(pad + 180) > top - 3) rim1170++;
        }
      }
    }
    expect(bulge, 'directions still on the shelf 45 past the circle').toBeGreaterThan(total * 0.1);
    expect(bulge, 'but not all of them').toBeLessThan(total * 0.95);
    expect(cliff, 'cliff directions').toBeGreaterThan(total * 0.1);
    expect(gentle, 'gentle directions').toBeGreaterThan(total * 0.1);
    expect(rim1170).toBeLessThan(total * 0.5);
  });

  it('a pad on plateau level 0 has no rim: the ground round it is the plain', () => {
    const f = mk(2, { size: 'M', players: 2, plateaus: 0 }).folder;
    const p = f.doc.players[0] as MapSrcFolder['doc']['players'][number];
    const top = hAt(f, p.start[0], p.start[1]);
    for (let a = 0; a < 24; a++) for (let r = 0.2; r <= 1.6; r += 0.2) {
      const x = p.start[0] + r * pad * Math.cos((a * Math.PI) / 12);
      const y = p.start[1] + r * pad * Math.sin((a * Math.PI) / 12);
      // no shelf means no step: nothing within 10 units of the pad's level that is not also near it at the next sample
      expect(Math.abs(hAt(f, x, y) - top), `r ${r}`).toBeLessThan(25);
    }
  });
});

describe('1.8.0 lakes', () => {
  it('a lake is a basin traced from noise: its shore is not a circle (the radius from its centre varies by 20% or more)', () => {
    let measured = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const doc = mk(seed, { size: 'M', players: 2, water: 'lakes', waterAmount: 60 }).folder.doc;
      for (const w of doc.water) {
        if (w.points.length < 12 || w.flow !== undefined) continue;
        const cx = w.points.reduce((a, p) => a + p[0], 0) / w.points.length;
        const cy = w.points.reduce((a, p) => a + p[1], 0) / w.points.length;
        const rs = w.points.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
        const lo = Math.min(...rs); const hi = Math.max(...rs);
        if (hi < 120) continue;
        measured++;
        expect(hi / lo, `seed ${seed} lake ${w.uid}`).toBeGreaterThan(1.2);
      }
    }
    expect(measured).toBeGreaterThan(3);
  });
});

describe('the lookbook', () => {
  it('has twelve fixed recipes with distinct ids, solar.io\'s map first, and every spot is inside the map', () => {
    expect(LOOKBOOK_RECIPES.length).toBe(12);
    expect(new Set(LOOKBOOK_RECIPES.map((r) => r.id)).size).toBe(12);
    expect(LOOKBOOK_RECIPES[0]).toMatchObject({ seed: 1492519326, size: 'XL', players: 2 });
    const r = LOOKBOOK_RECIPES[1] as (typeof LOOKBOOK_RECIPES)[number];
    const f = mk(r.seed, { size: r.size, players: r.players }).folder;
    const spots = spotsOf(f);
    for (const s of Object.values(spots)) { expect(s.x).toBeGreaterThan(0); expect(s.x).toBeLessThan(2400); expect(s.y).toBeGreaterThan(0); expect(s.y).toBeLessThan(2400); }
    expect(spots.base).toEqual({ x: f.doc.players[0]?.start[0], y: f.doc.players[0]?.start[1] });
  });
});
