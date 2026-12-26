// A team-paint mask is stored no larger than the albedo it paints, and its decoded RGBA is not kept (houseColorApply.ts). Measured in the 2050 game (XL map, 8 players, 4 minutes):
// 13 masks at 4096 x 4096 held 784 MB of decoded RGBA in the colorizer plus 208 MB of red copies in the textures, and 22 MB each on the GPU; solar.io's 2026-10-25 reports ran a 3.8 GB heap.
import { Constants, NullEngine, PBRMaterial, RawTexture, Scene } from '@babylonjs/core';
import { encodePngRaw } from '@threat-command/formats';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HouseColorizer, MASK_MAX_SIZE, halveChannel, maskStoredSize, redOfRaw } from '../src/render/houseColorApply';

describe('maskStoredSize', () => {
  it('halves a mask while it is wider than its albedo', () => {
    expect(maskStoredSize(4096, 4096, 512)).toEqual({ width: 512, height: 512 });
    expect(maskStoredSize(4096, 4096, 1024)).toEqual({ width: 1024, height: 1024 });
    expect(maskStoredSize(4096, 2048, 512)).toEqual({ width: 512, height: 256 });
  });
  it('keeps a mask that is no wider than its albedo, or wider than it with the albedo larger', () => {
    expect(maskStoredSize(1024, 1024, 1024)).toEqual({ width: 1024, height: 1024 });
    expect(maskStoredSize(512, 512, 4096)).toEqual({ width: 512, height: 512 });
  });
  it('stores a 4096 mask at 1024 whatever the albedo (2048 game albedo, 4096 close-up albedo), not 2048', () => {
    expect(maskStoredSize(4096, 4096, 2048)).toEqual({ width: 1024, height: 1024 });
    expect(maskStoredSize(4096, 4096, 4096)).toEqual({ width: 1024, height: 1024 });
    expect(maskStoredSize(2048, 2048, 2048)).toEqual({ width: 1024, height: 1024 });
  });
  it('caps at MASK_MAX_SIZE when the albedo is not loaded yet', () => {
    expect(MASK_MAX_SIZE).toBe(1024);
    expect(maskStoredSize(4096, 4096, null)).toEqual({ width: 1024, height: 1024 });
    expect(maskStoredSize(4096, 4096, 0)).toEqual({ width: 1024, height: 1024 });
  });
  it('stops where halving would leave a width that is not a multiple of 4 or an odd height', () => {
    expect(maskStoredSize(12, 12, 2)).toEqual({ width: 12, height: 12 });
    expect(maskStoredSize(16, 16, 2)).toEqual({ width: 4, height: 4 });
    expect(maskStoredSize(24, 24, 2)).toEqual({ width: 12, height: 12 });
    expect(maskStoredSize(16, 15, 2)).toEqual({ width: 16, height: 15 });
  });
});

describe('redOfRaw', () => {
  it('is the red channel of a grey, grey+alpha, RGB or RGBA image, as the RGBA expansion would give it', () => {
    expect([...redOfRaw({ width: 2, height: 1, channels: 1, bitDepth: 8, data: Uint8Array.of(9, 8) })]).toEqual([9, 8]);
    expect([...redOfRaw({ width: 2, height: 1, channels: 2, bitDepth: 8, data: Uint8Array.of(9, 255, 8, 0) })]).toEqual([9, 8]);
    expect([...redOfRaw({ width: 2, height: 1, channels: 3, bitDepth: 8, data: Uint8Array.of(1, 2, 3, 4, 5, 6) })]).toEqual([1, 4]);
    expect([...redOfRaw({ width: 2, height: 1, channels: 4, bitDepth: 8, data: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8) })]).toEqual([1, 5]);
  });
  it('hands a one-channel image back without a copy, and rejects 16-bit', () => {
    const data = Uint8Array.of(1, 2, 3, 4);
    expect(redOfRaw({ width: 2, height: 2, channels: 1, bitDepth: 8, data })).toBe(data);
    expect(() => redOfRaw({ width: 1, height: 1, channels: 1, bitDepth: 16, data: Uint16Array.of(1) })).toThrow(RangeError);
  });
});

describe('halveChannel', () => {
  it('is the mean of each 2 x 2 block, rounded', () => {
    const src = Uint8Array.from([0, 10, 100, 101, 20, 30, 102, 103, 255, 255, 1, 2, 255, 255, 3, 3]);
    expect([...halveChannel(src, 4, 4)]).toEqual([15, 102, 255, 2]);
  });
});

describe('the colorizer and a 4096-class mask', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const side = 16;
  const png = (): Uint8Array => {
    const data = new Uint8Array(side * side);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) data[y * side + x] = x < side / 2 ? 200 : 40; // left half painted
    return encodePngRaw({ width: side, height: side, channels: 1, bitDepth: 8, data });
  };
  const material = (albedoSide: number): PBRMaterial => {
    const m = new PBRMaterial('hull', scene);
    m.albedoTexture = new RawTexture(new Uint8Array(albedoSide * albedoSide * 4), albedoSide, albedoSide, Constants.TEXTUREFORMAT_RGBA, scene);
    m.metadata = { gltf: { extras: { gen: { teamColor: 'texture', teamMask: 'textures/hull_team.png' } } } };
    return m;
  };
  const maskOf = (m: PBRMaterial): RawTexture => (m.pluginManager?.getPlugin('GenTeamMask') as unknown as { mask: RawTexture }).mask;

  it('stores the mask at the albedo\'s width, keeping its picture', async () => {
    const c = new HouseColorizer(scene, { pathOf: () => null, read: async () => png() });
    const m = material(8);
    await c.apply(m, 'texture', 0x3050ff);
    const t = maskOf(m).getInternalTexture();
    expect(t?.width).toBe(8);
    expect(t?.height).toBe(8);
    const bytes = (t as unknown as { _bufferView: Uint8Array }).
      _bufferView;
    expect(bytes.byteLength).toBe(64); // one byte a texel at 8 x 8, not 16 x 16
    expect([bytes[0], bytes[7]]).toEqual([200, 40]); // left painted, right not
  });

  it('keeps the mask at its own size when the albedo is as wide', async () => {
    const c = new HouseColorizer(scene, { pathOf: () => null, read: async () => png() });
    const m = material(16);
    await c.apply(m, 'texture', 0x3050ff);
    expect(maskOf(m).getInternalTexture()?.width).toBe(16);
  });

  it('does not keep the decoded RGBA of a mask (64 MB at 4096) after the texture is made', async () => {
    const c = new HouseColorizer(scene, { pathOf: () => null, read: async () => png() });
    await c.apply(material(8), 'texture', 0x3050ff);
    expect((c as unknown as { decoded: Map<string, unknown> }).decoded.size).toBe(0);
    expect((c as unknown as { masks: Map<string, unknown> }).masks.size).toBe(1);
  });
});
