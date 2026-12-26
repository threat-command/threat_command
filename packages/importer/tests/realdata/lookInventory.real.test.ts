// The look inventory against solar.io's install (Look milestone phase 0, docs/plans/milestone-look.md section 4): the headline totals are pinned, and the committed
// docs/plans/look-inventory.json equals a fresh scan. Local only (reads the install READ ONLY).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { fsByteSource, fsDirectory } from '../../src/node';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { collectLookInventory, diffLookInventory } from '../../src/skin/inventory/look';
import type { LookInventory } from '../../src/skin/inventory/look';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();
void fsByteSource;

describeReal('real data: the look inventory', () => {
  it('the headline totals are those of plan section 4 (1,087 / 431 / 11 / 17 draw module types / 3 shadow types / 80 .wnd / 1,667 windows / 68 tracks)', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const readLoose = async (path: string): Promise<Uint8Array | null> => {
      try { return new Uint8Array(readFileSync(`${ZH}/${path}`)); } catch { return null; }
    };
    const inv = await collectLookInventory({ vfs: data.vfs, readLoose }, { generator: 'test', profile: 'stock' });
    await zh.close();
    expect(inv.headline).toEqual({
      particleSystems: 1087, fxLists: 431, damageFx: 11, drawModuleTypes: 17, shadowTypes: 3, wndFiles: 80, wndWindows: 1667,
      // the plan says 202; a scan of every IMAGE: in the 80 files, NoImage excluded, finds 217 distinct names
      wndImages: 217, musicTracks: 68,
    });
    const get = (section: string, item: string): number => inv.items.find((i) => i.section === section && i.item === item)?.count ?? -1;
    expect(get('draw modules', 'W3DModelDraw')).toBe(2317);
    expect(get('draw modules', 'W3DLaserDraw')).toBe(25);
    expect(get('music', 'skirmish music scripts')).toBe(80);
    expect(get('music', 'script kind MUSIC_SET_TRACK')).toBe(76);
    expect(get('lod', 'StaticGameLOD presets')).toBe(3);
    expect(get('ui', 'ControlBarScheme schemes')).toBe(14);

    // the committed inventory is this scan (so an importer or install change that moves a count fails here and in `threat-command inventory --look --check`)
    const committed = JSON.parse(readFileSync(new URL('../../../../docs/plans/look-inventory.json', import.meta.url), 'utf8')) as LookInventory;
    expect(diffLookInventory(committed, inv)).toEqual([]);
  });
});
