import { parseIni } from '@threat-command/formats';
import type { Vfs } from '@threat-command/formats';
import { describe, expect, it } from 'vitest';
import { validateWaterSettings } from '@threat-command/packs';
import { buildWater, parseColor, parseMapIni } from '../../src/maps/water';

const vfsWith = (keys: string[]): Vfs => {
  const get = (k: string) => (keys.includes(k.toLowerCase()) ? { key: k.toLowerCase(), path: k, archive: 'a.big', size: 1 } : undefined);
  return { archives: [], get, read: async () => new Uint8Array(0), list: () => [], shadowedBy: () => [] } as unknown as Vfs;
};

const set = (name: string, base: number) => `
WaterSet ${name}
  SkyTexture = Sky${name}.tga
  WaterTexture = Wat.tga
  Vertex00Color = R:${base} G:0 B:0
  Vertex10Color = R:0 G:${base} B:0
  Vertex01Color = R:0 G:0 B:${base}
  Vertex11Color = R:255 G:255 B:255 A:255
  DiffuseColor = R:51 G:102 B:153 A:204
  TransparentDiffuseColor = R:0 G:0 B:0 A:128
  UScrollPerMS = 0.002
  VScrollPerMS = 0.5
  SkyTexelsPerUnit = 0.8
  WaterRepeatCount = 32
End
`;
const INI = `${['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'].map((n, i) => set(n, 51 * (i + 1))).join('')}
WaterTransparency
  TransparentWaterMinOpacity = 1.0 ;comment
  TransparentWaterDepth = 3.0
  StandingWaterColor = R:255 G:255 B:255
  StandingWaterTexture = TWWater01.tga
  AdditiveBlending = no
  RadarWaterColor = R:140 G:140 B:255
End
`;

describe('Water.ini', () => {
  it('colours are 0..1 floats written as shortest float32 decimals; a missing alpha is 1', () => {
    expect(parseColor(['R:51', 'G:102', 'B:153', 'A:204'], true)).toEqual([0.2, 0.4, 0.6, 0.8]);
    expect(parseColor(['R:255', 'G:0', 'B:255'], true)).toEqual([1, 0, 1, 1]);
    expect(parseColor(['R:255', 'G:0', 'B:255'], false)).toEqual([1, 0, 1]);
    expect(parseColor(['nonsense'], false)).toBeNull();
  });

  it('builds all four sets with the vertex colours in INI order and the standing-water transparency', () => {
    const vfs = vfsWith(['art/textures/skymorning.tga', 'art/textures/skynight.tga', 'art/textures/wat.tga', 'art/textures/twwater01.tga']);
    const w = buildWater(parseIni(INI, 'water.ini'), vfs, 'English');
    expect(validateWaterSettings(w.file)).toMatchObject({ ok: true });
    expect(w.file.sets.morning.vertexColors).toEqual([[0.2, 0, 0, 1], [0, 0.2, 0, 1], [0, 0, 0.2, 1], [1, 1, 1, 1]]);
    expect(w.file.sets.night.vertexColors[0]).toEqual([0.8, 0, 0, 1]);
    expect(w.file.sets.morning).toMatchObject({ skyTexture: 'textures/skymorning.png', waterTexture: 'textures/wat.png', diffuse: [0.2, 0.4, 0.6, 0.8], scrollPerMs: [0.002, 0.5], skyTexelsPerUnit: 0.8, repeatCount: 32 });
    expect(w.file.sets.afternoon.skyTexture).toBeNull(); // SkyAFTERNOON.tga is not in the data
    expect(w.file.transparency).toEqual({ minOpacity: 1, transparentDepth: 3, standingColor: [1, 1, 1], standingTexture: 'textures/twwater01.png', additive: false, radarColor: [0.54901963, 0.54901963, 1] });
    expect(w.textureNames).toEqual(['SkyMORNING.tga', 'Wat.tga', 'SkyNIGHT.tga', 'TWWater01.tga']);
    expect(w.diagnostics.filter((d) => d.code === 'missing-water-texture')).toHaveLength(2);
  });

  it('a missing Water.ini is reported and gives zeroed settings that still validate', () => {
    const w = buildWater(undefined, vfsWith([]), 'English');
    expect(w.diagnostics.map((d) => d.code)).toContain('missing-water-ini');
    expect(validateWaterSettings(w.file)).toMatchObject({ ok: true });
  });
});

describe('map.ini', () => {
  it('overrides only the WaterTransparency fields it sets and counts the other blocks', () => {
    const o = parseMapIni(parseIni('WaterTransparency\n  TransparentWaterMinOpacity = 0.6\n  TransparentWaterDepth = 8.0\nEnd\nDrawGroupInfo\nEnd\nDrawGroupInfo\nEnd\n', 'map.ini'));
    expect(o).toEqual({ minOpacity: 0.6, transparentDepth: 8, color: null, textureName: null, additive: null, weather: null, ignored: { drawgroupinfo: 2 } });
  });
  it('can override colour, texture and blending', () => {
    const o = parseMapIni(parseIni('WaterTransparency\n  StandingWaterColor = R:0 G:255 B:0\n  StandingWaterTexture = X.tga\n  AdditiveBlending = yes\nEnd\n', 'map.ini'));
    expect(o).toMatchObject({ minOpacity: null, color: [0, 1, 0], textureName: 'X.tga', additive: true });
  });
  it('no map.ini overrides nothing', () => {
    expect(parseMapIni(undefined)).toEqual({ minOpacity: null, transparentDepth: null, color: null, textureName: null, additive: null, weather: null, ignored: {} });
  });
});
