import { describe, expect, it } from 'vitest';
import { archiveName, findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { big, memoryDirectory } from '../helpers/memoryDirectory';

const text = (b: Uint8Array): string => String.fromCharCode(...b);

function install() {
  const zhTree = {
    'W3DZH.big': big({ 'Art\\W3D\\Shared.W3D': 'zh-shared', 'Art\\W3D\\OnlyZh.W3D': 'zh-only' }),
    'INIZH.big': big({ 'Data\\INI\\Edited.ini': 'edited' }),
    'INIZH.big.stock.bak': big({ 'Data\\INI\\Stock.ini': 'stock' }),
    '!Mod.big': big({ 'Art\\W3D\\Shared.W3D': 'mod' }),
    'Broken.big': Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]),
    'Music.big': big({ 'Data\\Audio\\zh.txt': 'zhmusic' }),
    'readme.txt': 'not an archive',
    ZH_Generals: {
      'W3D.big': big({ 'Art\\W3D\\Shared.W3D': 'base-shared', 'Art\\W3D\\OnlyBase.W3D': 'base-only' }),
      'Music.big': big({ 'Data\\Audio\\base.txt': 'basemusic' }),
    },
  };
  return memoryDirectory(zhTree, 'Zero Hour');
}

describe('findBaseDirectory', () => {
  it('returns the subdirectory that holds W3D.big', async () => {
    const zh = install();
    const base = await findBaseDirectory(zh);
    expect(base?.name).toBe('ZH_Generals');
  });
  it('returns null when no subdirectory has W3D.big', async () => {
    const zh = memoryDirectory({ other: { 'x.big': big({ 'a.txt': 'a' }) }, 'W3D.big': big({ 'a.txt': 'a' }) });
    expect(await findBaseDirectory(zh)).toBeNull();
  });
});

describe('openGameData', () => {
  it('GEN-A3: ZH archives outrank the base pass; the stock profile ignores the mod; shadowing is reported', async () => {
    const zh = install();
    const base = await findBaseDirectory(zh);
    const gd = await openGameData(zh, base, { profile: 'stock' });
    const archives = gd.vfs.archives;
    expect(archives).toEqual(['INIZH.big.stock.bak', 'Music.big', 'W3DZH.big', 'base:Music.big', 'base:W3D.big']);
    // Broken.big is not a BIG archive: excluded with its reason rather than failing the open.
    expect(gd.plan.excluded.map((e) => [e.file, e.reason.split(':')[0]])).toEqual(
      expect.arrayContaining([['!Mod.big', 'mod-prefix'], ['INIZH.big', 'replaced-by-stock-bak'], ['Broken.big', 'bad-archive']]),
    );
    expect(gd.plan.archives.map((a) => a.file)).not.toContain('Broken.big');

    expect(gd.vfs.get('art/w3d/shared.w3d')?.archive).toBe('W3DZH.big');
    expect(text(await gd.vfs.read('Art/W3D/Shared.w3d'))).toBe('zh-shared');
    expect(gd.vfs.shadowedBy('art/w3d/shared.w3d')).toEqual(['base:W3D.big']);
    expect(text(await gd.vfs.read('art/w3d/onlybase.w3d'))).toBe('base-only');
    expect(gd.vfs.get('data/ini/edited.ini')).toBeUndefined(); // the edited INIZH.big was replaced
    expect(gd.vfs.get('data/ini/stock.ini')?.archive).toBe('INIZH.big.stock.bak');
    expect(gd.language).toBe('English');
  });

  it('GEN-A3: the installed profile lets the mod archive win', async () => {
    const zh = install();
    const gd = await openGameData(zh, await findBaseDirectory(zh), { profile: 'installed', language: 'German' });
    expect(gd.vfs.get('art/w3d/shared.w3d')?.archive).toBe('!Mod.big');
    expect(gd.vfs.shadowedBy('art/w3d/shared.w3d')).toEqual(['W3DZH.big', 'base:W3D.big']);
    expect(gd.vfs.get('data/ini/edited.ini')?.archive).toBe('INIZH.big');
    expect(gd.language).toBe('German');
  });

  it('same-named archives in the two directories stay distinct (base: prefix)', async () => {
    const zh = install();
    const gd = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    expect(text(await gd.vfs.read('data/audio/zh.txt'))).toBe('zhmusic');
    expect(text(await gd.vfs.read('data/audio/base.txt'))).toBe('basemusic');
    expect(gd.vfs.get('data/audio/base.txt')?.archive).toBe('base:Music.big');
    expect(archiveName({ file: 'Music.big', dir: 'base' })).toBe('base:Music.big');
    expect(archiveName({ file: 'Music.big', dir: 'zh' })).toBe('Music.big');
  });

  it('GEN-A2: opening reads only each archive header and table, and only the planned archives', async () => {
    const zh = install();
    const base = await findBaseDirectory(zh);
    await openGameData(zh, base, { profile: 'stock' });
    const opened = [...zh.opened].filter((o) => o.name.endsWith('.big') || o.name.endsWith('.bak'));
    expect(opened.map((o) => o.name).sort()).toEqual(['Broken.big', 'INIZH.big.stock.bak', 'Music.big', 'Music.big', 'W3D.big', 'W3DZH.big'].sort());
    for (const { name, spy } of opened) {
      if (name === 'Broken.big') continue;
      const firstFileOffset = new DataView(await spy.read(0, 16).then((b) => b.buffer as ArrayBuffer)).getUint32(12, false);
      expect(spy.highWater, name).toBeLessThanOrEqual(firstFileOffset);
    }
    expect(opened.length).toBe(6);
  });

  it('works with no base directory (null) and lists nothing from it', async () => {
    const zh = install();
    const gd = await openGameData(zh, null, { profile: 'stock' });
    expect(gd.vfs.archives.some((a) => a.startsWith('base:'))).toBe(false);
    expect(gd.vfs.get('art/w3d/onlybase.w3d')).toBeUndefined();
  });

  it('explicit archives in the given order decide priority', async () => {
    const zh = install();
    const gd = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock', explicitArchives: ['base:W3D.big', 'W3DZH.big'] });
    expect(gd.vfs.archives).toEqual(['base:W3D.big', 'W3DZH.big']);
    expect(text(await gd.vfs.read('art/w3d/shared.w3d'))).toBe('base-shared');
  });
});
