// The compiled pack is a pack the engine's own validators accept: gen.map/4, gen.map-look/1, gen.roads/0 (docs/plans/maps-2050.md 3.5).
import { describe, expect, it } from 'vitest';
import { MemoryPackSource, validateMap, validateMapLook, validateRoadTypes } from '@threat-command/packs';
import { compiledOf } from './helpers';

describe('compiled pack', () => {
  it('map.json validates as gen.map/4 with the identity in meta', async () => {
    const c = await compiledOf(1);
    const r = validateMap(JSON.parse(JSON.stringify(c.map)));
    expect(r.errors).toEqual([]);
    expect(c.map.schema).toBe('gen.map/4');
    expect(c.map.meta).toMatchObject({ logicHash: c.logicHash, lookHash: c.lookHash, sourceHash: c.sourceHash, generated: true, biome: 'generic.temperate' });
  });

  it('look.json and roads.json validate', async () => {
    const c = await compiledOf(1);
    expect(validateMapLook(JSON.parse(JSON.stringify(c.look))).errors).toEqual([]);
    expect(validateRoadTypes(c.roads).errors).toEqual([]);
  });

  it('the pack files are all there at the paths the documents name', async () => {
    const c = await compiledOf(1);
    const pack = new MemoryPackSource(c.packFiles());
    for (const path of [c.map.heights, c.map.cliffs, c.look.cells, 'roads.json']) expect(await pack.has(path), path).toBe(true);
  });

  it('every texture slot the cells use is in the texture list, and no cell uses the none slot', async () => {
    const c = await compiledOf(1);
    const n = c.look.textures.length;
    for (let i = 0; i < c.cells.length; i += 4) {
      expect((c.cells[i] as number) & 0xff).toBeLessThan(n);
      for (const g of [c.cells[i + 1] as number, c.cells[i + 2] as number]) if (g !== 0) expect(g & 0xff).toBeLessThan(n);
    }
  });
});
