import { describe, expect, it } from 'vitest';
import { httpByteSource, rangeHeader, type FetchFn } from '../src/data/httpByteSource';

/** A fake server over `data` that honours Range like the dev plugin does. */
function fakeFetch(data: Uint8Array, opts: { status?: number; shortBy?: number; calls?: Array<{ method?: string; range?: string }> } = {}): FetchFn {
  return async (_url, init) => {
    opts.calls?.push({ method: init?.method, range: init?.headers?.Range });
    const range = /^bytes=(\d+)-(\d+)$/.exec(init?.headers?.Range ?? '');
    const headers = { get: (n: string) => (n.toLowerCase() === 'content-length' ? String(data.length) : null) };
    if (init?.method === 'HEAD') return { ok: true, status: 200, headers, arrayBuffer: async () => new ArrayBuffer(0) };
    if (!range) return { ok: true, status: opts.status ?? 200, headers, arrayBuffer: async () => data.slice().buffer };
    const body = data.slice(Number(range[1]), Number(range[2]) + 1);
    const cut = body.slice(0, body.length - (opts.shortBy ?? 0));
    return { ok: true, status: opts.status ?? 206, headers, arrayBuffer: async () => cut.buffer.slice(cut.byteOffset, cut.byteOffset + cut.byteLength) as ArrayBuffer };
  };
}
const bytes = Uint8Array.from({ length: 100 }, (_, i) => i);

describe('rangeHeader', () => {
  it('uses an inclusive end offset', () => {
    expect(rangeHeader(0, 1)).toBe('bytes=0-0');
    expect(rangeHeader(16, 8)).toBe('bytes=16-23');
    expect(rangeHeader(1_000_000, 4096)).toBe('bytes=1000000-1004095');
  });
  it('rejects empty, negative and fractional ranges', () => {
    expect(() => rangeHeader(0, 0)).toThrow(RangeError);
    expect(() => rangeHeader(-1, 4)).toThrow(RangeError);
    expect(() => rangeHeader(0.5, 4)).toThrow(RangeError);
  });
});

describe('httpByteSource', () => {
  it('reads the size from HEAD when not given, then reads ranges', async () => {
    const calls: Array<{ method?: string; range?: string }> = [];
    const src = await httpByteSource('http://x/f.big', { fetch: fakeFetch(bytes, { calls }) });
    expect(src.size).toBe(100);
    expect([...(await src.read(10, 4))]).toEqual([10, 11, 12, 13]);
    expect(calls).toEqual([{ method: 'HEAD', range: undefined }, { method: undefined, range: 'bytes=10-13' }]);
  });
  it('skips HEAD when the size is known', async () => {
    const calls: Array<{ method?: string }> = [];
    const src = await httpByteSource('http://x/f', { fetch: fakeFetch(bytes, { calls }), size: 100 });
    await src.read(0, 2);
    expect(calls.map((c) => c.method)).toEqual([undefined]);
  });
  it('rejects a short response', async () => {
    const src = await httpByteSource('http://x/f', { fetch: fakeFetch(bytes, { shortBy: 1 }), size: 100 });
    await expect(src.read(10, 4)).rejects.toThrow(/short response, wanted 4 bytes, got 3/);
  });
  it('rejects a server that ignores Range (200 instead of 206)', async () => {
    const src = await httpByteSource('http://x/f', { fetch: fakeFetch(bytes, { status: 200 }), size: 100 });
    await expect(src.read(0, 4)).rejects.toThrow(/expected 206, got 200/);
  });
  it('rejects reads outside the file without any request', async () => {
    const calls: unknown[] = [];
    const src = await httpByteSource('http://x/f', { fetch: fakeFetch(bytes, { calls }), size: 100 });
    await expect(src.read(98, 4)).rejects.toBeInstanceOf(RangeError);
    await expect(src.read(-1, 1)).rejects.toBeInstanceOf(RangeError);
    expect(calls).toHaveLength(0);
  });
  it('returns an empty array for a zero-length read without a request', async () => {
    const calls: unknown[] = [];
    const src = await httpByteSource('http://x/f', { fetch: fakeFetch(bytes, { calls }), size: 100 });
    expect((await src.read(5, 0)).length).toBe(0);
    expect(calls).toHaveLength(0);
  });
  it('fails when HEAD gives no usable Content-Length', async () => {
    const f: FetchFn = async () => ({ ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) });
    await expect(httpByteSource('http://x/f', { fetch: f })).rejects.toThrow(/Content-Length/);
  });
});
