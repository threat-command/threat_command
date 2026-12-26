// A committed core map is written for the fixture game; retargetSource moves it to another game's ground and supply object without touching its images.
import { describe, expect, it } from 'vitest';
import type { MapBiomeV0, MapPaletteV0 } from '@threat-command/packs';
import { retargetSource, terrainMapping } from '../src/maps/retarget';

const slot = (type: string, tilesAcross = 2): { type: string; tilesAcross: number } => ({ type, tilesAcross });
const fromBiome: MapBiomeV0 = { schema: 'gen.map-biome/0', id: 'a.temperate', ground: [slot('a.Grass'), slot('a.Dirt')], worn: slot('a.Worn'), rock: slot('a.Rock'), baseLevel: 60 };
const toBiome: MapBiomeV0 = { schema: 'gen.map-biome/0', id: 'b.temperate', ground: [slot('b.G1', 4), slot('b.G2', 4), slot('b.G3', 4)], worn: slot('b.Path', 4), rock: slot('b.Stone', 2), shore: slot('b.Sand', 4), baseLevel: 60 };
const palette = (id: string, supply: string, tree: string): MapPaletteV0 => ({
  schema: 'gen.map-palette/0', id, starts: { buildListRadius: 200 }, supply: { main: supply, expansion: supply, value: 400 }, tech: [],
  props: { [id === 'a' ? 'a.temperate' : 'b.temperate']: [{ class: 'tree', templates: [tree], blocking: true }] }, ai: { labels: { center: 'C', flank: 'F', backdoor: 'B' } }, biomes: [],
});

describe('retargetSource', () => {
  const source = {
    textures: [slot('a.Grass'), slot('a.Dirt'), slot('a.Worn'), slot('a.Rock')],
    objects: [{ template: 'a.Dock' }, { template: 'a.Tree' }, { template: 'a.Unknown' }],
    meta: { game: 'a', biome: 'a.temperate', requires: { palette: 'a', world: null } },
  };
  const files = { 'map.json': new TextEncoder().encode(JSON.stringify(source)), 'height.png': new Uint8Array([1, 2, 3]) };
  const out = retargetSource(files, { palette: palette('a', 'a.Dock', 'a.Tree'), biome: fromBiome }, { palette: palette('b', 'b.Depot', 'b.Oak'), biome: toBiome });
  const doc = JSON.parse(new TextDecoder().decode(out['map.json'])) as typeof source;

  it('keeps the slot order and moves each slot to the target ground of its role, with the target tile size', () => {
    expect(doc.textures).toEqual([slot('b.G1', 4), slot('b.G2', 4), slot('b.Path', 4), slot('b.Stone', 2)]);
  });

  it('moves the supply and prop templates, leaves an unknown template alone, and names the target game', () => {
    expect(doc.objects.map((o) => o.template)).toEqual(['b.Depot', 'b.Oak', 'a.Unknown']);
    expect(doc.meta).toEqual({ game: 'b', biome: 'b.temperate', requires: { palette: 'b', world: null } });
  });

  it('does not touch the images', () => {
    expect(out['height.png']).toBe(files['height.png']);
  });

  it('a source with more grounds than the target reuses the target\'s last ground', () => {
    const two: MapBiomeV0 = { ...toBiome, ground: [slot('b.G1', 4)] };
    expect([...terrainMapping({ ...fromBiome, ground: [slot('a.Grass'), slot('a.Dirt')] }, two).values()].map((s) => s.type).slice(0, 2)).toEqual(['b.G1', 'b.G1']);
  });
});
