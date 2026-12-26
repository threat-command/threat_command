// Real-data smoke tests for archives, load order and shadowing (plan section 7.4). Local only.
// Reads solar.io's Zero Hour install READ ONLY; nothing from it is written, copied or committed.
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { spySource } from '@threat-command/formats/testing';
import type { SpySource } from '@threat-command/formats/testing';
import type { DataDirectory, GameData } from '../../src/contracts';
import { fsByteSource, fsDirectory } from '../../src/node';
import type { FsDirectory } from '../../src/node';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { BASE, ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

/** Wraps a DataDirectory so every opened file is a spy. */
function counting(dir: DataDirectory, tag: 'zh' | 'base', log: Array<{ tag: 'zh' | 'base'; name: string; spy: SpySource }>): DataDirectory {
  return {
    name: dir.name,
    list: () => dir.list(),
    async openFile(name) {
      const spy = spySource(await dir.openFile(name));
      log.push({ tag, name, spy });
      return spy;
    },
    async openDirectory(name) {
      return counting(await dir.openDirectory(name), tag, log);
    },
  };
}

const STOCK_ZH = [
  'AudioEnglishZH.big', 'AudioZH.big', 'EnglishZH.big', 'gensecZH.big', 'INIZH.big.stock.bak', 'MapsZH.big', 'Music.big', 'MusicZH.big',
  'PatchData.big', 'PatchINI.big', 'PatchWindow.big.bak', 'PatchZH.big', 'ShadersZH.big', 'SpeechEnglishZH.big', 'SpeechZH.big', 'TerrainZH.big', 'TexturesZH.big',
  'W3DEnglishZH.big', 'W3DZH.big', 'WindowZH.big.bak',
];
const STOCK_BASE = [
  'Audio.big', 'AudioEnglish.big', 'English.big', 'gensec.big', 'INI.big', 'maps.big', 'Music.big', 'Patch.big', 'shaders.big', 'Speech.big',
  'SpeechEnglish.big', 'Terrain.big', 'Textures.big', 'W3D.big', 'Window.big',
];

describeReal('real data: archives and load order', () => {
  let zh: FsDirectory;
  let base: FsDirectory;
  let stock: GameData;
  let installed: GameData;
  const opened: Array<{ tag: 'zh' | 'base'; name: string; spy: SpySource }> = [];

  beforeAll(async () => {
    zh = fsDirectory(ZH!);
    base = fsDirectory(BASE!);
    stock = await openGameData(counting(zh, 'zh', opened), counting(base, 'base', opened), { profile: 'stock' });
    installed = await openGameData(zh, base, { profile: 'installed' });
  });
  afterAll(async () => {
    await zh?.close();
    await base?.close();
  });

  it('GEN-A3: the stock plan equals plan section 5.1, in order', () => {
    expect(stock.plan.archives.filter((a) => a.dir === 'zh').map((a) => a.file)).toEqual(STOCK_ZH);
    expect(stock.plan.archives.filter((a) => a.dir === 'base').map((a) => a.file)).toEqual(STOCK_BASE);
    expect(stock.plan.archives).toHaveLength(35);
    expect(stock.plan.archives.filter((a) => a.substitutedFor !== undefined).map((a) => [a.file, a.substitutedFor])).toEqual([['INIZH.big.stock.bak', 'INIZH.big'], ['WindowZH.big.bak', 'WindowZH.big']]);
    expect(stock.plan.archives.filter((a) => a.addedFromBak === true).map((a) => a.file)).toEqual(['PatchWindow.big.bak']);
    // Nothing failed to open: the only exclusions are the four mod archives and the replaced INIZH.big and WindowZH.big.
    expect(stock.plan.excluded.map((e) => [e.file, e.reason.split(':')[0]]).sort()).toEqual(
      [
        ['!HotkeysLeikezeIndicatorsZH.big', 'mod-prefix'],
        ['!HotkeysLeikezeZH.big', 'mod-prefix'],
        ['310_ExpandedLANLobbyMenu.big', 'mod-prefix'],
        ['990_DecalsZH.big', 'mod-prefix'],
        ['INIZH.big', 'replaced-by-stock-bak'],
        ['WindowZH.big', 'replaced-by-bak'],
      ].sort(),
    );
  });

  it('L-D5: the stock profile reads the window files from the .bak archives, the installed profile from the hotkey-modded WindowZH.big', () => {
    // mainmenu.wnd: PatchWindow.big.bak outranks WindowZH.big.bak (P sorts before W); every other menu and ControlBar.wnd come from WindowZH.big.bak.
    expect(stock.vfs.get('window/menus/mainmenu.wnd')?.archive).toBe('PatchWindow.big.bak');
    expect(stock.vfs.shadowedBy('window/menus/mainmenu.wnd')).toContain('WindowZH.big.bak');
    expect(stock.vfs.get('window/menus/skirmishgameoptionsmenu.wnd')?.archive).toBe('WindowZH.big.bak');
    expect(stock.vfs.get('window/controlbar.wnd')?.archive).toBe('WindowZH.big.bak');
    expect(installed.vfs.get('window/menus/mainmenu.wnd')?.archive).toBe('WindowZH.big');
    expect(installed.vfs.get('window/controlbar.wnd')?.archive).toBe('WindowZH.big');
  });

  it('the installed profile puts the mod archives first and uses the edited INIZH.big', () => {
    const zhFiles = installed.plan.archives.filter((a) => a.dir === 'zh').map((a) => a.file);
    expect(zhFiles.slice(0, 4)).toEqual(['!HotkeysLeikezeIndicatorsZH.big', '!HotkeysLeikezeZH.big', '310_ExpandedLANLobbyMenu.big', '990_DecalsZH.big']);
    expect(zhFiles).toContain('INIZH.big');
    expect(zhFiles).not.toContain('INIZH.big.stock.bak');
    expect(installed.plan.excluded).toEqual([]);
  });

  it('GEN-A3: art/w3d/avleopard.w3d comes only from the base W3D.big', () => {
    for (const gd of [stock, installed]) {
      expect(gd.vfs.get('art/w3d/avleopard.w3d')?.archive).toBe('base:W3D.big');
      expect(gd.vfs.shadowedBy('art/w3d/avleopard.w3d')).toEqual([]);
    }
  });

  it('GEN-A3: art/w3d/avavnger.w3d comes from PatchZH.big and shadows W3DZH.big', () => {
    expect(stock.vfs.get('art/w3d/avavnger.w3d')?.archive).toBe('PatchZH.big');
    expect(stock.vfs.shadowedBy('art/w3d/avavnger.w3d')).toContain('W3DZH.big');
  });

  it('GEN-A3: data/english/generals.csf comes from EnglishZH.big (stock) and from the hotkey mod (installed)', () => {
    expect(stock.vfs.get('data/english/generals.csf')?.archive).toBe('EnglishZH.big');
    expect(installed.vfs.get('data/english/generals.csf')?.archive).toBe('!HotkeysLeikezeZH.big');
    expect(installed.vfs.shadowedBy('data/english/generals.csf')).toContain('EnglishZH.big');
  });

  it('INIZH.big.stock.bak supplies the INI under the stock profile', () => {
    expect(stock.vfs.get('data/ini/object/americavehicle.ini')?.archive).toBe('INIZH.big.stock.bak');
    expect(installed.vfs.get('data/ini/object/americavehicle.ini')?.archive).toBe('INIZH.big');
  });

  it('indexes the model and texture archives: counts measured on this install', () => {
    expect(stock.vfs.list('art/w3d/').length).toBe(8897);
    expect(stock.vfs.list('data/english/art/w3d/').length).toBe(7); // W3DEnglishZH.big ships 7 localized models
    expect(stock.vfs.list('art/textures/').length).toBeGreaterThan(6000);
  });

  it('GEN-A2: opening all planned archives read at most sum(firstFileOffset) bytes, never past a table', async () => {
    expect(opened).toHaveLength(35);
    let limit = 0;
    let total = 0;
    for (const { tag, name, spy } of opened) {
      // The header says where the table ends; read it straight from the file, not through the spy.
      const src = await fsByteSource(join(tag === 'zh' ? ZH! : BASE!, name));
      let first: number;
      try {
        first = new DataView((await src.read(0, 16)).buffer).getUint32(12, false);
      } finally {
        await src.close();
      }
      expect(first, name).toBeGreaterThan(0);
      expect(spy.highWater, name).toBeLessThanOrEqual(first);
      limit += first;
      total += spy.bytesRead;
    }
    console.log(`archives opened: ${opened.length}, bytes read: ${total}, limit sum(firstFileOffset): ${limit}`);
    expect(total).toBeGreaterThan(opened.length * 16);
    expect(total).toBeLessThanOrEqual(limit);
  });

  it('findBaseDirectory finds the Generals subfolder', async () => {
    if (process.env.GEN_GENERALS_DATA) return; // an explicit base dir was given; the default layout is not in play
    expect((await findBaseDirectory(zh))?.name).toBe('ZH_Generals');
  });
});
