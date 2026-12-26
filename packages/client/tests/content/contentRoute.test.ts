// The local static route for shipped content (plan 12.1 "Hosting"): the headers a real static host would send, and nothing writable or listable.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contentRoute, createContentHandler } from '../../src/dev/contentServePlugin';

const HASH = 'ab'.repeat(32);
let dir: string;
let server: Server;
let base: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'content-route-'));
  mkdirSync(join(dir, 'c'));
  mkdirSync(join(dir, 'indexes'));
  writeFileSync(join(dir, 'c', HASH), 'blob-bytes');
  writeFileSync(join(dir, 'index.json'), '{"x":1}');
  writeFileSync(join(dir, 'indexes', '1.json'), '{}');
  writeFileSync(join(dir, 'secret.txt'), 'nope');
  const handler = createContentHandler(dir);
  server = createServer((req, res) => { void handler(req, res, () => { res.statusCode = 599; res.end('next'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/__gen/content/`;
});
afterAll(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

describe('content route', () => {
  it('serves a content-named file as immutable, with its hash as the ETag', async () => {
    const r = await fetch(`${base}c/${HASH}`);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('blob-bytes');
    expect(r.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(r.headers.get('etag')).toBe(`"${HASH}"`);
  });

  it('serves the index as no-cache, so a new release is seen at once', async () => {
    const r = await fetch(`${base}index.json`);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(`${base}indexes/1.json`)).headers.get('cache-control')).toBe('no-cache');
  });

  it('answers a byte range', async () => {
    const r = await fetch(`${base}c/${HASH}`, { headers: { range: 'bytes=0-3' } });
    expect(r.status).toBe(206);
    expect(await r.text()).toBe('blob');
  });

  it('serves nothing else: not a stray file, not a listing, not a path trick, not a write', async () => {
    expect((await fetch(`${base}secret.txt`)).status).toBe(404);
    expect((await fetch(`${base}c/`)).status).toBe(404);
    expect((await fetch(`${base}c/${'cd'.repeat(32)}`)).status).toBe(404);
    expect((await fetch(`${base}c/..%2Fsecret.txt`)).status).toBe(404);
    expect((await fetch(`${base}c/${HASH}`, { method: 'POST', body: 'x' })).status).toBe(405);
    expect((await fetch(`${base}c/${HASH}`, { method: 'PUT', body: 'x' })).status).toBe(405);
  });

  it('refuses a request whose Host is not loopback or the configured front door', async () => {
    const url = new URL(`${base}index.json`);
    const status = await new Promise<number>((resolve, reject) => {
      import('node:http').then(({ request }) => {
        const q = request({ host: url.hostname, port: url.port, path: url.pathname, headers: { host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
        q.on('error', reject);
        q.end();
      }, reject);
    });
    expect(status).toBe(403);
  });

  it('contentRoute recognises exactly the served shapes', () => {
    expect(contentRoute(`c/${HASH}`)).toEqual({ kind: 'blob', hash: HASH });
    expect(contentRoute('index.json')).toEqual({ kind: 'index' });
    expect(contentRoute('indexes/2026.10.21-1.json')).toEqual({ kind: 'index' });
    for (const bad of ['', 'c/', 'c/abc', `c/${HASH}/x`, 'indexes/../index.json', 'index.json/', 'other.json', `x/c/${HASH}`]) expect(contentRoute(bad), bad).toBeNull();
  });
});
