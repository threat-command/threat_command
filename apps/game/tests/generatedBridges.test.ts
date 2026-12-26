// A generated map's bridges reach the sim the game builds: `GeneratedMapsSource.mapForSim` carries the compiled roads.json, so the bridges are sized (the page once handed the sim a
// map with no roads input, the bridges were left out, and a river with a bridge over it was a wall: units ordered across it did not move).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPathProbe, fromMapPack } from '@threat-command/sim';
import type { RoadTypesV0 } from '@threat-command/packs';
import { compile, generateMap } from '../../../packages/mapkit/src';
import { loadBiome, loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { GeneratedMapsSource } from '../src/data/generatedMaps';
import type { GeneratedMapResult } from '../src/maps/protocol';

// Seed 1: since 1.11.0 the river is bank to bank and some seeds (5 among them) leave every start on the hub's side of it, which proves nothing about bridges; seed 1 cuts the first start off.
describe('the bridges of a generated map reach the sim', () => {
  it('mapForSim carries the roads.json, so the sim has the bridge layers and the hub across the river is reachable', async () => {
    const palette = loadPalette('u2050');
    const biome = loadBiome('u2050.temperate');
    const roadTypes = JSON.parse(readFileSync(new URL('../../../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
    const folder = generateMap({ settings: { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 1, size: 'M', water: 'river', layout: 'star', biome: 'u2050.temperate' }, palette, biome });
    const c = await compile(folder, { palette, roadTypes });
    const files = c.packFiles();
    expect(c.map.bridges.length).toBeGreaterThan(0);
    const result: GeneratedMapResult = { id: c.id, map: c.map, look: c.look, files, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, lookHash: c.lookHash, sourceHash: c.sourceHash, aiPaths: [], aiIssues: [], ms: { generate: 0, compile: 0 } };
    const source = new GeneratedMapsSource('test', { } as never, { } as never);
    source.add(result);
    const input = (await source.mapForSim(c.id)).map as Parameters<typeof fromMapPack>[0];
    expect(input.roads?.bridges.map((b) => b.id)).toContain('u2050.bridge.Span');
    const map = fromMapPack(input);
    expect(map.bridges?.length).toBe(c.map.bridges.length);
    const probe = createPathProbe(map);
    expect(probe.grid.layers.length).toBe(c.map.bridges.length);
    const [a] = c.map.startPositions as number[][];
    const w = (c.map.boundaries[0] as number[])[0]! * 10;
    expect(probe.reachable({ x: a![0]!, y: a![1]! }, { x: w / 2, y: w / 2 })).toBe(true);
    // without the roads input (the old behaviour) the same map has no layers and the hub is cut off
    const bare = createPathProbe(fromMapPack({ map: input.map, heights: input.heights, cliffs: input.cliffs }));
    expect(bare.grid.layers.length).toBe(0);
    expect(bare.reachable({ x: a![0]!, y: a![1]! }, { x: w / 2, y: w / 2 })).toBe(false);
  }, 120_000);
});
