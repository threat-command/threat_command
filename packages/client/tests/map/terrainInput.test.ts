import { describe, expect, it } from 'vitest';
import { MemoryPackSource } from '@threat-command/packs';
import type { RawImage } from '@threat-command/formats';
import { loadTerrainInput, rawToRgba } from '../../src/map/terrainInput';
import { stubMapAndLook, stubWaterSettings } from '../../src/map/stubMap';

describe('rawToRgba', () => {
  it('expands grey, grey+alpha, RGB and RGBA to RGBA8', () => {
    expect(Array.from(rawToRgba({ width: 1, height: 1, channels: 1, bitDepth: 8, data: Uint8Array.of(9) }).data)).toEqual([9, 9, 9, 255]);
    expect(Array.from(rawToRgba({ width: 1, height: 1, channels: 2, bitDepth: 8, data: Uint8Array.of(9, 5) }).data)).toEqual([9, 9, 9, 5]);
    expect(Array.from(rawToRgba({ width: 1, height: 1, channels: 3, bitDepth: 8, data: Uint8Array.of(1, 2, 3) }).data)).toEqual([1, 2, 3, 255]);
    expect(Array.from(rawToRgba({ width: 1, height: 1, channels: 4, bitDepth: 8, data: Uint8Array.of(1, 2, 3, 4) }).data)).toEqual([1, 2, 3, 4]);
  });
  it('rejects 16-bit input', () => {
    expect(() => rawToRgba({ width: 1, height: 1, channels: 1, bitDepth: 16, data: Uint16Array.of(1) })).toThrow(RangeError);
  });
});

describe('loadTerrainInput', () => {
  it('reads heights, cells and slot textures through the decoder and reports a missing texture as null', async () => {
    const { map, look } = stubMapAndLook();
    const maps = new MemoryPackSource({ 'maps/stub/height.png': Uint8Array.of(1), 'maps/stub/cells.png': Uint8Array.of(2) });
    const skin = new MemoryPackSource({ 'terrain/red.png': Uint8Array.of(3), 'terrain/quad.png': Uint8Array.of(3) });
    const types = { schema: 'gen.terrain-types/0' as const, types: [
      { id: 'stub.Red', texture: 'terrain/red.png', tilesAcross: 1, className: 'c', blendEdges: false, restrictConstruction: false },
      { id: 'stub.Green', texture: 'terrain/missing.png', tilesAcross: 1, className: 'c', blendEdges: false, restrictConstruction: false },
      { id: 'stub.Quad', texture: 'terrain/quad.png', tilesAcross: 1, className: 'c', blendEdges: false, restrictConstruction: false },
    ] };
    const decode = async (bytes: Uint8Array): Promise<RawImage> => bytes[0] === 1
      ? { width: 11, height: 11, channels: 1, bitDepth: 8, data: new Uint8Array(121).fill(7) }
      : bytes[0] === 2 ? { width: 10, height: 10, channels: 4, bitDepth: 16, data: new Uint16Array(400) }
        : { width: 1, height: 1, channels: 3, bitDepth: 8, data: Uint8Array.of(10, 20, 30) };
    const input = await loadTerrainInput({ maps, skin, map, look, types, water: stubWaterSettings(), decode });
    expect(input.heights).toHaveLength(121);
    expect(input.heights[0]).toBe(7);
    expect(input.cells).toHaveLength(400);
    expect(input.slotImages.map((i) => i !== null)).toEqual([true, false, true]);
    expect(Array.from(input.slotImages[0]!.data)).toEqual([10, 20, 30, 255]);
    expect(input.macroImage).toBeNull(); // textures/stubmacro.png is not in the pack
    expect(input.water?.texture).toBeNull();
  });
  it('rejects a cells.png that is not 16-bit RGBA', async () => {
    const { map, look } = stubMapAndLook();
    const maps = new MemoryPackSource({ 'maps/stub/height.png': Uint8Array.of(1), 'maps/stub/cells.png': Uint8Array.of(1) });
    const decode = async (): Promise<RawImage> => ({ width: 2, height: 2, channels: 1, bitDepth: 8, data: new Uint8Array(4) });
    await expect(loadTerrainInput({ maps, skin: new MemoryPackSource(), map, look, types: { schema: 'gen.terrain-types/0', types: [] }, water: null, decode })).rejects.toThrow(RangeError);
  });
});
