// The 2050 temperate biome (MK-5): a generated map is painted with the world pack's own terrain types (a shore of sand, rare patches of a third grass, cliff on steep ground), its roads name
// the biome's road type, and compiling with the world pack's road types gives that road an atlas to draw (the generator compiles roads with no texture until a road type is named).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RoadTypesV0 } from '@threat-command/packs';
import { compile, generateMap } from '../../src';
import { loadBiome, loadPalette } from '../../cli/fixtureHost';
import { settingsOf } from '../helpers';

const palette = loadPalette('fixture');
const biome2050 = loadBiome('u2050.temperate');
const roadTypes = JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
const recipe = { biome: 'u2050.temperate', roads: 'some' as const, water: 'river' as const, size: 'M' as const };

describe('u2050.temperate', () => {
  it('lists the base four slots, then the shore and the third ground, all of the world pack', () => {
    const f = generateMap({ settings: settingsOf(3, recipe), palette, biome: biome2050 });
    expect(f.doc.textures.map((t) => t.type)).toEqual([
      'u2050.terrain.Grass', 'u2050.terrain.Meadow', 'u2050.terrain.Dirt', 'u2050.terrain.Cliff', 'u2050.terrain.Sand', 'u2050.terrain.MossyGrass',
    ]);
    expect(f.doc.textures.every((t) => t.tilesAcross === 4)).toBe(true);
  });

  it('paints the shore with sand and some ground with the third grass; a biome without those keeps the four slots', () => {
    const f = generateMap({ settings: settingsOf(3, recipe), palette, biome: biome2050 });
    const count = (slot: number): number => f.paint.reduce((n, p) => n + (p === slot ? 1 : 0), 0);
    expect(count(4)).toBeGreaterThan(50); // sand: the margin of the river
    expect(count(5)).toBeGreaterThan(50); // the third grass
    expect(count(5)).toBeLessThan(f.paint.length / 2);
    const generic = generateMap({ settings: settingsOf(3, { roads: 'some', water: 'river', size: 'M' }), palette, biome: loadBiome('generic') });
    expect(generic.doc.textures).toHaveLength(4);
    expect(generic.paint.reduce((m, v) => Math.max(m, v), 0)).toBeLessThanOrEqual(3);
  });

  it('draws its roads with the biome road type, and the compiled roads.json gives that type an atlas the world pack has', async () => {
    const f = generateMap({ settings: settingsOf(3, recipe), palette, biome: biome2050 });
    expect(f.doc.roads.length).toBeGreaterThan(0);
    expect(new Set(f.doc.roads.map((r) => r.type))).toEqual(new Set(['u2050.road.Gravel']));
    const c = await compile(f, { palette, roadTypes });
    const doc = JSON.parse(new TextDecoder().decode(c.packFiles()['roads.json'])) as RoadTypesV0;
    expect(doc.roads).toEqual([{ id: 'u2050.road.Gravel', texture: 'textures/gravel-road.png', width: 30, widthInTexture: 1 }]);
    // without the world pack's road types the same map's road has no texture: the baseline this wiring fixes
    const bare = await compile(f, { palette });
    expect((JSON.parse(new TextDecoder().decode(bare.packFiles()['roads.json'])) as RoadTypesV0).roads[0]?.texture).toBeNull();
  });
});
