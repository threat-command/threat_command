import { describe, expect, it } from 'vitest';
import { readBigIndex } from '../../src/big/bigReader';
import { memorySource } from '../../src/binary/byteSource';
import { normalizeVfsPath } from '../../src/vfs/path';
import { VfsNotFoundError, buildVfs, buildVfsFromIndexes } from '../../src/vfs/vfs';
import { bigBytes, bigSource, spySource } from '../../src/testing/bigFixture';

const text = (b: Uint8Array): string => String.fromCharCode(...b);

describe('normalizeVfsPath', () => {
  it('lowercases, converts backslashes, collapses slashes and strips leading ./ and /', () => {
    expect(normalizeVfsPath('Art\\W3D\\X.W3D')).toBe('art/w3d/x.w3d');
    expect(normalizeVfsPath('//Data///INI//Object.ini')).toBe('data/ini/object.ini');
    expect(normalizeVfsPath('./a/b')).toBe('a/b');
    expect(normalizeVfsPath('/./a')).toBe('a');
    expect(normalizeVfsPath('')).toBe('');
  });
});

describe('Vfs priority', () => {
  const build = () =>
    buildVfs([
      { name: 'A.big', source: bigSource({ 'Art\\W3D\\X.W3D': 'a' }) },
      { name: 'B.big', source: bigSource({ 'art/w3d/x.w3d': 'b', 'art/w3d/y.w3d': 'by', 'other/z.txt': 'z' }) },
    ]);

  it('GEN-A3: first archive wins, case and separator insensitive, with shadowedBy', async () => {
    const vfs = await build();
    expect(vfs.archives).toEqual(['A.big', 'B.big']);
    expect(text(await vfs.read('ART/W3D/X.w3d'))).toBe('a');
    expect(vfs.get('ART\\W3D\\X.w3d')?.archive).toBe('A.big');
    expect(vfs.get('art/w3d/x.w3d')?.path).toBe('Art/W3D/X.W3D'); // original case of the winner
    expect(vfs.shadowedBy('art/w3d/x.w3d')).toEqual(['B.big']);
    expect(vfs.shadowedBy('art/w3d/y.w3d')).toEqual([]);
    expect(text(await vfs.read('art/w3d/y.w3d'))).toBe('by');
  });

  it('GEN-A3: list(prefix) returns exactly the matching keys, sorted', async () => {
    const vfs = await build();
    expect(vfs.list('art/w3d/').map((f) => f.key)).toEqual(['art/w3d/x.w3d', 'art/w3d/y.w3d']);
    expect(vfs.list('ART\\W3D\\').map((f) => f.key)).toEqual(['art/w3d/x.w3d', 'art/w3d/y.w3d']);
    expect(vfs.list('').map((f) => f.key)).toEqual(['art/w3d/x.w3d', 'art/w3d/y.w3d', 'other/z.txt']);
    expect(vfs.list('nothing/')).toHaveLength(0);
  });

  it('list is sorted by key regardless of archive order', async () => {
    const vfs = await buildVfs([
      { name: 'one', source: bigSource({ 'd.txt': '1', 'b.txt': '1' }) },
      { name: 'two', source: bigSource({ 'c.txt': '2', 'a.txt': '2' }) },
    ]);
    expect(vfs.list('').map((f) => f.key)).toEqual(['a.txt', 'b.txt', 'c.txt', 'd.txt']);
  });

  it('read of a missing path rejects with VfsNotFoundError carrying the path', async () => {
    const vfs = await build();
    const err = await vfs.read('no/such.file').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VfsNotFoundError);
    expect((err as VfsNotFoundError).path).toBe('no/such.file');
    expect(vfs.get('no/such.file')).toBeUndefined();
  });

  it('three archives: shadowedBy lists every lower-priority holder in priority order', async () => {
    const vfs = await buildVfs([
      { name: 'p1', source: bigSource({ 'f.txt': '1' }) },
      { name: 'p2', source: bigSource({ 'F.TXT': '2' }) },
      { name: 'p3', source: bigSource({ 'f.txt': '3' }) },
    ]);
    expect(vfs.shadowedBy('f.txt')).toEqual(['p2', 'p3']);
    expect(vfs.get('f.txt')?.archive).toBe('p1');
  });

  it('a key repeated inside one archive resolves to its first entry and does not shadow itself', async () => {
    const vfs = await buildVfs([{ name: 'dup', source: bigSource([{ path: 'x.txt', data: 'first' }, { path: 'X.TXT', data: 'second' }]) }]);
    expect(text(await vfs.read('x.txt'))).toBe('first');
    expect(vfs.shadowedBy('x.txt')).toEqual([]);
  });

  it('building reads only headers and tables; reading one file reads only that range', async () => {
    const bytes = bigBytes({ 'big.bin': new Uint8Array(50000), 'small.txt': 'hi' });
    const smallOffset = (await readBigIndex(memorySource(bytes))).entries[1]!.offset;
    const a = spySource(memorySource(bytes));
    const vfs = await buildVfs([{ name: 'a', source: a }]);
    expect(a.bytesRead).toBeLessThan(200); // the 50 KB file was not touched
    expect(a.bytesRead).toBeGreaterThan(16);
    const before = a.reads.length;
    await vfs.read('small.txt');
    expect(a.reads.slice(before)).toEqual([{ offset: smallOffset, length: 2 }]);
  });

  it('buildVfsFromIndexes uses supplied indexes and performs no further reads', async () => {
    const src = spySource(memorySource(bigBytes({ 'k.txt': 'v' })));
    const index = await readBigIndex(src);
    const reads = src.reads.length;
    const vfs = buildVfsFromIndexes([{ name: 'n', source: src, index }]);
    expect(src.reads.length).toBe(reads);
    expect(vfs.get('k.txt')?.size).toBe(1);
  });
});
