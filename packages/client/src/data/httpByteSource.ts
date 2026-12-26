import type { ByteSource } from '@threat-command/formats';

export type FetchFn = (input: string, init?: { method?: string; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

/** `Range` header value for `length` bytes starting at `offset` (inclusive end). */
export function rangeHeader(offset: number, length: number): string {
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1) {
    throw new RangeError(`bad range offset=${offset} length=${length}`);
  }
  return `bytes=${offset}-${offset + length - 1}`;
}

/**
 * A ByteSource over HTTP Range requests. `size` may be passed when known (directory listings
 * carry it); otherwise one HEAD request reads Content-Length. A response that is not a 206
 * with exactly the requested number of bytes is an error: a server that ignores Range would
 * otherwise hand a 185 MB archive to a header read.
 */
export async function httpByteSource(url: string, opts: { fetch?: FetchFn; size?: number } = {}): Promise<ByteSource> {
  const doFetch: FetchFn = opts.fetch ?? ((u, i) => (globalThis as unknown as { fetch: FetchFn }).fetch(u, i));
  let size = opts.size;
  if (size === undefined) {
    const head = await doFetch(url, { method: 'HEAD' });
    if (!head.ok) throw new Error(`HEAD ${url}: HTTP ${head.status}`);
    const raw = head.headers.get('content-length');
    const len = raw === null || raw.trim() === '' ? NaN : Number(raw);
    if (!Number.isInteger(len) || len < 0) throw new Error(`HEAD ${url}: no usable Content-Length`);
    size = len;
  }
  const total = size;
  return {
    size: total,
    async read(offset: number, length: number): Promise<Uint8Array> {
      if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > total) {
        throw new RangeError(`read ${offset}+${length} outside ${url} (size ${total})`);
      }
      if (length === 0) return new Uint8Array(0);
      const res = await doFetch(url, { headers: { Range: rangeHeader(offset, length) } });
      if (res.status !== 206) throw new Error(`GET ${url} Range ${offset}+${length}: expected 206, got ${res.status}`);
      const body = new Uint8Array(await res.arrayBuffer());
      if (body.length !== length) throw new Error(`GET ${url}: short response, wanted ${length} bytes, got ${body.length}`);
      return body;
    },
  };
}
