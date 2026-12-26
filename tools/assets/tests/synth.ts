// Synthetic content for the asset tests: a tiny content directory (index.json, c/<sha256>) built in the test, and a local static server with Range support.
// Nothing here is game data: the blobs are short text lines.
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createReadStream } from 'node:fs';
import type { ContentIndexV0 } from '@threat-command/packs';
import { fileURLToPath } from 'node:url';

export const GATE = fileURLToPath(new URL('../../../scripts/release/check-no-ea-data', import.meta.url));

export interface SynthFile {
  /** The pack path, e.g. `anims/a.glb`. */
  path: string;
  /** Text to store. Padded to `pad` bytes when given. */
  text: string;
  pad?: number;
  group: string;
}

export const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** Writes `packs` (pack -> files) as a content directory and returns the index that names it. */
export function writeSyntheticContent(dir: string, packs: Record<string, SynthFile[]>, opts: { version?: string; report?: boolean } = {}): ContentIndexV0 {
  mkdirSync(join(dir, 'c'), { recursive: true });
  const index = { schema: 'gen.content-index/0', game: '2050', version: opts.version ?? '2026.12.01-1', engine: '0.1', packs: {} as Record<string, Record<string, { hash: string; size: number; group: string }>>, groups: {} as Record<string, { kind: 'unit'; bytes: number; files: string[] }>, units: {}, build: { tool: 'synthetic' } };
  for (const [pack, files] of Object.entries(packs)) {
    index.packs[pack] = {};
    for (const f of files) {
      let body = Buffer.from(`${f.text}\n`);
      if (f.pad !== undefined && body.length < f.pad) body = Buffer.concat([body, Buffer.alloc(f.pad - body.length, 0x61)]);
      const hash = sha(body);
      writeFileSync(join(dir, 'c', hash), body);
      index.packs[pack][f.path] = { hash, size: body.length, group: f.group };
      const g = (index.groups[f.group] ??= { kind: 'unit', bytes: 0, files: [] });
      g.bytes += body.length;
      g.files.push(`${pack}:${f.path}`);
    }
  }
  writeFileSync(join(dir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  if (opts.report !== false) writeFileSync(join(dir, 'report.json'), `${JSON.stringify({ version: index.version, synthetic: true })}\n`);
  return index as unknown as ContentIndexV0;
}

export interface StaticServer {
  base: string;
  requests: { method: string; path: string; range: string | undefined }[];
  close(): Promise<void>;
}

/**
 * Serves `dir` over http on 127.0.0.1 with Range support. `corrupt(name)` flips one byte of the body of GET /name (not HEAD), so a test can
 * serve a damaged archive.
 */
export async function serveDir(dir: string, corrupt: (name: string) => boolean = () => false): Promise<StaticServer> {
  const requests: StaticServer['requests'] = [];
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    requests.push({ method: req.method ?? 'GET', path, range: req.headers.range });
    const name = path.replace(/^\//, '');
    if (name === '' || name.includes('..')) { res.writeHead(404).end(); return; }
    let st;
    try { st = statSync(join(dir, name)); } catch { res.writeHead(404).end(); return; }
    if (!st.isFile()) { res.writeHead(404).end(); return; }
    const total = st.size;
    const m = /^bytes=(\d+)-$/.exec(req.headers.range ?? '');
    if (m !== null) {
      const start = Number(m[1]);
      if (start >= total) { res.writeHead(416, { 'Content-Range': `bytes */${total}` }).end(); return; }
      res.writeHead(206, { 'Content-Length': String(total - start), 'Content-Range': `bytes ${start}-${total - 1}/${total}`, 'Accept-Ranges': 'bytes' });
      if (req.method === 'HEAD') { res.end(); return; }
      createReadStream(join(dir, name), { start }).pipe(res);
      return;
    }
    if (corrupt(name) && req.method === 'GET') {
      const bytes = Buffer.from(readFileSync(join(dir, name)));
      bytes[Math.floor(bytes.length / 2)] ^= 0x01;
      res.writeHead(200, { 'Content-Length': String(bytes.length), 'Accept-Ranges': 'bytes' });
      res.end(bytes);
      return;
    }
    res.writeHead(200, { 'Content-Length': String(total), 'Accept-Ranges': 'bytes' });
    if (req.method === 'HEAD') { res.end(); return; }
    createReadStream(join(dir, name)).pipe(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}/`,
    requests,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}
