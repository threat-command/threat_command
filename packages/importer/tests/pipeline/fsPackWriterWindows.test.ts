// Windows pass D1: fsPackWriter compared `target.startsWith(base + '/')`, so on Windows (`\` separators) every write was "outside the output directory".
// `packTarget` takes the path module, so these run `path.win32` on any OS.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fsPackWriter, packTarget } from '../../src/node/fsPackWriter';
import { PackWriteError } from '../../src/pipeline/packWriter';

describe('packTarget with Windows paths', () => {
  it('puts a pack file under a drive-letter output directory with backslashes', () => {
    expect(packTarget('C:\\out\\packs', 'v4/data/units.json', win32)).toBe('C:\\out\\packs\\v4\\data\\units.json');
    expect(packTarget('C:\\out\\packs\\', 'a.bin', win32)).toBe('C:\\out\\packs\\a.bin');
    expect(packTarget('\\\\host\\share\\out', 'a/b.bin', win32)).toBe('\\\\host\\share\\out\\a\\b.bin');
  });
  it('refuses a path that leaves the directory', () => {
    expect(() => packTarget('C:\\out\\packs', '../x', win32)).toThrow(PackWriteError);
    expect(() => packTarget('C:\\out\\packs', 'a/../../x', win32)).toThrow(PackWriteError);
  });
  it('refuses the directory itself', () => {
    expect(() => packTarget('C:\\out\\packs', 'a/..', win32)).toThrow(PackWriteError);
  });
  it('a sibling directory that shares a name prefix is outside', () => {
    expect(() => packTarget('C:\\out\\packs', '../packs2/x', win32)).toThrow(PackWriteError);
  });
});

describe('fsPackWriter on this OS', () => {
  it('writes nested files and still refuses an escape', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tc-packwriter-'));
    try {
      const w = fsPackWriter(dir);
      await w.write('a/b/c.bin', Uint8Array.from([1, 2, 3]));
      expect([...readFileSync(join(dir, 'a', 'b', 'c.bin'))]).toEqual([1, 2, 3]);
      await expect(w.write('../escape.bin', new Uint8Array(1))).rejects.toThrow(PackWriteError);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
