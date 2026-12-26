// What a generator version builds in its settlements (docs/plans/maps-2050.md 4.11): buildings per place and per hectare of block, shops in cores, houses and barns at farmsteads, the
// templates used. One JSON line per map on stdout, then a summary table per size on stderr.
//
//   npx tsx tools/mapstats/settle_counts.ts --version 1.6.0 --seeds 20 [--sizes S,M,L,XL] [--players S=2,M=3,L=4,XL=4] [--roads many] > .scratch/settle-160.jsonl
//
// Settlement membership is by the land-use plan (a building inside a place's rectangle belongs to it); the hectares are the blocks' (1 ha = 202,500 square units), all images of the place.

import { loadBiome, loadPalette } from '../../packages/mapkit/cli/fixtureHost';
import { generateChecked } from '../../packages/mapkit/src';
import { insidePlace } from '../../packages/mapkit/src/generate/landuse';
import { SegIndex, dist } from '../../packages/mapkit/src/generate/netgeom';
import type { Pt } from '../../packages/mapkit/src/generate/netgeom';
import type { PatchKind } from '../../packages/mapkit/src/generate/landuse';

const arg = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? (process.argv[i + 1] as string) : d; };
const version = arg('version', '1.6.0');
const seeds = Number(arg('seeds', '20'));
const sizes = arg('sizes', 'S,M,L,XL').split(',') as ('S' | 'M' | 'L' | 'XL')[];
const players: Record<string, number> = { S: 2, M: 3, L: 4, XL: 4 };
for (const kv of arg('players', '').split(',').filter((x) => x !== '')) { const [k, v] = kv.split('='); players[k as string] = Number(v); }
const roads = arg('roads', 'many') as 'some' | 'many';
const palette = loadPalette('u2050');
const biome = loadBiome('u2050.temperate');
const BUILDING_CLASSES = new Set(['building', 'building-large', 'town-house', 'ranch', 'suburb-house', 'row-shop', 'farmhouse', 'barn']);
const buildingTpl = new Set<string>(palette.props['u2050.temperate']!.filter((c) => BUILDING_CLASSES.has(c.class)).flatMap((c) => c.templates));
const area2 = (cs: readonly (readonly number[])[]): number => { let a = 0; for (let i = 0; i < cs.length; i++) { const p = cs[i] as number[]; const q = cs[(i + 1) % cs.length] as number[]; a += (p[0] as number) * (q[1] as number) - (q[0] as number) * (p[1] as number); } return Math.abs(a) / 2; };

interface Row { size: string; seed: number; version: string; ms: number; passed: boolean; attempt: number; buildings: number; props: number; kinds: Record<string, { places: number; images: number; blockHa: number; buildings: number; templates: Record<string, number> }>; farm: { farmsteads: number; lanesBuilt: number; houses: number; barns: number }; shops: number; loose: number }

