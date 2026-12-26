import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { bigBytes } from '@threat-command/formats/testing';
import { fsByteSource, fsDirectory, zlibDeflate } from '../../src/node';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { inflateSync } from 'node:zlib';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'gen-fsdir-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('fsByteSource', () => {
  it('reads byte ranges, rejects out-of-bounds reads, and reports the size', async () => {
    await writeFile(join(root, 'f.bin'), Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    const src = await fsByteSource(join(root, 'f.bin'));
    try {
      expect(src.size).toBe(10);
      expect(Array.from(await src.read(3, 4))).toEqual([3, 4, 5, 6]);
      expect(await src.read(10, 0)).toHaveLength(0);
      await expect(src.read(8, 3)).rejects.toThrow(RangeError);
      await expect(src.read(-1, 1)).rejects.toThrow(RangeError);
    } finally {
      await src.close();
    }
  });
});

describe('fsDirectory', () => {
  it('lists files and directories sorted, with sizes, and opens children', async () => {
    await writeFile(join(root, 'b.txt'), 'bb');
    await writeFile(join(root, 'a.big'), 'aaaa');
    await mkdir(join(root, 'sub'));
    await writeFile(join(root, 'sub', 'inner.big'), 'x');
    const dir = fsDirectory(root);
    try {
      expect(await dir.list()).toEqual([
        { name: 'a.big', kind: 'file', size: 4, mtime: Math.floor((await stat(join(root, 'a.big'))).mtimeMs) },
        { name: 'b.txt', kind: 'file', size: 2, mtime: Math.floor((await stat(join(root, 'b.txt'))).mtimeMs) },
        { name: 'sub', kind: 'directory' },
      ]);
      const sub = await dir.openDirectory('sub');
      expect(sub.name).toBe('sub');
      expect((await sub.list()).map((e) => e.name)).toEqual(['inner.big']);
      const file = await dir.openFile('b.txt');
      expect(Array.from(await file.read(0, 2))).toEqual([98, 98]);
    } finally {
      await dir.close();
    }
  });

  it('feeds openGameData end to end from real files on disk (synthetic archives)', async () => {
    await writeFile(join(root, 'W3DZH.big'), bigBytes({ 'Art\\W3D\\Zh.w3d': 'zh' }));
    await mkdir(join(root, 'ZH_Generals'));
    await writeFile(join(root, 'ZH_Generals', 'W3D.big'), bigBytes({ 'Art\\W3D\\Base.w3d': 'base' }));
    const zh = fsDirectory(root);
    try {
      const base = await findBaseDirectory(zh);
      expect(base?.name).toBe('ZH_Generals');
      const gd = await openGameData(zh, base, { profile: 'stock' });
      expect(gd.vfs.archives).toEqual(['W3DZH.big', 'base:W3D.big']);
      expect(String.fromCharCode(...(await gd.vfs.read('art/w3d/base.w3d')))).toBe('base');
    } finally {
      await zh.close();
    }
  });

  it('does not create or modify anything in the directory', async () => {
    await writeFile(join(root, 'x.big'), bigBytes({ 'a.txt': 'a' }));
    const dir = fsDirectory(root);
    const gd = await openGameData(dir, null, { profile: 'installed' });
    await gd.vfs.read('a.txt');
    await dir.close();
    const after = fsDirectory(root);
    expect((await after.list()).map((e) => e.name)).toEqual(['x.big']);
    await after.close();
  });
});

describe('zlibDeflate', () => {
  it('produces a zlib stream that inflates back to the input', () => {
    const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 251);
    const z = zlibDeflate(data);
    expect(z[0]).toBe(0x78); // zlib header
    expect(Array.from(inflateSync(z))).toEqual(Array.from(data));
    expect(z.length).toBeLessThan(data.length);
  });
});
