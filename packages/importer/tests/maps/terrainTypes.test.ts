import { parseIni } from '@threat-command/formats';
import type { Vfs } from '@threat-command/formats';
import { describe, expect, it } from 'vitest';
import { validateTerrainTypes } from '@threat-command/packs';
import { buildTerrainTypes, classNameOf, findTerrain, parseTerrainDocs, tgaWidth } from '../../src/maps/terrainTypes';

const doc = (text: string, file = 't.ini') => parseIni(text, file);

function fakeVfs(keys: string[]): Vfs {
  const get = (k: string) => (keys.includes(k.toLowerCase()) ? { key: k.toLowerCase(), path: k, archive: 'a.big', size: 1 } : undefined);
  return { archives: [], get, read: async () => new Uint8Array(0), list: () => [], shadowedBy: () => [] } as unknown as Vfs;
}

const DEFAULT = `Terrain DefaultTerrain
  Texture = NoTexture.tga
  BlendEdges = No
  Class = NONE
  RestrictConstruction = No
End
`;

describe('Terrain.ini', () => {
  it('a repeated block overlays the earlier one field by field (last value wins)', () => {
    const { defs } = parseTerrainDocs([doc(DEFAULT), doc(`
Terrain Grass
  Texture = first.tga
  Class = GRASS
  RestrictConstruction = Yes
End
Terrain Grass
  Texture = second.tga
End
`)]);
    const grass = defs.filter((d) => d.name === 'Grass');
    expect(grass).toHaveLength(1);
    expect(grass[0]).toMatchObject({ texture: 'second.tga', classToken: 'GRASS', restrictConstruction: true });
  });

  it('a new terrain starts as a copy of DefaultTerrain', () => {
    const { defs } = parseTerrainDocs([doc(DEFAULT), doc('Terrain Bare\nEnd\n')]);
    expect(defs.find((d) => d.name === 'Bare')).toMatchObject({ texture: 'NoTexture.tga', classToken: 'NONE', blendEdges: false });
  });

  it('a default changed before the block is seen is what the block copies', () => {
    const { defs } = parseTerrainDocs([doc(DEFAULT.replace('Class = NONE', 'Class = DIRT')), doc('Terrain Bare\nEnd\n')]);
    expect(defs.find((d) => d.name === 'Bare')?.classToken).toBe('DIRT');
  });

  it('an unknown class token is a warning', () => {
    const r = parseTerrainDocs([doc('Terrain X\n Class = PURPLE\nEnd\n')]);
    expect(r.diagnostics.map((d) => d.code)).toContain('unknown-terrain-class');
  });

  it('class names are lower camel case of the engine token', () => {
    expect(classNameOf('DESERT_LIVE')).toBe('desertLive');
    expect(classNameOf('EASTERN_EUROPE_2')).toBe('easternEurope2');
    expect(classNameOf('NONE')).toBe('none');
  });

  it('lookup is exact first, then case-insensitive', () => {
    const { defs } = parseTerrainDocs([doc('Terrain AbC\nEnd\nTerrain abc\nEnd\n')]);
    expect(findTerrain(defs, 'abc')?.name).toBe('abc');
    expect(findTerrain(defs, 'ABC')?.name).toBe('AbC');
    expect(findTerrain(defs, 'zzz')).toBeUndefined();
  });

  it('reads a TGA width from its header', () => {
    const h = new Uint8Array(18);
    h[12] = 0x80; h[13] = 0x02; // 640
    expect(tgaWidth(h)).toBe(640);
    expect(tgaWidth(new Uint8Array(4))).toBe(0);
  });
});

describe('terrain types file', () => {
  const text = `${DEFAULT}
Terrain Beta
  Texture = Beta01.tga
  Class = GRASS
  BlendEdges = Yes
End
Terrain Alpha
  Texture = Gone.tga
  Class = ROCK
End
`;

  it('ids are zh.<name>, sorted, with the PNG path, tilesAcross from the width, and null + warning for a missing texture', async () => {
    const { defs } = parseTerrainDocs([doc(text)]);
    const built = await buildTerrainTypes(fakeVfs(['art/terrain/beta01.tga']), defs, async () => 640);
    expect(built.file.types.map((t) => t.id)).toEqual(['zh.Alpha', 'zh.Beta', 'zh.DefaultTerrain']);
    expect(built.file.types[1]).toEqual({ id: 'zh.Beta', texture: 'terrain/beta01.png', tilesAcross: 10, className: 'grass', blendEdges: true, restrictConstruction: false });
    expect(built.file.types[0]).toMatchObject({ id: 'zh.Alpha', texture: null, tilesAcross: 0, className: 'rock' });
    expect(built.diagnostics.filter((d) => d.code === 'missing-terrain-texture')).toHaveLength(2);
    expect([...built.textures]).toEqual([['terrain/beta01.png', 'art/terrain/beta01.tga']]);
    expect(validateTerrainTypes(built.file)).toMatchObject({ ok: true });
  });

  it('caps tilesAcross at 10 and floors width / 64', async () => {
    const { defs } = parseTerrainDocs([doc('Terrain A\n Texture = a.tga\nEnd\n')]);
    expect((await buildTerrainTypes(fakeVfs(['art/terrain/a.tga']), defs, async () => 256)).file.types[0]?.tilesAcross).toBe(4);
    expect((await buildTerrainTypes(fakeVfs(['art/terrain/a.tga']), defs, async () => 1024)).file.types[0]?.tilesAcross).toBe(10);
  });
});