const table: Record<string, Row[]> = {};
for (const size of sizes) {
  for (let seed = 1; seed <= seeds; seed++) {
    const t0 = Date.now();
    const r = generateChecked({ settings: { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed, size, players: players[size] as number, roads, biome: 'u2050.temperate' }, palette, biome, version });
    const doc = r.folder.doc;
    const lu = r.landuse;
    const roadIx = new SegIndex(100);
    doc.roads.forEach((x, i) => roadIx.addLine(x.points as Pt[], i));
    const row: Row = { size, seed, version, ms: Date.now() - t0, passed: r.passed, attempt: r.attempt, buildings: 0, props: doc.objects.length, kinds: {}, farm: { farmsteads: 0, lanesBuilt: 0, houses: 0, barns: 0 }, shops: 0, loose: 0 };
    const bs = doc.objects.filter((o) => buildingTpl.has(o.template));
    row.buildings = bs.length;
    if (lu !== undefined) {
      for (const k of ['town', 'suburb', 'core', 'farm'] as PatchKind[]) row.kinds[k] = { places: 0, images: 0, blockHa: 0, buildings: 0, templates: {} };
      for (const pg of lu.places) {
        const n = lu.plan.images.filter((im) => im.rep === pg.rep.id).length;
        const e = row.kinds[pg.rep.kind];
        if (e === undefined) continue;
        e.places++; e.images += n;
        e.blockHa += (pg.blocks.reduce((a, b) => a + area2(b.corners), 0) / 202500) * n;
        if (pg.rep.kind === 'farm') {
          row.farm.farmsteads += pg.farmsteads.length * n;
          // a lane is built when the roads run from where it leaves the main road to near its end (the network clips lanes at water and at the map's edge)
          for (const fs of pg.farmsteads) {
            let reach = 0;
            for (let d = 12; d <= dist(fs.at, fs.p) + 6; d += 12) { if (roadIx.distance([fs.at[0] + fs.out[0] * d, fs.at[1] + fs.out[1] * d], 8) > 4) break; reach = d; }
            if (reach >= 120) row.farm.lanesBuilt += n;
          }
        }
      }
      for (const o of bs) {
        let hit = false;
        for (const im of lu.plan.images) {
          const rep = lu.plan.reps[im.rep]!;
          if (rep.kind === 'forest' || !insidePlace(rep, im.c, im.u, o.pos[0], o.pos[1], 60)) continue;
          const e = row.kinds[rep.kind] as Row['kinds'][string];
          e.buildings++; e.templates[o.template] = (e.templates[o.template] ?? 0) + 1;
          hit = true; break;
        }
        if (!hit) row.loose++;
      }
      const farmTpl = (o: { pos: [number, number] }): boolean => lu.plan.images.some((im) => { const rep = lu.plan.reps[im.rep]!; return rep.kind === 'farm' && insidePlace(rep, im.c, im.u, o.pos[0], o.pos[1], 60); });
      row.farm.houses = bs.filter((o) => farmTpl(o) && /Farmhouse|CivCottage|CivHouse/.test(o.template)).length;
      row.farm.barns = bs.filter((o) => farmTpl(o) && /Barn|CivShop|CivWarehouse|CivBlock/.test(o.template)).length;
      row.shops = bs.filter((o) => /RowShop/.test(o.template) && (row.kinds.core?.templates[o.template] ?? 0) >= 0).length;
    }
    process.stdout.write(`${JSON.stringify(row)}\n`);
    (table[size] ??= []).push(row);
  }
}

const med = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length === 0 ? 0 : s.length % 2 === 1 ? (s[(s.length - 1) / 2] as number) : ((s[s.length / 2 - 1] as number) + (s[s.length / 2] as number)) / 2; };
for (const size of sizes) {
  const rows = table[size] ?? [];
  const lines: string[] = [`${version} ${size} (${rows.length} maps, ${players[size]}p, roads ${roads}): median buildings ${med(rows.map((r) => r.buildings))}, props ${med(rows.map((r) => r.props))}, ms ${med(rows.map((r) => r.ms))}, failed ${rows.filter((r) => !r.passed).length}`];
  for (const k of ['town', 'suburb', 'core'] as const) {
    const have = rows.filter((r) => (r.kinds[k]?.images ?? 0) > 0);
    const per = have.map((r) => (r.kinds[k] as NonNullable<Row['kinds'][string]>).buildings / (r.kinds[k] as NonNullable<Row['kinds'][string]>).images);
    const dens = have.map((r) => (r.kinds[k] as NonNullable<Row['kinds'][string]>).buildings / Math.max(0.01, (r.kinds[k] as NonNullable<Row['kinds'][string]>).blockHa));
    lines.push(`  ${k}: ${have.length} maps with one; per place median ${med(per).toFixed(1)} (min ${Math.min(...per, 999).toFixed(0)} max ${Math.max(0, ...per).toFixed(0)}); per ha of block median ${med(dens).toFixed(1)}`);
  }
  const fs = rows.reduce((a, r) => a + r.farm.farmsteads, 0);
  lines.push(`  farmsteads ${fs} (lane built ${rows.reduce((a, r) => a + r.farm.lanesBuilt, 0)}), with a house ${rows.reduce((a, r) => a + r.farm.houses, 0)}, with a barn ${rows.reduce((a, r) => a + r.farm.barns, 0)}; row shops ${rows.reduce((a, r) => a + r.shops, 0)} (in cores ${rows.reduce((a, r) => a + (r.kinds.core?.templates['u2050.prop.RowShop'] ?? 0), 0)}); loose buildings ${rows.reduce((a, r) => a + r.loose, 0)}`);
  process.stderr.write(`${lines.join('\n')}\n`);
}
