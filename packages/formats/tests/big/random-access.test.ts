import { describe, expect, it } from 'vitest';
import { memorySource } from '../../src/binary/byteSource';
import { readBigEntry, readBigIndex } from '../../src/big/bigReader';
import { bigBytes, spySource } from '../../src/testing/bigFixture';

function big(): { bytes: Uint8Array; firstFileOffset: number } {
  const bytes = bigBytes({
    'Art\\W3D\\one.w3d': new Uint8Array(5000).fill(1),
    'Art\\W3D\\two.w3d': new Uint8Array(7000).fill(2),
    'Data\\INI\\three.ini': new Uint8Array(3000).fill(3),
  });
  return { bytes, firstFileOffset: new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, false) };
}

describe('random access', () => {
  it('GEN-A2: readBigIndex reads only the header and table, never past firstFileOffset', async () => {
    const { bytes, firstFileOffset } = big();
    const spy = spySource(memorySource(bytes));
    const index = await readBigIndex(spy);
    expect(index.entries).toHaveLength(3);
    expect(spy.reads.length).toBeGreaterThan(0);
    expect(spy.highWater).toBeLessThanOrEqual(firstFileOffset);
    expect(spy.bytesRead).toBeLessThanOrEqual(firstFileOffset);
    expect(firstFileOffset).toBeLessThan(bytes.length / 10); // the data really is far past the table
  });

  it('GEN-A2: readBigEntry reads exactly [offset, offset+size)', async () => {
    const { bytes } = big();
    const src = memorySource(bytes);
    const index = await readBigIndex(src);
    const two = index.entries[1]!;
    const spy = spySource(src);
    const data = await readBigEntry(spy, two);
    expect(spy.reads).toEqual([{ offset: two.offset, length: 7000 }]);
    expect(data).toHaveLength(7000);
    expect(data.every((b) => b === 2)).toBe(true);
  });

  it('a damaged first-file-offset (beyond EOF) falls back to bounded reads and still parses', async () => {
    const { bytes } = big();
    const damaged = bytes.slice();
    new DataView(damaged.buffer).setUint32(12, 0x7fffffff, false);
    const spy = spySource(memorySource(damaged));
    const index = await readBigIndex(spy);
    expect(index.entries.map((e) => e.path)).toEqual(['Art/W3D/one.w3d', 'Art/W3D/two.w3d', 'Data/INI/three.ini']);
    expect(spy.highWater).toBeLessThanOrEqual(damaged.length);
  });
});
