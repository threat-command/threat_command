import { describe, expect, it } from 'vitest';
import { compareNoCase, planLoadOrder } from '../../src/source/loadOrder';

const ZH = ['W3DZH.big', '!Hotkeys.big', '990_Decals.big', 'INIZH.big', 'INIZH.big.stock.bak', 'gensecZH.big', 'WindowZH.big.bak', 'EnglishZH.big', 'readme.txt'];
const BASE = ['W3D.big', 'INI.big'];

const names = (p: ReturnType<typeof planLoadOrder>): string[] => p.archives.map((a) => `${a.dir}:${a.file}`);

describe('compareNoCase', () => {
  it('lowercases before comparing', () => {
    expect(compareNoCase('gensecZH.big', 'INIZH.big')).toBeLessThan(0);
    expect(compareNoCase('B', 'a')).toBeGreaterThan(0);
    expect(compareNoCase('Same.big', 'same.BIG')).toBe(0);
  });
});

describe('planLoadOrder', () => {
  it('GEN-A3 stock: INIZH is substituted, mod-prefixed archives and .bak files are dropped, order is case-insensitive', () => {
    const plan = planLoadOrder(ZH, BASE, { profile: 'stock' });
    expect(names(plan)).toEqual([
      'zh:EnglishZH.big',
      'zh:gensecZH.big', // a case-sensitive sort would put it after INIZH (lowercase g sorts after uppercase I)
      'zh:INIZH.big.stock.bak',
      'zh:W3DZH.big',
      'zh:WindowZH.big.bak', // L-D5: the allow-listed window archive comes from its .bak (here the live WindowZH.big is absent)
      'base:INI.big',
      'base:W3D.big',
    ]);
    const ini = plan.archives.find((a) => a.file === 'INIZH.big.stock.bak')!;
    expect(ini.sortName).toBe('INIZH.big');
    expect(ini.substitutedFor).toBe('INIZH.big');
    expect(plan.archives.filter((a) => a.substitutedFor !== undefined)).toHaveLength(1);
  });

  it('L-D5 stock: the hotkey-modded WindowZH.big is replaced by WindowZH.big.bak at its own sort position', () => {
    const plan = planLoadOrder(['WindowZH.big', 'WindowZH.big.bak', 'EnglishZH.big'], [], { profile: 'stock' });
    expect(names(plan)).toEqual(['zh:EnglishZH.big', 'zh:WindowZH.big.bak']);
    const w = plan.archives.find((a) => a.file === 'WindowZH.big.bak')!;
    expect(w.sortName).toBe('WindowZH.big');
    expect(w.substitutedFor).toBe('WindowZH.big');
    expect(plan.excluded).toEqual([{ file: 'WindowZH.big', dir: 'zh', reason: 'replaced-by-bak:WindowZH.big.bak' }]);
  });

  it('L-D5 stock: PatchWindow.big.bak has no live archive and is added at the sort position of PatchWindow.big', () => {
    const plan = planLoadOrder(['PatchZH.big', 'PatchWindow.big.bak', 'PatchINI.big', 'WindowZH.big.bak'], [], { profile: 'stock' });
    expect(names(plan)).toEqual(['zh:PatchINI.big', 'zh:PatchWindow.big.bak', 'zh:PatchZH.big', 'zh:WindowZH.big.bak']);
    const p = plan.archives.find((a) => a.file === 'PatchWindow.big.bak')!;
    expect(p.sortName).toBe('PatchWindow.big');
    expect(p.addedFromBak).toBe(true);
    expect(p.substitutedFor).toBeUndefined();
  });

  it('L-D5: only the allow-list reads a plain .bak; a stray X.big.bak stays ignored, and installed never substitutes', () => {
    const stock = planLoadOrder(['Other.big', 'Other.big.bak', 'Orphan.big.bak'], [], { profile: 'stock' });
    expect(names(stock)).toEqual(['zh:Other.big']);
    const installed = planLoadOrder(['WindowZH.big', 'WindowZH.big.bak', 'PatchWindow.big.bak'], [], { profile: 'installed' });
    expect(names(installed)).toEqual(['zh:WindowZH.big']);
  });

  it('L-D5: a .stock.bak outranks a plain .bak for the same archive', () => {
    const plan = planLoadOrder(['WindowZH.big', 'WindowZH.big.bak', 'WindowZH.big.stock.bak'], [], { profile: 'stock' });
    expect(names(plan)).toEqual(['zh:WindowZH.big.stock.bak']);
  });

  it('stock records why each archive was left out', () => {
    const plan = planLoadOrder(ZH, BASE, { profile: 'stock' });
    expect(plan.excluded).toEqual([
      { file: '!Hotkeys.big', dir: 'zh', reason: 'mod-prefix' },
      { file: '990_Decals.big', dir: 'zh', reason: 'mod-prefix' },
      { file: 'INIZH.big', dir: 'zh', reason: 'replaced-by-stock-bak:INIZH.big.stock.bak' },
    ]);
  });

  it('installed: every *.big in load order, mods first, no substitution', () => {
    const plan = planLoadOrder(ZH, BASE, { profile: 'installed' });
    expect(names(plan)).toEqual([
      'zh:!Hotkeys.big',
      'zh:990_Decals.big',
      'zh:EnglishZH.big',
      'zh:gensecZH.big',
      'zh:INIZH.big',
      'zh:W3DZH.big',
      'base:INI.big',
      'base:W3D.big',
    ]);
    expect(plan.excluded).toEqual([]);
    expect(plan.archives.every((a) => a.substitutedFor === undefined)).toBe(true);
  });

  it('the ZH pass always precedes the base pass, even when a base name sorts earlier', () => {
    const plan = planLoadOrder(['ZZZ.big'], ['AAA.big'], { profile: 'installed' });
    expect(names(plan)).toEqual(['zh:ZZZ.big', 'base:AAA.big']);
  });

  it('Music.big sorts before MusicZH.big ("." precedes "z")', () => {
    const plan = planLoadOrder(['MusicZH.big', 'Music.big'], [], { profile: 'stock' });
    expect(names(plan)).toEqual(['zh:Music.big', 'zh:MusicZH.big']);
  });

  it('matches extensions and stock.bak names case-insensitively', () => {
    const plan = planLoadOrder(['A.BIG', 'a.big.STOCK.BAK', 'B.Big'], [], { profile: 'stock' });
    expect(names(plan)).toEqual(['zh:a.big.STOCK.BAK', 'zh:B.Big']);
  });

  it('a .stock.bak with no matching .big is ignored, not loaded', () => {
    const plan = planLoadOrder(['Orphan.big.stock.bak', 'X.big'], [], { profile: 'stock' });
    expect(names(plan)).toEqual(['zh:X.big']);
  });

  it('explicitArchives replaces the profile rules: the given order, base: prefix, mod archives allowed', () => {
    // Deliberately NOT in sorted order: the list as given is the priority order.
    const plan = planLoadOrder(ZH, BASE, { profile: 'stock', explicitArchives: ['w3dzh.BIG', 'base:W3D.big', '!Hotkeys.big'] });
    expect(names(plan)).toEqual(['zh:W3DZH.big', 'base:W3D.big', 'zh:!Hotkeys.big']);
    expect(plan.excluded).toEqual([]);
  });

  it('explicitArchives with an unknown name is an error naming it', () => {
    expect(() => planLoadOrder(ZH, BASE, { profile: 'stock', explicitArchives: ['Nope.big'] })).toThrow(/Nope\.big/);
    expect(() => planLoadOrder(ZH, BASE, { profile: 'stock', explicitArchives: ['base:W3DZH.big'] })).toThrow(/base/);
  });

  it('with no base directory the plan holds only ZH archives', () => {
    const plan = planLoadOrder(ZH, [], { profile: 'installed' });
    expect(plan.archives.every((a) => a.dir === 'zh')).toBe(true);
    expect(plan.archives.length).toBe(6);
  });
});
