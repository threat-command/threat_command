// A map in the install's own `Maps/` folder is a player's, not EA's: it joins the VFS as `loose:Maps`, lists as `official: false`, and imports into the maps pack.
import { validateMapIndex } from '@threat-command/packs';
import type { MapIndexV0 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { listMaps } from '../../src/maps/listMaps';
import { MemoryPackWriter } from '../../src/pipeline/packWriter';
import { importPacks } from '../../src/pipeline/importPacks';
import { LOOSE_MAPS_ARCHIVE } from '../../src/source/looseMaps';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { memoryDirectory } from '../helpers/memoryDirectory';
import type { MemoryTree } from '../helpers/memoryDirectory';
import { looseMapBytes, mapsInstallTree, mapsInstallWithLooseMaps } from './mapsInstall';

async function open(tree: MemoryTree) {
  const zh = memoryDirectory(tree, 'Zero Hour');
  return openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
}

describe('loose maps of the install', () => {
  it('an install without a Maps folder lists only the archive map, official', async () => {
    const { maps } = await listMaps((await open(mapsInstallTree())).vfs, null);
    expect(maps.map((m) => [m.id, m.official])).toEqual([['zh.alpha-plain', true]]);
  });

  it('a skirmish map in Maps/ lists as not official, beside the official one; a one-player loose map is left out of the skirmish scope', async () => {
    const data = await open(mapsInstallWithLooseMaps({ 'My Arena': looseMapBytes(1, 2), 'My Solo': looseMapBytes(1) }));
    expect(data.vfs.get('maps/my arena/my arena.map')?.archive).toBe(LOOSE_MAPS_ARCHIVE);
    const { maps } = await listMaps(data.vfs, null);
    expect(maps.map((m) => [m.id, m.official, m.skirmish, m.players])).toEqual([['zh.alpha-plain', true, true, 2], ['zh.my-arena', false, true, 2]]);
    const all = await listMaps(data.vfs, null, { scope: 'all' });
    expect(all.maps.find((m) => m.id === 'zh.my-solo')).toMatchObject({ official: false, skirmish: false });
  });

  it('an archive map of the same name wins over a loose one', async () => {
    const data = await open(mapsInstallWithLooseMaps({ 'Alpha Plain': looseMapBytes(1, 2, 3, 4) }));
    expect(data.vfs.get('maps/alpha plain/alpha plain.map')?.archive).toBe('MapsZH.big');
    const { maps } = await listMaps(data.vfs, null);
    expect(maps).toMatchObject([{ id: 'zh.alpha-plain', official: true, players: 2 }]);
  });

  it('the maps pack indexes it with official false and converts it', async () => {
    const data = await open(mapsInstallWithLooseMaps({ 'My Arena': looseMapBytes(1, 2, 3) }));
    const writer = new MemoryPackWriter();
    const r = await importPacks(data, { writer, profile: 'stock', maps: { scope: 'official' } });
    expect(r.maps!.parseFailures).toBe(0);
    const index = JSON.parse(new TextDecoder().decode(writer.files.get('zh-maps/maps.json'))) as MapIndexV0;
    expect(validateMapIndex(index)).toMatchObject({ ok: true });
    expect(index.maps.map((m) => [m.id, m.official, m.players])).toEqual([['zh.alpha-plain', true, 2], ['zh.my-arena', false, 3]]);
    expect(writer.files.has('zh-maps/maps/my-arena/map.json')).toBe(true);
  });
});
