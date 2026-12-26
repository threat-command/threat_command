import { describe, expect, it } from 'vitest';
import { blobSource, memorySource, type BlobLike } from '../../src/binary/byteSource';

const DATA = Uint8Array.from([10, 11, 12, 13, 14, 15, 16, 17]);

function fakeBlob(bytes: Uint8Array): BlobLike & { slices: Array<[number, number]> } {
  const slices: Array<[number, number]> = [];
  return {
    size: bytes.length,
    slices,
    slice(start, end) {
      slices.push([start, end]);
      return {
        async arrayBuffer() {
          const part = bytes.slice(start, end);
          return part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer;
        },
      };
    },
  };
}

describe.each([
  ['memorySource', () => memorySource(DATA)],
  ['blobSource', () => blobSource(fakeBlob(DATA))],
])('%s', (_name, make) => {
  it('reports size and reads an exact range', async () => {
    const src = make();
    expect(src.size).toBe(8);
    expect(Array.from(await src.read(2, 3))).toEqual([12, 13, 14]);
  });

  it('reads the full range and a zero-length range at the end', async () => {
    const src = make();
    expect(Array.from(await src.read(0, 8))).toEqual(Array.from(DATA));
    expect((await src.read(8, 0)).length).toBe(0);
  });

  it('rejects with RangeError when the range runs past the end', async () => {
    const src = make();
    await expect(src.read(6, 3)).rejects.toBeInstanceOf(RangeError);
    await expect(src.read(9, 0)).rejects.toBeInstanceOf(RangeError);
  });

  it('rejects with RangeError for negative or non-integer arguments', async () => {
    const src = make();
    await expect(src.read(-1, 2)).rejects.toBeInstanceOf(RangeError);
    await expect(src.read(0, -1)).rejects.toBeInstanceOf(RangeError);
    await expect(src.read(0.5, 1)).rejects.toBeInstanceOf(RangeError);
    await expect(src.read(0, Number.NaN)).rejects.toBeInstanceOf(RangeError);
  });
});

describe('memorySource', () => {
  it('returns copies: mutating a result does not change the source', async () => {
    const bytes = Uint8Array.from([1, 2, 3]);
    const src = memorySource(bytes);
    const out = await src.read(0, 3);
    out[0] = 99;
    expect(bytes[0]).toBe(1);
    expect((await src.read(0, 1))[0]).toBe(1);
  });
});

describe('blobSource', () => {
  it('slices exactly [offset, offset+length) and never touches the blob when out of bounds', async () => {
    const blob = fakeBlob(DATA);
    const src = blobSource(blob);
    await src.read(3, 4);
    expect(blob.slices).toEqual([[3, 7]]);
    await expect(src.read(7, 2)).rejects.toBeInstanceOf(RangeError);
    expect(blob.slices).toHaveLength(1);
  });
});
