// The team mask is stored as one channel (houseColorApply.ts): the shader reads only `.r` of it, and a 4096 x 4096 RGBA8 mask with its mip chain is 85 MB against 21 MB as R8, one per
// team-painted part in a match. A mask whose width is not a multiple of 4 would need row padding and stays RGBA.
import { Constants, NullEngine, PBRMaterial, RawTexture, Scene } from '@babylonjs/core';
import { encodePngRaw } from '@threat-command/formats';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HouseColorizer, redChannel } from '../src/render/houseColorApply';

const MASK = 'textures/unit_hull_team.png';
const maskPng = (side: number): Uint8Array => {
  const data = new Uint8Array(side * side);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37) & 0xff;
  return encodePngRaw({ width: side, height: side, channels: 1, bitDepth: 8, data });
};

describe('team mask storage', () => {
  let engine: NullEngine;
  let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  const colorizer = (side: number): HouseColorizer => new HouseColorizer(scene, { pathOf: () => 'models/unit.glb#base', read: async () => maskPng(side) });
  const material = (): PBRMaterial => {
    const m = new PBRMaterial('hull', scene);
    m.albedoTexture = new RawTexture(new Uint8Array(8 * 8 * 4), 8, 8, Constants.TEXTUREFORMAT_RGBA, scene); // as wide as the masks below, so none is shrunk (houseColorMaskSize.test.ts)
    m.metadata = { gltf: { extras: { gen: { teamColor: 'texture', teamMask: MASK } } } };
    return m;
  };
  const maskOf = (m: PBRMaterial): RawTexture => {
    const p = m.pluginManager?.getPlugin('GenTeamMask') as unknown as { mask: RawTexture } | undefined;
    if (p?.mask === undefined) throw new Error('no mask on the material');
    return p.mask;
  };

  it('stores a mask whose width is a multiple of 4 as one channel', async () => {
    const m = material();
    await colorizer(8).apply(m, 'texture', 0x3050ff);
    const internal = maskOf(m).getInternalTexture();
    expect(internal?.format).toBe(Constants.TEXTUREFORMAT_RED);
    expect(internal?.type).toBe(Constants.TEXTURETYPE_UNSIGNED_BYTE); // one byte a texel: `CreateRTexture` alone makes a 32-bit float, which is as big as the RGBA8 it replaces
    expect(internal?.width).toBe(8);
  });

  it('keeps the texels: the red channel of the RGBA the PNG decodes to', async () => {
    const rgba = new Uint8Array(16);
    for (let i = 0; i < 4; i++) { rgba[i * 4] = 10 + i; rgba[i * 4 + 1] = 200; rgba[i * 4 + 2] = 99; rgba[i * 4 + 3] = 255; }
    expect([...redChannel(rgba)]).toEqual([10, 11, 12, 13]);
  });

  it('does not keep the mask whole in memory once it is uploaded', async () => {
    const m = material();
    await colorizer(8).apply(m, 'texture', 0x3050ff);
    await vi.waitFor(() => expect((maskOf(m).getInternalTexture() as unknown as { _bufferView: unknown })._bufferView).toBeNull());
  });

  it('keeps RGBA for a width that needs row padding', async () => {
    const m = material();
    await colorizer(6).apply(m, 'texture', 0x3050ff);
    expect(maskOf(m).getInternalTexture()?.format).toBe(Constants.TEXTUREFORMAT_RGBA);
  });
});
