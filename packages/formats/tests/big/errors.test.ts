import { describe, expect, it } from 'vitest';
import { memorySource } from '../../src/binary/byteSource';
import { BigFormatError, readBigIndex } from '../../src/big/bigReader';
import { bigBytes } from '../../src/testing/bigFixture';

const good = (): Uint8Array => bigBytes({ 'a.txt': 'aaaa', 'b.txt': 'bbbb' });

describe('readBigIndex errors', () => {
  it('rejects a bad signature, naming it', async () => {
    const b = good();
    b.set([0x5a, 0x49, 0x50, 0x21], 0);
    await expect(readBigIndex(memorySource(b))).rejects.toThrow(BigFormatError);
    await expect(readBigIndex(memorySource(b))).rejects.toThrow(/signature "ZIP!"/);
  });

  it('rejects a file too small to hold a header', async () => {
    await expect(readBigIndex(memorySource(Uint8Array.from([66, 73, 71, 70])))).rejects.toThrow(/not a BIG archive/);
  });

  it('rejects an entry count larger than the table can hold', async () => {
    const b = good();
    new DataView(b.buffer).setUint32(8, 50, false); // claims 50 entries, table has 2
    const err = await readBigIndex(memorySource(b)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BigFormatError);
    expect((err as Error).message).toMatch(/table truncated|cannot fit/);
  });

  it('rejects an entry whose data lies past EOF', async () => {
    const b = good();
    const dv = new DataView(b.buffer);
    dv.setUint32(20, 9999, false); // first entry size
    const err = await readBigIndex(memorySource(b)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BigFormatError);
    expect((err as Error).message).toMatch(/a\.txt.*past end of file/);
  });

  it('rejects a name with no NUL terminator', async () => {
    const b = good();
    const table = new DataView(b.buffer).getUint32(12, false);
    b.fill(0x41, 16, table); // overwrite the whole table with letters
    new DataView(b.buffer).setUint32(8, 1, false);
    await expect(readBigIndex(memorySource(b))).rejects.toThrow(BigFormatError);
  });

  it('turns a short source into BigFormatError, not a bare RangeError', async () => {
    const b = good();
    await expect(readBigIndex(memorySource(b.subarray(0, 20)))).rejects.toThrow(BigFormatError);
  });
});
