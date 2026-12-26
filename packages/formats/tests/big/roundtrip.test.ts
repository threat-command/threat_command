import { describe, expect, it } from 'vitest';
import { memorySource } from '../../src/binary/byteSource';
import { readBigEntry, readBigIndex } from '../../src/big/bigReader';
import { writeBig } from '../../src/big/bigWriter';
import { bigBytes } from '../../src/testing/bigFixture';

const text = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

// Port of Forge's bigWriter test. Forge wrote the size big-endian and used '/' names; the game
// (Win32BIGFileSystem::openArchiveFile) reads the size little-endian and stores '\' names.
describe('writeBig / readBigIndex round trip', () => {
  const files = [
    { path: 'manifest.json', data: '{"id":"x"}' },
    { path: 'README.txt', data: 'hello' },
    { path: 'Data\\INI\\changes.ini', data: Uint8Array.from([0, 1, 2, 3, 255]) },
  ];

  it('GEN-A1: names and bytes survive, with backslashes read back as slashes', async () => {
    const bytes = writeBig(files);
    const src = memorySource(bytes);
    const index = await readBigIndex(src);
    expect(index.signature).toBe('BIGF');
    expect(index.entries.map((e) => e.path)).toEqual(['manifest.json', 'README.txt', 'Data/INI/changes.ini']);
    expect(index.entries.map((e) => e.key)).toEqual(['manifest.json', 'readme.txt', 'data/ini/changes.ini']);
    const got = await Promise.all(index.entries.map((e) => readBigEntry(src, e)));
    expect(Array.from(got[0]!)).toEqual(Array.from(text('{"id":"x"}')));
    expect(Array.from(got[1]!)).toEqual(Array.from(text('hello')));
    expect(Array.from(got[2]!)).toEqual([0, 1, 2, 3, 255]);
  });

  it('GEN-A1: header bytes are exactly BIGF, LE total size, BE count and BE first offset', () => {
    const bytes = writeBig(files);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('BIGF');
    // Table: 3 entries of (8 + name + NUL): 13+1, 10+1, 20+1 name bytes.
    const headerSize = 16 + (8 + 14) + (8 + 11) + (8 + 21);
    expect(dv.getUint32(4, true)).toBe(bytes.length); // little-endian
    expect(dv.getUint32(8, false)).toBe(3); // big-endian
    expect(dv.getUint32(12, false)).toBe(headerSize); // big-endian
    expect(bytes.length).toBe(headerSize + 10 + 5 + 5);
    // First table entry: offset == headerSize, size == 10, both big-endian.
    expect(dv.getUint32(16, false)).toBe(headerSize);
    expect(dv.getUint32(20, false)).toBe(10);
    // A little-endian count would read as 0x03000000 and make the reader reject the archive.
    expect(dv.getUint32(8, true)).toBe(0x03000000);
  });

  it('writes BIG4 when asked and the reader reports it', async () => {
    const bytes = writeBig(files, { signature: 'BIG4' });
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('BIG4');
    expect((await readBigIndex(memorySource(bytes))).signature).toBe('BIG4');
  });

  it('round-trips an empty archive and an empty file', async () => {
    const empty = await readBigIndex(memorySource(writeBig([])));
    expect(empty.entries).toHaveLength(0);
    const one = bigBytes({ 'a/empty.txt': '' });
    const idx = await readBigIndex(memorySource(one));
    expect(idx.entries).toHaveLength(1);
    expect(idx.entries[0]!.size).toBe(0);
  });

  it('stores UTF-8 names', async () => {
    const idx = await readBigIndex(memorySource(writeBig([{ path: 'Art/café.w3d', data: 'x' }])));
    expect(idx.entries[0]!.path).toBe('Art/café.w3d');
  });
});
