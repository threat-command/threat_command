// Generator 1.11.0 (the river version) keeps its output byte for byte once 1.12.0 (route coverage, docs/plans/gen-routes-1.12.md) exists: every 1.12.0 change is gated on `V_ROUTES`.
// goldens-1.11.0.json was recorded from main at 90cb89e79 (generator 1.11.0, no route pass) before the route gates existed, from goldens-1.10.0.json's 22 recipes. 1.10.0 itself is held by
// river111.test.ts against goldens-1.10.0.json.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { compile, generateChecked } from '../../src';
import type { MapSrcFolder } from '../../src';
import { biome2050, palette2050, settingsOf } from '../helpers';

type Golden = { layout: string; players: number; size: string; seed: number; roads: string; water?: string; symmetry?: string; logicHash: string; folderHash: string };
const folderHash = (f: MapSrcFolder): string =>
  createHash('sha256').update(JSON.stringify(f.doc)).update(Buffer.from(f.height.buffer, f.height.byteOffset, f.height.byteLength)).update(f.paint).update(f.passability).digest('hex');
const draw = (r: Golden, version: string): MapSrcFolder =>
  generateChecked({
    settings: settingsOf(r.seed, {
      biome: 'u2050.temperate', layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many',
      ...(r.water === undefined ? {} : { water: r.water as 'river' }), ...(r.symmetry === undefined ? {} : { symmetry: r.symmetry as 'rotate' }),
    } as Partial<MapGenSettingsV0>),
    palette: palette2050, biome: biome2050, version,
  }).folder;
const goldens = (): { version: string; recipes: Golden[] } => JSON.parse(readFileSync(new URL('./goldens-1.11.0.json', import.meta.url), 'utf8'));

describe('1.11.0 keeps its output', () => {
  it('every recorded 1.11.0 recipe is byte for byte the same map: logicHash and a hash of the whole source folder', async () => {
    const g = goldens();
    expect(g.version).toBe('1.11.0');
    expect(g.recipes.length).toBe(22);
    for (const r of g.recipes) {
      const f = draw(r, '1.11.0');
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p ${r.size} ${r.seed} ${r.water ?? ''}`).toBe(r.logicHash);
      expect(folderHash(f), `${r.layout} ${r.players}p ${r.size} ${r.seed} (source folder)`).toBe(r.folderHash);
    }
  }, 3_600_000);

  it('the goldens can fail: at 1.12.0 a recorded recipe with armed routes is a different map', async () => {
    const g = goldens().recipes.filter((r) => r.players >= 3);
    let moved = 0;
    for (const r of g) if (folderHash(draw(r, '1.12.0')) !== r.folderHash) moved += 1;
    expect(moved).toBeGreaterThan(0);
  }, 3_600_000);
});
