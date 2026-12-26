// Three scattered bases on a big map: each base's centre road bends by a share of the distance to its nearest neighbour, and two bases far apart near an edge swung the bend off the
// map. The map source then refused it ("point [5113, 2324] is outside the map") and the player got no map for that seed.
import { describe, expect, it } from 'vitest';
import { compile, generateMap } from '../../src';
import { loadBiome, loadPalette } from '../../cli/fixtureHost';

describe('a scattered 3-player Huge map whose centre road bends off the edge', () => {
  it('is generated, with every AI lane point on the map', async () => {
    const palette = loadPalette('u2050');
    const settings = {
      schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 697872, players: 3, size: 'XL', biome: 'u2050.temperate', symmetry: 'auto', relief: 50, plateaus: 1, cliffs: 40,
      water: 'mixed', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3, layout: 'auto',
    } as const;
    const folder = generateMap({ settings, palette, biome: loadBiome('u2050.temperate') });
    const points = folder.doc.ai.lanes!.flatMap((l) => l.points);
    expect(points.length).toBeGreaterThan(0);
    for (const [x, y] of points) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(4800); expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(4800); }
    await compile(folder, { palette });
  }, 180_000);
});
