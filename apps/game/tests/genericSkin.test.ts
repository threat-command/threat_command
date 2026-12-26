// The skin pack a 2050 game reads (placeholder2050.ts): the engine-generic pack with the u2050 world pack over it, one terrain list for both, and the look documents and files the look
// subsystems and the FX ask for, reached through the data seams `installGenericLook` registers.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TerrainTypesV0 } from '@threat-command/packs';
import { lookData, setLookDataSource } from '@threat-command/client/look/lookData';
import { fxDataSource, setFxDataSource } from '../src/render/fx/fxData';
import { GenericSkinSource, genericSkinFiles, installGenericLook } from '../src/games/placeholder2050';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
/** What Vite's `?url` gives in a test is a path from the repo root; read it from disk. */
const diskFetch = async (url: string): Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }> => {
  const bytes = readFileSync(join(ROOT, url.replace(/\?.*$/, '').replace(/^\//, '')));
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
};

describe('installGenericLook leaves a registered data source alone, then serves the generic documents', () => {
  it('a data source the opened content registered is kept (the downloaded 2050 content carries its own look)', async () => {
    const own = { skinDoc: async () => ({ own: true }), skinFile: async () => null, mapLook: async () => null };
    setLookDataSource(own);
    const fx = { isOpen: true, skinDoc: async () => ({ own: true }), skinFile: async () => null };
    setFxDataSource(fx);
    installGenericLook(null);
    expect(await lookData.doc('environment')).toEqual({ own: true });
    expect(fxDataSource()).toBe(fx);
    setLookDataSource(null);
    setFxDataSource(null);
  });

  it('with none registered, the look subsystems get the environment, its sky model and textures, and the FX the four fx documents and sprites', async () => {
    installGenericLook(null, diskFetch);
    const env = await lookData.doc<{ skyBox: { model: string }; clouds: { texture: string } }>('environment');
    expect(env?.skyBox.model).toBe('models/generic-sky.glb');
    expect((await lookData.file(env?.skyBox.model as string))?.length).toBeGreaterThan(500);
    expect((await lookData.file(env?.clouds.texture as string))?.length).toBeGreaterThan(500);
    expect(await lookData.file('textures/exscorch01.png')).not.toBeNull();
    expect(await lookData.doc('lod')).toBeNull(); // a document the pack lacks is null, not an error
    expect(await lookData.file('textures/not-there.png')).toBeNull();
    const fx = fxDataSource();
    expect(fx?.isOpen).toBe(true);
    for (const d of ['particles', 'fxLists', 'damageFx', 'objectFx'] as const) expect(await fx?.skinDoc(d), d).not.toBeNull();
    expect(await fx?.skinFile('textures/generic-flash.png')).not.toBeNull();
  });

  it('a map the source holds answers mapLook with its look', async () => {
    const look = { schema: 'gen.map-look/1', id: 'm' };
    installGenericLook({ loadMap: async (id) => { if (id !== 'm') throw new Error('no map'); return { look }; } }, diskFetch);
    expect(await lookData.mapLook('m')).toEqual(look);
    expect(await lookData.mapLook('other')).toBeNull();
  });
});

describe('the merged skin pack', () => {
  const files = genericSkinFiles();
  const skin = new GenericSkinSource(files, diskFetch);

  it('has the files of both packs, with the world pack\'s own terrain list beside the generic one', () => {
    for (const p of ['terrain/grass.png', 'terrain/u2050-grass.png', 'terrain/types.json', 'terrain/types.u2050.json', 'textures/gravel-road.png', 'fx/particles.json', 'models/generic-sky.glb', 'water.json']) expect(files[p], p).toBeDefined();
  });

  it('answers terrain/types.json with both lists, and every type\'s tile is in the pack (a map of either biome finds its types)', async () => {
    const types = JSON.parse(new TextDecoder().decode(await skin.read('terrain/types.json'))) as TerrainTypesV0;
    const ids = types.types.map((t) => t.id);
    expect(ids.filter((i) => i.startsWith('generic.terrain.'))).toHaveLength(4);
    expect(ids.filter((i) => i.startsWith('u2050.terrain.'))).toHaveLength(20);
    expect(new Set(ids).size).toBe(24);
    for (const t of types.types) expect(await skin.has(t.texture as string), t.id).toBe(true);
  });
});
